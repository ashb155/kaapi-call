"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Loader2,
  Mic,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Share2,
  SkipForward,
  Square,
} from "lucide-react";
import { LANGUAGE_LIST, LANGUAGES } from "@/lib/languages";
import { playRadioChime, speakFallback } from "@/lib/audio";
import { stillWhole } from "@/lib/family-show";
import { canUse } from "@/lib/features";
import { fetchAs, newId, whyFailed } from "@/lib/drafts";
import { sendNote } from "@/lib/note-box";
import { recordingNow } from "@/lib/phone-store";
import type { Session } from "@/lib/session";
import type {
  FamilyMember,
  SupportedLang,
  VoiceNote,
  WeeklyEpisode,
} from "@/lib/types";
import { Problem, useProblem } from "./Message";

interface RadioTabProps {
  session: Session;
  episode: WeeklyEpisode;
  episodes: WeeklyEpisode[];
  members: FamilyMember[];
  notes: VoiceNote[];
  quiet: boolean; // a voice note is being made, and the show would be heard in it
  displayLang: SupportedLang;
  seniorMode: boolean;
  appMode: "live" | "demo";
  onChangeLang: (lang: SupportedLang) => void;
  onSelectEpisode: (ep: WeeklyEpisode) => void;
  onEpisodeGenerated: (ep: WeeklyEpisode, archive: WeeklyEpisode[]) => void;
  onQuickReplySaved: (msg: string) => void;
  onNotSent: () => void; // a reply is kept, and this tab can't say so because it has closed
}

const BAR_COUNT = 14;
const SILENCE = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==";

function formatSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function RadioTab({
  session,
  episode: latest,
  episodes,
  members: _members,
  notes,
  quiet,
  displayLang,
  seniorMode,
  appMode,
  onChangeLang,
  onSelectEpisode,
  onEpisodeGenerated,
  onQuickReplySaved,
  onNotSent,
}: RadioTabProps) {
  const [playing, setPlaying] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [error, setError, tries] = useProblem();
  const [replyRecording, setReplyRecording] = useState(false);
  const [replySaving, setReplySaving] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bars, setBars] = useState<number[]>(() => Array(BAR_COUNT).fill(18));
  const isReal = session.kind === "real";
  // A new note makes a new show. Whoever is listening hears this one out first, unless part of it was deleted.
  const heldRef = useRef(latest);
  if (!(playing && isReal && stillWhole(heldRef.current, latest.language, notes, _members))) heldRef.current = latest;
  const episode = heldRef.current;

  // One player for the whole show. Safari only lets a player make sound that was first started by a tap.
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const playRef = useRef(0); // goes up at every stop, so a late answer or event knows it is too late
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null); // null when there is nothing to draw from
  const rafRef = useRef<number | null>(null);
  const stopSpeakRef = useRef<(() => void) | null>(null);
  const playingRef = useRef(false);
  const replyRecorderRef = useRef<MediaRecorder | null>(null);
  const leftTabRef = useRef(false);
  const replyChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    leftTabRef.current = false;
    return () => {
      // Leaving mid-recording: stopping turns the microphone off and sends what was said
      leftTabRef.current = true;
      playingRef.current = false;
      if (replyRecorderRef.current?.state === "recording") replyRecorderRef.current.stop();
      stopAllAudio();
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  // Another show starts at its beginning, wherever it was chosen
  useEffect(() => {
    stopAllAudio();
    setPlaying(false);
    setActiveIdx(0);
    setError(null);
  }, [episode.id]);

  useEffect(() => {
    if (quiet) stopShow();
  }, [quiet]);

  function stopVisualizerLoop() {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setBars(Array(BAR_COUNT).fill(18));
  }

  function startAnalyserLoop(analyser: AnalyserNode) {
    stopVisualizerLoop();
    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      if (!playingRef.current) {
        stopVisualizerLoop();
        return;
      }
      analyser.getByteFrequencyData(dataArray);
      const next: number[] = [];
      for (let i = 0; i < BAR_COUNT; i++) {
        const val = dataArray[Math.min(dataArray.length - 1, Math.floor((i * dataArray.length) / BAR_COUNT))] || 0;
        next.push(Math.max(16, Math.round((val / 255) * 100)));
      }
      setBars(next);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }

  function startFallbackPulse() {
    stopVisualizerLoop();
    const tick = () => {
      if (!playingRef.current) {
        stopVisualizerLoop();
        return;
      }
      const t = performance.now() / 180;
      const next: number[] = [];
      for (let i = 0; i < BAR_COUNT; i++) {
        const wave = Math.sin(t + i * 0.6) * 0.5 + 0.5;
        const wave2 = Math.cos(t * 0.7 - i * 0.4) * 0.5 + 0.5;
        next.push(Math.round(22 + wave * wave2 * 70));
      }
      setBars(next);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }

  function stopAllAudio() {
    playRef.current++;
    stopVisualizerLoop();
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.ontimeupdate = null;
      audioElRef.current.onloadedmetadata = null;
      audioElRef.current.onended = null;
      audioElRef.current.onerror = null;
    }
    if (stopSpeakRef.current) {
      stopSpeakRef.current();
      stopSpeakRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }

  /** The one player, joined to the visualiser when it is made. Call it from a tap first. */
  function player(): HTMLAudioElement {
    let audio = audioElRef.current;
    if (!audio) {
      audio = new Audio();
      audio.crossOrigin = "anonymous";
      audioElRef.current = audio;
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          analyser.smoothingTimeConstant = 0.78;
          ctx.createMediaElementSource(audio).connect(analyser); // an element can only ever have one
          analyser.connect(ctx.destination);
          analyserRef.current = analyser;
        }
      } catch {
        analyserRef.current = null;
      }
    }
    const ctx = audioCtxRef.current;
    if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
    return audio;
  }

  function playClip(src: string, onDone: () => void, onFail: () => void) {
    const audio = player();
    const play = playRef.current;
    setCurrentTime(0);
    setDuration(0);
    audio.onloadedmetadata = () => {
      setDuration(Number.isFinite(audio.duration) ? audio.duration : 0);
    };
    audio.ontimeupdate = () => {
      setCurrentTime(audio.currentTime || 0);
      if (Number.isFinite(audio.duration) && audio.duration) setDuration(audio.duration);
    };
    audio.onended = onDone;
    audio.onerror = onFail;
    audio.src = src;
    if (analyserRef.current) startAnalyserLoop(analyserRef.current);
    else startFallbackPulse();
    audio.play().catch(() => {
      if (play === playRef.current) onFail();
    });
  }

  function playSegmentAt(idx: number, ep: WeeklyEpisode = episode) {
    if (leftTabRef.current) return;
    stopAllAudio();
    setError(null);
    if (idx >= ep.segments.length) {
      setPlaying(false);
      setActiveIdx(0);
      setCurrentTime(0);
      return;
    }
    const seg = ep.segments[idx];
    const lang = seg.language ?? ep.language;
    const play = playRef.current;
    const current = () => play === playRef.current;
    setActiveIdx(idx);
    setPlaying(true);
    playingRef.current = true;
    setCurrentTime(0);
    setDuration(seg.durationHintSec || 10);

    const advance = () => {
      if (!current()) return;
      if (idx + 1 < ep.segments.length) {
        playSegmentAt(idx + 1, ep);
      } else {
        stopAllAudio();
        setPlaying(false);
        setActiveIdx(0);
        setCurrentTime(0);
      }
    };
    // Stops here and says so. Play tries this part again.
    const fail = () => {
      if (!current()) return;
      stopAllAudio();
      setPlaying(false);
      playingRef.current = false;
      setError(
        seg.recording
          ? "This recording wouldn't play. Tap Play to try again."
          : "This part couldn't be read aloud. Tap Play to try again."
      );
    };
    const speak = () => {
      if (!current()) return;
      startFallbackPulse();
      stopSpeakRef.current = speakFallback(seg.text, lang, seniorMode ? 0.86 : 0.96, advance, fail);
    };

    if (seg.audioUrl) {
      playClip(seg.audioUrl, advance, fail);
    } else if (seg.audioBase64) {
      playClip(`data:audio/wav;base64,${seg.audioBase64}`, advance, fail);
    } else if (appMode === "live") {
      // The sound comes after an answer, so start the player now, while this may still be the tap
      const audio = player();
      audio.src = SILENCE;
      audio.play().catch(() => {});
      const segMember = seg.memberId ? _members.find((m) => m.id === seg.memberId) : undefined;
      fetchAs(session.memberId, "/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: seg.text,
          language: lang,
          pace: seniorMode ? 0.88 : 0.96,
          gender: segMember?.voiceGender || "female",
        }),
      })
        .then((r) => r.json())
        .then((d) => {
          if (!current()) return;
          if (d.audioUrl) playClip(d.audioUrl, advance, fail);
          else speak();
        })
        .catch(speak);
    } else {
      speak();
    }
  }

  function stopShow() {
    setPlaying(false);
    playingRef.current = false;
    stopAllAudio();
  }

  function handlePlayPause() {
    if (playing) {
      stopShow();
    } else {
      if (activeIdx === 0) playRadioChime();
      playSegmentAt(activeIdx); // at once, or Safari no longer counts it as the tap
    }
  }

  function handleSeek(nextSec: number) {
    if (audioElRef.current && Number.isFinite(nextSec)) {
      audioElRef.current.currentTime = nextSec;
      setCurrentTime(nextSec);
    }
  }

  async function handleGenerateFresh(targetLang: SupportedLang = displayLang) {
    stopAllAudio();
    setPlaying(false);
    setGenerating(true);
    setError(null);
    try {
      const res = await fetchAs(session.memberId, "/api/episode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          language: targetLang,
          synthesizeAudio: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not generate episode");
      onEpisodeGenerated(data.episode, data.episodes || [data.episode]);
      setActiveIdx(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Generation failed");
    } finally {
      setGenerating(false);
    }
  }

  const handleShareWithFamily = () => {
    if (typeof window === "undefined") return;
    // A real family's link says nothing about them. Each one opens it in their own language.
    const url = `${window.location.origin}/?tab=radio${isReal ? "" : `&lang=${displayLang}&senior=1`}`;
    const msg = isReal
      ? `Listen to our family's radio on Kaapi & Call: ${url}`
      : displayLang === "kn-IN"
        ? `ನಮ್ಮ ಈ ವಾರದ ಕಾಫಿ & ಕಾಲ್ ಭಾನುವಾರದ ರೇಡಿಯೋ ಕೇಳಿ (ಅಪ್ಲಿಕೇಶನ್ ಇನ್‌ಸ್ಟಾಲ್ ಬೇಡ): ${url}`
        : displayLang === "hi-IN"
          ? `हमारा इस हफ़्ते का कापी एंड कॉल रविवार रेडियो सुनिए (कोई ऐप इंस्टॉल नहीं): ${url}`
          : `Listen to this week's Kaapi & Call Sunday Radio (no app install needed!): ${url}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
  };

  async function toggleElderReply() {
    if (replyRecording) {
      replyRecorderRef.current?.stop();
      setReplyRecording(false);
      return;
    }
    stopShow(); // or the show would be in the reply
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (leftTabRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      stopShow(); // it may have been started while the phone asked about the microphone
      const rec = new MediaRecorder(stream);
      replyChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) replyChunksRef.current.push(ev.data);
      };
      let startedAt = Date.now();
      rec.onstop = async () => {
        recordingNow.delete(rec);
        const durationSec = Math.round((Date.now() - startedAt) / 1000);
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(replyChunksRef.current, { type: rec.mimeType || "audio/webm" });
        if (blob.size === 0) {
          setError("Nothing was recorded. Please try again.");
          return;
        }
        setReplySaving(true);
        try {
          const sent = await sendNote({
            id: newId(),
            audioBlob: blob,
            filename: "elder-reply.webm",
            sourceLabel: "mic",
            durationSec,
            memberId: session.memberId,
            meId: session.memberId,
            language: displayLang,
          });
          if (sent) onQuickReplySaved("Voice reply sent. You can find it in Notes.");
        } catch (err) {
          setError(`${whyFailed(err, "Your reply wasn't sent.")} It is kept in Notes.`);
          if (leftTabRef.current) onNotSent();
        } finally {
          setReplySaving(false);
        }
      };
      replyRecorderRef.current = rec;
      rec.start();
      recordingNow.add(rec);
      startedAt = Date.now();
      setReplyRecording(true);
    } catch {
      setError("Mic access blocked — allow microphone to record a quick reply.");
    }
  }

  // The sample's radio only plays. And this recorder doesn't know a sample's 25 seconds.
  const canReply = isReal;
  const currentSegment = episode.segments[activeIdx] || episode.segments[0];
  const hasRealAudio = Boolean(currentSegment?.audioUrl || currentSegment?.audioBase64);
  // A real family's recording and its translation are shown together, whichever of the two is playing
  const other = currentSegment?.recording
    ? episode.segments[activeIdx + 1]
    : currentSegment?.translation
      ? episode.segments[activeIdx - 1]
      : undefined;
  const pair = other && (other.recording || other.translation) && other.memberId === currentSegment.memberId ? other : null;

  return (
    <div className="space-y-4 pb-6">
      {/* Radio Hero Card */}
      <div className="relative overflow-hidden rounded-2xl border border-[#3B2E25] bg-[#241B15] p-5 text-[#FAF5EC]">
        <div className="relative flex items-center justify-between gap-2 border-b border-white/10 pb-3">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#EAB85E]">
            <Radio className="h-3.5 w-3.5 shrink-0" />
            Weekly · {episode.editionLabel}
          </span>
          <span className="shrink-0 text-[11px] font-medium text-[#D9C7B2]">
            {LANGUAGES[episode.language].nativeLabel}
          </span>
        </div>

        {/* Warm Gouache Filter-Kaapi & Pocket Radio Cover Art */}
        <div className="relative mt-4 overflow-hidden rounded-xl border border-white/10 bg-[#FAF6EE]">
          <img
            src="/art/sunday-radio-kaapi.jpg"
            alt="Brass filter kaapi tumbler beside a warm vintage tabletop radio in morning light"
            className="h-36 w-full object-cover object-center sm:h-40"
          />
          {playing && (
            <div
              aria-hidden
              className="pointer-events-none absolute bottom-[48%] left-[31%] flex gap-2.5 motion-reduce:hidden"
            >
              <span className="animate-kaapi-steam-1 h-7 w-1.5 rounded-full bg-white/70 blur-[2px]" />
              <span className="animate-kaapi-steam-2 h-9 w-2 rounded-full bg-white/65 blur-[2.5px]" />
              <span className="animate-kaapi-steam-3 h-6 w-1.5 rounded-full bg-white/60 blur-[2px]" />
            </div>
          )}
        </div>

        <h2 className={`relative mt-4 font-display font-semibold leading-tight text-[#FFF8EE] ${seniorMode ? "text-3xl" : "text-2xl"}`}>
          {episode.title}
        </h2>
        <p className="relative mt-1 text-xs text-[#D9C7B2]">{episode.subtitle}</p>

        {/* Live Web Audio AnalyserNode Waveform */}
        <div className="relative my-5 rounded-2xl border border-white/10 bg-black/25 px-4 py-3.5">
          <div className="flex h-12 items-end justify-between gap-1">
            {bars.map((pct, i) => (
              <span
                key={i}
                className="flex-1 rounded-full transition-[height] duration-75 motion-reduce:h-1/3!"
                style={{
                  height: `${playing ? pct : 14 + (i % 3) * 8}%`,
                  background:
                    i % 3 === 0
                      ? "#F4C465"
                      : i % 3 === 1
                        ? "#C2522D"
                        : "#D99429",
                  opacity: playing ? 0.95 : 0.42,
                }}
              />
            ))}
          </div>

          <div className="mt-2.5 flex items-center justify-between text-[10px] text-[#D9C7B2]">
            <span className="font-semibold text-[#EAB85E]">
              {playing ? "ON AIR" : "READY"} · Track {activeIdx + 1}/{episode.segments.length}
              {hasRealAudio && !isReal ? " · Bulbul WAV" : ""}
            </span>
            <span>
              {formatSec(currentTime)} / {formatSec(duration || currentSegment?.durationHintSec || 10)}
            </span>
          </div>

          {/* Interactive Scrubber */}
          <input
            type="range"
            min={0}
            max={Math.max(1, duration || currentSegment?.durationHintSec || 10)}
            step={0.1}
            value={Math.min(currentTime, Math.max(1, duration || currentSegment?.durationHintSec || 10))}
            onChange={(e) => handleSeek(Number(e.target.value))}
            disabled={!hasRealAudio}
            aria-label="Seek audio position"
            className="mt-2 h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/15 accent-[#D99429] disabled:cursor-default"
          />
        </div>

        {/* Play Controls */}
        <div className="relative flex items-center gap-2.5">
          <button
            type="button"
            onClick={handlePlayPause}
            disabled={replyRecording}
            className={`disabled:opacity-50 flex flex-1 items-center justify-center gap-2.5 rounded-xl bg-[#C2522D] font-semibold text-white transition hover:bg-[#AE4725] ${
              seniorMode ? "py-4 text-lg" : "py-3.5 text-sm"
            }`}
          >
            {playing ? (
              <>
                <Pause className="h-5 w-5 fill-current" />
                Pause Show
              </>
            ) : (
              <>
                <Play className="h-5 w-5 fill-current" />
                {activeIdx > 0 ? "Resume Show" : "Play Sunday Edition"}
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => playSegmentAt((activeIdx + 1) % episode.segments.length)}
            aria-label="Next segment"
            disabled={replyRecording}
            className="disabled:opacity-50 flex h-[50px] w-[50px] items-center justify-center rounded-xl border border-white/15 bg-white/10 text-[#FFF8EE] hover:bg-white/20"
          >
            <SkipForward className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Live Caption Box */}
      {currentSegment && (
        <div className="rounded-2xl border border-[#DFC9A6] bg-[#FFFBF4] p-4">
          <p className="text-[11px] font-medium text-[#9F3E1E]">
            {currentSegment.speakerLabel}
          </p>
          <p className={`mt-1.5 font-medium leading-relaxed text-[#231A14] ${seniorMode ? "text-lg" : "text-sm"}`}>
            {currentSegment.text}
          </p>
          {pair && (
            <div className="mt-2 border-t border-[#E8DCCA] pt-2">
              <p className="text-[11px] font-medium text-[#9F3E1E]">{pair.speakerLabel}</p>
              <p className={`mt-1 leading-relaxed text-[#4E3F33] ${seniorMode ? "text-lg" : "text-sm"}`}>{pair.text}</p>
            </div>
          )}
          {!isReal && episode.language !== "en-IN" && (
            <p className="mt-2 border-t border-[#E8DCCA] pt-2 text-xs italic text-[#6E5B4B]">
              {currentSegment.englishCaption}
            </p>
          )}
        </div>
      )}

      {/* Language + Generate Fresh Preview */}
      <div className="rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] p-4">
        <p className="mb-2 text-xs font-semibold text-[#6E5B4B]">
          {isReal ? "Hear this show in:" : "Broadcast this Sunday edition in (10 Indian languages + EN):"}
        </p>
        <div className="mb-3 flex flex-wrap gap-1.5">
          {(["en-IN", "hi-IN", "kn-IN"] as SupportedLang[]).map((code) => {
            const l = LANGUAGES[code];
            const active = displayLang === code;
            return (
              <button
                key={code}
                type="button"
                onClick={() => onChangeLang(code)}
                className={`min-h-11 min-w-11 rounded-xl border px-3 text-xs font-semibold transition ${
                  active
                    ? "border-[#231A14] bg-[#231A14] text-[#FAF5EC]"
                    : "border-[#E8DCCA] bg-[#FAF5EC] text-[#6E5B4B] hover:border-[#231A14]/30"
                }`}
              >
                {l.nativeLabel}
              </button>
            );
          })}
          <select
            value={displayLang}
            onChange={(e) => onChangeLang(e.target.value as SupportedLang)}
            aria-label="Select any supported Indian language"
            className="min-h-11 min-w-0 flex-1 rounded-xl border border-[#DFC9A6] bg-[#FAF5EC] px-2.5 text-xs font-semibold text-[#231A14] focus:border-[#C2522D] focus:outline-none"
          >
            {LANGUAGE_LIST.map((l) => (
              <option key={l.code} value={l.code}>
                {l.nativeLabel} ({l.label})
              </option>
            ))}
          </select>
        </div>

        {canUse(session, "radio", "change") && (
          <button
            type="button"
            onClick={() => handleGenerateFresh(displayLang)}
            disabled={generating}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#C2522D]/35 bg-[#C2522D]/10 px-4 py-2.5 text-xs font-semibold text-[#9F3E1E] transition hover:bg-[#C2522D]/16 disabled:opacity-60"
          >
            {generating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Weaving fresh {LANGUAGES[displayLang].nativeLabel} cut...
              </>
            ) : (
              <>
                <RefreshCw className="h-4 w-4" />
                Preview This Week&apos;s Sunday Cut ({notes.length} clips ·{" "}
                {LANGUAGES[displayLang].shortLabel})
              </>
            )}
          </button>
        )}

        {/* Share with Ajji + One-tap Reply (or Try Elder Page in sample demo) */}
        <div className={`mt-2.5 grid gap-2 ${canReply || !isReal ? "grid-cols-2" : ""}`}>
          <button
            type="button"
            onClick={handleShareWithFamily}
            className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[#2F6B55] px-3 py-2.5 text-xs font-semibold text-white hover:bg-[#245543]"
          >
            <Share2 className="h-3.5 w-3.5" />
            Share Link
          </button>
          {!isReal && !canReply && (
            <a
              href="/elder"
              className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#2F6B55]/40 bg-[#2F6B55]/10 px-3 py-2.5 text-xs font-semibold text-[#225241] hover:bg-[#2F6B55]/20"
            >
              Try Elder Page
            </a>
          )}
          {canReply && (
            <button
              type="button"
              onClick={toggleElderReply}
              disabled={replySaving}
              className={`flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-white transition ${
                replyRecording ? "bg-[#9F3E1E]" : "bg-[#C2522D] hover:bg-[#9F3E1E]"
              }`}
            >
              {replySaving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : replyRecording ? (
                <Square className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Mic className="h-3.5 w-3.5" />
              )}
              {replyRecording ? "Stop Reply" : "Reply by Voice"}
            </button>
          )}
        </div>

        {error && (
          <Problem key={tries} className="mt-2 rounded-xl bg-[#C2522D]/10 px-3 py-2 text-[#9F3E1E]">{error}</Problem>
        )}
      </div>

      {/* Chapter List */}
      <div className="space-y-2">
        <p className="px-1 text-[11px] font-medium text-[#6E5B4B]">
          Episode chapters
        </p>
        {episode.segments.map((seg, idx) => {
          const isActive = idx === activeIdx;
          return (
            <button
              key={seg.id}
              type="button"
              onClick={() => playSegmentAt(idx)}
              disabled={replyRecording}
              className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 text-left transition ${
                isActive
                  ? "border-[#C2522D]/50 bg-[#FFFBF4]"
                  : "border-[#E8DCCA] bg-[#FFFBF4]/70 hover:bg-[#FFFBF4]"
              }`}
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                    isActive
                      ? "bg-[#C2522D] text-white"
                      : "bg-[#E8DCCA]/70 text-[#6E5B4B]"
                  }`}
                >
                  {idx + 1}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-[#231A14]">
                    {seg.speakerLabel}
                  </p>
                  <p className="truncate text-[11px] text-[#6E5B4B]">
                    {seg.englishCaption}
                  </p>
                </div>
              </div>
              <span className="shrink-0 text-[10px] font-medium text-[#6E5B4B]">
                {seg.durationHintSec > 0 && `${seg.durationHintSec}s`}
              </span>
            </button>
          );
        })}
      </div>

      {/* Persisted Weekly Archive */}
      {episodes.length > 1 && (
        <div className="space-y-2 pt-2">
          <p className="px-1 text-[11px] font-medium text-[#6E5B4B]">
            Past Sunday archive ({episodes.length})
          </p>
          <div className="space-y-1.5">
            {episodes.map((ep) => {
              const selected = ep.id === episode.id;
              return (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => onSelectEpisode(ep)}
                  className={`flex w-full items-center justify-between rounded-2xl border px-3.5 py-2.5 text-left text-xs transition ${
                    selected
                      ? "border-[#231A14] bg-[#231A14] text-[#FAF5EC]"
                      : "border-[#E8DCCA] bg-[#FFFBF4] text-[#231A14] hover:border-[#231A14]/30"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{ep.title}</p>
                    <p className={`text-[10px] ${selected ? "text-[#EAD9C3]" : "text-[#6E5B4B]"}`}>
                      {ep.editionLabel} · {LANGUAGES[ep.language].nativeLabel}
                    </p>
                  </div>
                  <span className="shrink-0 text-[10px] font-semibold">
                    {ep.segments.length} ch
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
