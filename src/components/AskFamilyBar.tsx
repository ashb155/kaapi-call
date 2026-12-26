"use client";

import React, { useRef, useState } from "react";
import { Loader2, Mic, Search, Square, Volume2, X } from "lucide-react";
import type { AskSource } from "@/lib/ask";
import { ASK_TEXT } from "@/lib/ask-text";
import { playAudioUrl, speakFallback, stopSound } from "@/lib/audio";
import { fetchAs, useGone } from "@/lib/drafts";
import { LANGUAGES } from "@/lib/languages";
import type { CallReminder, FamilyMember, SupportedLang, VoiceNote } from "@/lib/types";
import { clock, recordClip, useRecorder } from "@/lib/use-recorder";
import { Problem } from "./Message";
import { firstName } from "./RadarCard";

const MAX_SECONDS = 25;
const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C2522D]";
const KINDS: Record<AskSource["type"], string> = {
  member: "About them",
  radar: "Radar",
  note: "Voice note",
  recap: "Call recap",
  reminder: "Reminder",
  memory: "Memory",
};

interface Answer {
  found: boolean;
  answer: string;
  language: SupportedLang;
  sources: AskSource[];
}

interface AskFamilyBarProps {
  meId: string;
  members: FamilyMember[];
  notes: VoiceNote[];
  reminders: CallReminder[];
  displayLang: SupportedLang;
  seniorMode: boolean;
}

export function AskFamilyBar({ meId, members, notes, reminders, displayLang, seniorMode }: AskFamilyBarProps) {
  const gone = useGone();
  const recorder = useRecorder({ maxSeconds: MAX_SECONDS });
  const recording = recorder.state === "recording";
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState<Blob | string | null>(null); // the question that failed
  const latest = useRef(0); // answers to older questions are ignored

  /** Forgets the answer on screen and any still on its way. */
  function startOver() {
    stopSound();
    setSpeaking(false);
    setLoading(false);
    setAnswer(null);
    setError(null);
    setRetry(null);
    return ++latest.current;
  }

  async function ask(what: Blob | string) {
    const mine = startOver();
    setLoading(true);
    const form = new FormData();
    if (typeof what === "string") form.append("question", what);
    else form.append("file", what, "ask.webm");
    form.append("language", displayLang);
    let failed = "We couldn't reach the app. Check your connection and try again.";
    try {
      const res = await fetchAs(meId, "/api/ask", { method: "POST", body: form });
      const d = await res.json();
      if (mine !== latest.current) return;
      if (!res.ok) {
        failed = d.error || failed;
        throw new Error();
      }
      if (typeof what !== "string") setQuestion(d.question);
      setAnswer(d);
    } catch {
      if (mine !== latest.current) return;
      setError(failed);
      setRetry(what);
    }
    setLoading(false);
  }

  async function talk() {
    if (recording) return recorder.stop();
    if (loading) return; // a second tap on Stop would throw the answer away
    startOver();
    document.querySelectorAll("audio").forEach((a) => a.pause()); // or a playing note is heard in the question
    const clip = await recordClip(recorder);
    // Left the tab or the app: the recording is dropped, not sent
    if (clip && !clip.brief && !gone.current && !document.hidden) ask(clip.blob);
  }

  async function hear(said: Answer) {
    const mine = latest.current;
    const rate = seniorMode ? 0.88 : 0.96;
    const done = () => setSpeaking(false);
    setSpeaking(true);
    let url = "";
    try {
      const res = await fetchAs(meId, "/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Not kept: a saved clip would outlive the note its words came from
        body: JSON.stringify({ text: said.answer, language: said.language, pace: rate, keep: false }),
      });
      url = (await res.json()).audioUrl ?? "";
    } catch {
      // The phone's own voice reads it
    }
    if (gone.current || mine !== latest.current) return;
    if (url) playAudioUrl(url, done);
    else speakFallback(said.answer, said.language, rate, done);
  }

  // An answer goes as soon as anything it was built from is deleted
  const shown =
    answer &&
    answer.sources.every((s) =>
      s.noteId
        ? notes.some((n) => n.id === s.noteId)
        : s.type === "reminder"
          ? reminders.some((r) => r.id === s.id)
          : members.some((m) => m.id === s.memberId)
    )
      ? answer
      : null;

  const text = ASK_TEXT[displayLang];
  const spoke = members.filter((m) => m.id !== meId && notes.some((n) => n.memberId === m.id)).slice(0, 2);
  const suggestions = notes.length ? [...new Set([...spoke.map((m) => text.lastSaid.replace("{name}", () => firstName(m))), text.whoToday])] : [];
  const big = seniorMode ? "text-base" : "text-xs";

  return (
    <div className="space-y-2">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (question.trim()) ask(question.trim());
        }}
        className="flex items-center gap-2 rounded-2xl border border-[#DFC9A6] bg-[#FFFBF4] px-3 py-2 focus-within:border-[#C2522D]"
      >
        <Search aria-hidden className="h-4 w-4 shrink-0 text-[#6E5B4B]" />
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={300}
          aria-label="Ask about your family"
          placeholder="Ask about your family..."
          className={`min-h-11 min-w-0 flex-1 rounded-lg bg-transparent text-[#231A14] ${FOCUS} ${big}`}
        />
        <button
          type="button"
          onClick={talk}
          disabled={loading}
          title={recording ? "Stop" : "Ask by voice"}
          aria-label={recording ? "Stop recording" : "Ask by voice"}
          className={`flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-xl px-2 text-[11px] disabled:opacity-60 ${FOCUS} ${
            recording ? "bg-[#C2522D] text-white" : "bg-[#FAF5EC] text-[#C2522D] hover:bg-[#C2522D]/12"
          }`}
        >
          {recording ? (
            <>
              <Square className="h-3 w-3 fill-current" />
              {clock(recorder.seconds)}
            </>
          ) : (
            <Mic className="h-3.5 w-3.5" />
          )}
        </button>
        <button
          type="submit"
          disabled={loading || recording}
          aria-label="Ask"
          className={`flex h-11 min-w-11 shrink-0 items-center justify-center rounded-xl bg-[#231A14] px-3.5 text-[11px] font-semibold text-[#FAF5EC] disabled:opacity-60 ${FOCUS}`}
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Ask"}
        </button>
      </form>

      {!shown && !loading && !recording && suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              lang={LANGUAGES[displayLang].browserLocale}
              onClick={() => {
                setQuestion(s);
                ask(s);
              }}
              className={`min-h-11 max-w-full rounded-full border border-[#E8DCCA] bg-[#FFFBF4] px-3 text-left text-[11px] font-medium text-[#6E5B4B] hover:border-[#C2522D]/40 hover:text-[#231A14] ${FOCUS}`}
            >
              {s}
            </button>
          ))}
        </div>
      )}

      {recorder.error && (
        <Problem className="rounded-xl bg-[#C2522D]/10 px-3 py-1.5 text-[#9F3E1E]">
          {recorder.error === "blocked"
            ? "The microphone is blocked. Allow it in your browser settings, or type your question."
            : "No microphone is working here. Type your question instead."}
        </Problem>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-xl bg-[#C2522D]/10 px-3 py-1.5">
          <div className="min-w-0 flex-1">
            <Problem className="text-[#9F3E1E]">{error}</Problem>
          </div>
          {retry !== null && (
            <button
              type="button"
              onClick={() => ask(typeof retry === "string" ? question.trim() || retry : retry)}
              className={`min-h-11 shrink-0 rounded-xl bg-[#231A14] px-3 text-xs font-semibold text-[#FAF5EC] ${FOCUS}`}
            >
              Try again
            </button>
          )}
        </div>
      )}

      <div aria-live="polite">
        {shown && (
          <div className="break-words rounded-2xl border border-[#2F6B55]/30 bg-[#FFFBF4] p-3.5">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="min-w-0 text-[11px] font-medium text-[#2F6B55]">
                {shown.found ? "Written by AI from the notes below" : "No answer"}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => hear(shown)}
                  disabled={speaking}
                  className={`inline-flex min-h-11 items-center gap-1 rounded-xl bg-[#2F6B55] px-3 text-xs font-semibold text-white ${FOCUS}`}
                >
                  {speaking ? <Loader2 className="h-3 w-3 animate-spin" /> : <Volume2 className="h-3 w-3" />}
                  Hear
                </button>
                <button
                  type="button"
                  onClick={startOver}
                  aria-label="Clear answer"
                  className={`flex h-11 w-11 items-center justify-center rounded-full text-[#6E5B4B] hover:bg-[#E8DCCA]/60 ${FOCUS}`}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {shown.language === "en-IN" && displayLang !== "en-IN" && (
              <p className="mb-1 text-[11px] text-[#6E5B4B]">This answer is in English.</p>
            )}
            <p lang={LANGUAGES[shown.language].browserLocale} className={`leading-relaxed text-[#231A14] ${big}`}>
              {shown.answer}
            </p>

            {shown.sources.length > 0 && (
              <ul className="mt-2.5 space-y-1.5 border-t border-[#E8DCCA] pt-2">
                {shown.sources.map((s) => {
                  const translated = s.language !== displayLang ? s.translations?.[displayLang] : undefined;
                  return (
                    <li key={`${s.type}-${s.id}`} className="rounded-lg bg-[#FAF5EC] px-2 py-1.5 text-[11px] text-[#6E5B4B]">
                      <strong className="text-[#231A14]">{s.name}</strong> · {KINDS[s.type]}
                      {s.at && ` · ${new Date(s.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`}
                      {translated && " · Translation"}
                      {s.quote && <p className={`mt-0.5 text-[#231A14] ${big}`}>“{translated || s.quote}”</p>}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
