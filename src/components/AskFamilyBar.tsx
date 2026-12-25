"use client";

import React, { useRef, useState } from "react";
import { Loader2, Mic, Search, Sparkles, Square, Volume2, X } from "lucide-react";
import { playAudioUrl, speakFallback } from "@/lib/audio";
import type { SupportedLang } from "@/lib/types";

interface AskSource {
  type: "note" | "memory" | "recap" | "reminder" | "member";
  label: string;
  snippet: string;
}

interface AskFamilyBarProps {
  displayLang: SupportedLang;
  seniorMode: boolean;
}

const SUGGESTIONS: Partial<Record<SupportedLang, string[]>> = {
  "en-IN": [
    "Ajji's dosa trick?",
    "What did Papa ask about?",
    "Who needs a call today?",
  ],
  "hi-IN": [
    "अज्जी का डोसा नुस्खा?",
    "पापा ने क्या पूछा?",
    "आज किसे कॉल करें?",
  ],
  "kn-IN": [
    "ಅಜ್ಜಿಯ ದೋಸೆ ಟ್ರಿಕ್ ಏನು?",
    "ಅಪ್ಪ ಏನು ಕೇಳಿದ್ದಾರೆ?",
    "ಇವತ್ತು ಯಾರಿಗೆ ಕಾಲ್ ಮಾಡಬೇಕು?",
  ],
};

export function AskFamilyBar({ displayLang, seniorMode }: AskFamilyBarProps) {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [sources, setSources] = useState<AskSource[]>([]);
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  async function submitQuestion(qText?: string, audioBlob?: Blob) {
    const finalQ = (qText ?? question).trim();
    if (!finalQ && !audioBlob) return;
    setLoading(true);
    setError(null);
    if (qText) setQuestion(qText);
    try {
      const res = audioBlob
        ? await fetch("/api/ask", {
            method: "POST",
            body: (() => {
              const fd = new FormData();
              fd.append("file", audioBlob, "ask.webm");
              fd.append("language", displayLang);
              return fd;
            })(),
          })
        : await fetch("/api/ask", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ question: finalQ, language: displayLang }),
          });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Could not search family archive");
      if (d.question) setQuestion(d.question);
      setAnswer(d.answer || "");
      setSources(Array.isArray(d.sources) ? d.sources : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
    } finally {
      setLoading(false);
    }
  }

  async function toggleVoiceAsk() {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
        submitQuestion(undefined, blob);
      };
      recorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      setError("Mic blocked — type your question above instead.");
    }
  }

  async function speakAnswer() {
    if (!answer) return;
    setSpeaking(true);
    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: answer,
          language: displayLang,
          pace: seniorMode ? 0.88 : 0.96,
        }),
      });
      const d = await res.json();
      if (d.audioUrl) {
        playAudioUrl(d.audioUrl, () => setSpeaking(false));
        return;
      }
      speakFallback(answer, displayLang, seniorMode ? 0.86 : 0.96, () => setSpeaking(false));
    } catch {
      speakFallback(answer, displayLang, 0.95, () => setSpeaking(false));
    }
  }

  return (
    <div className="space-y-2">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitQuestion();
        }}
        className="flex items-center gap-2 rounded-2xl border border-[#DFC9A6] bg-[#FFFBF4] px-3 py-2 shadow-sm focus-within:border-[#C2522D]"
      >
        <Search className="h-4 w-4 shrink-0 text-[#8E7A68]" />
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask your family archive anything..."
          className={`min-w-0 flex-1 bg-transparent text-[#231A14] placeholder:text-[#9A8572] focus:outline-none ${
            seniorMode ? "text-base" : "text-xs"
          }`}
        />
        <button
          type="button"
          onClick={toggleVoiceAsk}
          title="Ask by voice"
          aria-label="Ask family archive by voice"
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl transition ${
            recording
              ? "bg-[#C2522D] text-white"
              : "bg-[#FAF5EC] text-[#C2522D] hover:bg-[#C2522D]/12"
          }`}
        >
          {recording ? (
            <Square className="h-3 w-3 fill-current" />
          ) : (
            <Mic className="h-3.5 w-3.5" />
          )}
        </button>
        <button
          type="submit"
          disabled={loading}
          className="flex h-7 items-center justify-center rounded-xl bg-[#231A14] px-2.5 text-[11px] font-semibold text-[#FAF5EC] disabled:opacity-60"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Ask"}
        </button>
      </form>

      {/* Quick one-tap suggestion chips */}
      {!answer && !loading && (
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
          {(SUGGESTIONS[displayLang] ?? SUGGESTIONS["en-IN"] ?? []).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => submitQuestion(s)}
              className="shrink-0 rounded-full border border-[#E8DCCA] bg-[#FFFBF4] px-2.5 py-1 text-[10px] font-medium text-[#6E5B4B] hover:border-[#C2522D]/40 hover:text-[#231A14]"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      {error && (
        <p className="rounded-xl bg-[#C2522D]/10 px-3 py-1.5 text-[11px] text-[#9F3E1E]">
          {error}
        </p>
      )}

      {answer && (
        <div className="rounded-2xl border border-[#2F6B55]/30 bg-[#FFFBF4] p-3.5 shadow-sm">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#2F6B55]">
              <Sparkles className="h-3 w-3" />
              From Your Family Archive
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={speakAnswer}
                className="inline-flex items-center gap-1 rounded-full bg-[#2F6B55] px-2 py-0.5 text-[10px] font-semibold text-white"
              >
                {speaking ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Volume2 className="h-3 w-3" />
                )}
                Hear
              </button>
              <button
                type="button"
                onClick={() => {
                  setAnswer(null);
                  setSources([]);
                }}
                aria-label="Clear answer"
                className="rounded-full p-1 text-[#8E7A68] hover:bg-[#E8DCCA]/60"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <p className={`leading-relaxed text-[#231A14] ${seniorMode ? "text-base" : "text-xs"}`}>
            {answer}
          </p>

          {sources.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-[#E8DCCA] pt-2">
              {sources.map((src, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#FAF5EC] px-2 py-1 text-[10px] text-[#6E5B4B]"
                >
                  <strong className="text-[#231A14]">{src.label}:</strong> {src.snippet}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
