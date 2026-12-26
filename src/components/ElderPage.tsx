"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Loader2, Mic, RotateCw, Square, Volume2 } from "lucide-react";
import { fetchAs } from "@/lib/drafts";
import type { ElderHome } from "@/lib/elder";
import { canStop, recordAndSend, sendWaiting, waitingFrom, type Sent } from "@/lib/elder-note";
import { ELDER_TEXT, type SpokenLine } from "@/lib/elder-text";
import { canSpeak, hush, speak, wake } from "@/lib/elder-voice";
import { LANGUAGES } from "@/lib/languages";
import { isSending, restoreNotes } from "@/lib/note-box";
import { load, onlyHere, useUnsent, wouldLose } from "@/lib/phone-store";
import { say } from "@/lib/say";
import { clock, NOTE_SECONDS, useRecorder } from "@/lib/use-recorder";
import { Message } from "./Message";

/** WhatsApp's own browser, or another app's. There the microphone can be missing, whatever the person allows. */
const insideAnApp = () =>
  /WhatsApp|; wv\)/.test(navigator.userAgent) || (/iPhone|iPad/.test(navigator.userAgent) && !/Safari\//.test(navigator.userAgent));

/** One button for someone who has never used the app: tap, talk, tap, and the family has it. */
export function ElderPage({ home }: { home: ElderHome }) {
  const [me, setMe] = useState(home);
  const words = ELDER_TEXT[me.language];
  const rec = useRecorder({ maxSeconds: NOTE_SECONDS });
  const recording = rec.state === "recording";
  useUnsent();
  const [result, setResult] = useState<Sent | "short" | null>(null); // of the last try
  const [micMissing, setMicMissing] = useState(false);
  const [inApp, setInApp] = useState(false);
  const [canListen, setCanListen] = useState(false);
  const [opening, setOpening] = useState(false); // Talk was tapped, and the microphone isn't on yet
  const tapped = useRef(false); // phones block sound before the first tap
  const stopTapped = useRef(true);

  const waiting = waitingFrom(me.id);
  const sending = waiting.some((n) => isSending(n.id));
  const blocked = rec.error === "blocked" && !inApp;
  const tried = result === "sent" || result === "short" ? result : null;

  /** What the page says first. It is also which state the page is in. */
  const main =
    (recording && (rec.finishing ? "wait" : "finish")) ||
    (sending && "sending") ||
    (waiting.length > 0 && "notSent") ||
    (blocked && "blocked") ||
    (rec.error && "noMic") ||
    tried ||
    (micMissing ? "noMic" : "start");
  const quiet = opening || recording || main === "sending"; // nothing may be read aloud

  const more: SpokenLine[] = [];
  if (!stopTapped.current && (main === "sent" || main === "notSent")) more.push("stopped");
  if (main === "start" || main === "short") more.push("hear");
  if (main === "notSent" && result === "link") more.push("link");
  if (main === "notSent" && waiting.some((n) => onlyHere(n.id))) more.push("keepOpen");
  if (main === "blocked") more.push("allow");
  if (main === "noMic") more.push(inApp ? "whatsapp" : "ask");

  const show = (work: Promise<Sent | "short" | null>) => work.then((now) => now && setResult(now));

  function tap() {
    hush(); // nothing may speak while recording
    if (!tapped.current) wake();
    tapped.current = true;
    if (recording) {
      if (!canStop(rec)) return;
      stopTapped.current = true;
      rec.stop();
    } else if (sending || opening) return;
    else if (waiting.length) show(sendWaiting(me.id));
    else {
      setOpening(true);
      show(recordAndSend(rec, me.id)).finally(() => setOpening(false)); // when it couldn't start
    }
  }

  // Not in tap(): a late second tap on Stop starts nothing, and must not take "Sent" away
  useEffect(() => {
    if (!recording) return;
    hush();
    stopTapped.current = false;
    setResult(null);
    setOpening(false);
    // Or the phone locks itself while she talks, and that stops the recording
    const awake = navigator.wakeLock?.request("screen").catch(() => null);
    return () => void awake?.then((lock) => lock?.release());
  }, [recording]);

  useEffect(() => {
    if (quiet || main === "start") return;
    const lines = [main as SpokenLine, ...more];
    say(lines.map((line) => words[line]).join(" ")); // for a screen reader
    if (tapped.current && !document.hidden) speak(me.language, lines);
  }, [main]);

  useEffect(() => {
    setInApp(insideAnApp());
    setMicMissing(!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined");
    let soon: number;
    /** Sends what was left unsent when the page closed. They tapped Stop, or left while talking, so it only has to go. */
    async function sendLeft() {
      if (rec.state === "recording") return;
      window.clearTimeout(soon);
      const rows = await load(me.id, () => (soon = window.setTimeout(sendLeft, 3000))); // another tab is recording
      if (rows.some((row) => row.kind === "note" && row.talking)) stopTapped.current = false;
      restoreNotes(rows);
      show(sendWaiting(me.id));
    }
    sendLeft();

    /** Coming back to the page, or back online: whose link is open on this phone now? Then send what waits. */
    async function lookAgain() {
      if (document.hidden) return;
      const res = await fetchAs(me.id, "/api/elder", { cache: "no-store" }).catch(() => null);
      if (res?.ok) {
        const now: ElderHome | null = await res.json().catch(() => null);
        if (now?.id === me.id && now.language in ELDER_TEXT) setMe(now); // the family may have changed the language
        show(sendWaiting(me.id));
        sendLeft();
      } else if (res && res.status < 500) {
        if (wouldLose()) setResult("link");
        else window.location.reload(); // the server shows whoever's page it is now
      }
    }
    const shownAgain = (e: PageTransitionEvent) => e.persisted && lookAgain();
    const leaving = (e: BeforeUnloadEvent) => wouldLose() && e.preventDefault(); // the browser asks first
    window.addEventListener("beforeunload", leaving);
    window.addEventListener("pageshow", shownAgain);
    window.addEventListener("focus", lookAgain);
    window.addEventListener("online", lookAgain);
    document.addEventListener("visibilitychange", lookAgain);
    return () => {
      hush();
      window.clearTimeout(soon);
      window.removeEventListener("beforeunload", leaving);
      window.removeEventListener("pageshow", shownAgain);
      window.removeEventListener("focus", lookAgain);
      window.removeEventListener("online", lookAgain);
      document.removeEventListener("visibilitychange", lookAgain);
    };
  }, []);

  // A phone can take a moment to say which voices it has
  useEffect(() => {
    const look = () => setCanListen(canSpeak(me.language));
    look();
    window.speechSynthesis?.addEventListener?.("voiceschanged", look);
    return () => window.speechSynthesis?.removeEventListener?.("voiceschanged", look);
  }, [me.language]);

  const again = main === "notSent";
  const busy = sending || rec.finishing;
  const begun = recording && !busy && !canStop(rec); // it doesn't offer Stop until Stop works
  const Icon = busy ? Loader2 : recording && !begun ? Square : again ? RotateCw : Mic;
  return (
    <main
      lang={LANGUAGES[me.language].browserLocale}
      translate="no" // or Chrome offers to turn these words into other ones
      className={`text-xl leading-snug text-[#231A14] ${main === "finish" ? "bg-[#F6DCCF]" : "bg-[#FAF5EC]"}`}
    >
      <Message heard />
      {/* The page is as high as the screen, and only the middle scrolls, so the safety line below it is always there.
          Text grows with the phone's own setting as far as the longest language still fits. */}
      <div className="mx-auto flex h-dvh w-full max-w-[430px] flex-col py-[12px] wrap-anywhere">
        <header className="flex min-h-[48px] items-center justify-between gap-3 px-[16px]">
          <p className="min-w-0 truncate text-[max(20px,min(1.25rem,3.1dvh))] text-[#6E5B4B]">
            <strong className="font-semibold text-[#231A14]">{me.name}</strong> {me.family}
          </p>
          {canListen && !quiet && (
            <button
              type="button"
              onClick={() => {
                tapped.current = true;
                speak(me.language, [main as SpokenLine, ...more, "safety"]);
              }}
              className="flex min-h-[48px] shrink-0 items-center gap-2 rounded-full text-[max(20px,min(1.25rem,3.1dvh))] border border-[#2F6B55] bg-[#FFFBF4] px-4 font-semibold text-[#2F6B55] active:scale-[0.98]"
            >
              <Volume2 className="h-6 w-6" aria-hidden />
              {words.listen}
            </button>
          )}
        </header>

        <div className="flex min-h-0 flex-1 flex-col items-center gap-[8px] overflow-y-auto px-[16px] py-[8px] text-[max(20px,min(1.25rem,3.1dvh))] text-center">
          {/* Room for three lines, or two on a short screen, so the button stays in one place while its words change */}
          <div className="flex min-h-[100px] shrink-0 flex-col justify-end [@media(max-height:600px)]:min-h-[66px]">
            <h1 className={`text-[max(24px,min(1.5rem,8vw,3.7dvh))] font-bold leading-tight text-balance ${again || main === "blocked" || main === "noMic" ? "text-[#8A3416]" : ""}`}>
              {main === "sent" && <Check className="mr-1 inline size-[1.2em] text-[#2F6B55]" strokeWidth={3} aria-hidden />}
              {words[main]}
            </h1>
          </div>
          <button
            type="button"
            onClick={tap}
            aria-disabled={busy || opening || begun}
            className={`group flex shrink-0 touch-manipulation select-none flex-col items-center gap-[4px] font-bold ${recording ? "text-[#9F3E1E]" : "text-[#2F6B55]"}`}
          >
            <span
              className={`relative flex size-[max(160px,min(10rem,24dvh))] flex-col items-center justify-center rounded-full ${
                busy ? "bg-[#E8DCCA] text-[#6E5B4B]" : `text-white ${opening || begun ? "" : "group-active:scale-[0.98]"} ${recording ? "bg-[#9F3E1E]" : "bg-[#2F6B55]"}`
              }`}
            >
              {recording && !busy && <span className="absolute inset-0 animate-pulse-ring rounded-full border-4 border-[#9F3E1E]" />}
              <Icon className={busy ? "h-2/5 w-2/5 animate-spin" : recording ? `h-3/10 w-3/10 ${begun ? "" : "fill-current"}` : "h-1/2 w-1/2"} aria-hidden />
              {recording && !busy && <span aria-hidden className="mt-1 text-3xl tabular-nums">{clock(rec.seconds)}</span>}
            </span>
            <span className={begun ? "opacity-0" : ""}>{words[busy ? "wait" : recording ? "stop" : again ? "sendAgain" : "talk"]}</span>
          </button>
          {main === "finish" && <p>{words.limit}</p>}
          {more.map((line) => (
            <p key={line}>{words[line]}</p>
          ))}
        </div>

        <p className="mx-[16px] shrink-0 border-t border-[#CBB89D] pt-[8px] text-[max(20px,min(1.25rem,3.1dvh))]">{words.safety}</p>
      </div>
    </main>
  );
}
