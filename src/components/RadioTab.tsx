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
  Sparkles,
  Square,
} from "lucide-react";
import { LANGUAGE_LIST, LANGUAGES } from "@/lib/languages";
import { playAudioUrl, playBase64Audio, playRadioChime, speakFallback } from "@/lib/audio";
import type {
  FamilyMember,
  SupportedLang,
  VoiceNote,
  WeeklyEpisode,
} from "@/lib/types";

interface RadioTabProps {
  episode: WeeklyEpisode;
  episodes: WeeklyEpisode[];
  members: FamilyMember[];
  notes: VoiceNote[];
  displayLang: SupportedLang;
  seniorMode: boolean;
  appMode: "live" | "demo";
  onChangeLang: (lang: SupportedLang) => void;
  onSelectEpisode: (ep: WeeklyEpisode) => void;
  onEpisodeGenerated: (ep: WeeklyEpisode, archive: WeeklyEpisode[]) => void;
  onQuickReplySaved: (msg: string) => void;
}

export function RadioTab({
  episode,
  episodes,
  members: _members,
  notes,
  displayLang,
  seniorMode,
  appMode,
  onChangeLang,
  onSelectEpisode,
  onEpisodeGenerated,
  onQuickReplySaved,
}: RadioTabProps) {
  const [playing, setPlaying] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replyRecording, setReplyRecording] = useState(false);
  const [replySaving, setReplySaving] = useState(false);
  const replyRecorderRef = useRef<MediaRecorder | null>(null);
  const replyChunksRef = useRef<Blob[]>([]);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const stopSpeakRef = useRef<(() => void) | null>(null);
  const playingRef = useRef(false);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  useEffect(() => {
    return () => {
      stopAllAudio();
    };
  }, []);

  function stopAllAudio() {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
      audioElRef.current = null;
    }
    if (stopSpeakRef.current) {
      stopSpeakRef.current();
      stopSpeakRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }

  function playSegmentAt(idx: number, ep: WeeklyEpisode = episode) {
    stopAllAudio();
    if (idx >= ep.segments.length) {
      setPlaying(false);
      setActiveIdx(0);
      return;
    }
    const seg = ep.segments[idx];
    setActiveIdx(idx);
    setPlaying(true);
    playingRef.current = true;

    const advance = () => {
      if (!playingRef.current) return;
      if (idx + 1 < ep.segments.length) {
        playSegmentAt(idx + 1, ep);
      } else {
        setPlaying(false);
        setActiveIdx(0);
      }
    };

    if (seg.audioUrl) {
      audioElRef.current = playAudioUrl(seg.audioUrl, advance);
    } else if (seg.audioBase64) {
      audioElRef.current = playBase64Audio(seg.audioBase64, advance);
    } else {
      // Try live cached TTS on the fly if key is active, otherwise browser SpeechSynthesis fallback
      if (appMode === "live") {
        fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: seg.text,
            language: ep.language,
            pace: seniorMode ? 0.88 : 0.96,
          }),
        })
          .then((r) => r.json())
          .then((d) => {
            if (!playingRef.current) return;
            if (d.audioUrl) {
              audioElRef.current = playAudioUrl(d.audioUrl, advance);
            } else if (d.audioBase64) {
              audioElRef.current = playBase64Audio(d.audioBase64, advance);
            } else {
              stopSpeakRef.current = speakFallback(
                seg.text,
                ep.language,
                seniorMode ? 0.86 : 0.96,
                advance
              );
            }
          })
          .catch(() => {
            if (!playingRef.current) return;
            stopSpeakRef.current = speakFallback(
              seg.text,
              ep.language,
              seniorMode ? 0.86 : 0.96,
              advance
            );
          });
      } else {
        stopSpeakRef.current = speakFallback(
          seg.text,
          ep.language,
          seniorMode ? 0.86 : 0.96,
          advance
        );
      }
    }
  }

  function handlePlayPause() {
    if (playing) {
      setPlaying(false);
      playingRef.current = false;
      stopAllAudio();
    } else {
      if (activeIdx === 0) playRadioChime();
      window.setTimeout(() => playSegmentAt(activeIdx), activeIdx === 0 ? 480 : 0);
    }
  }

  async function handleGenerateFresh(targetLang: SupportedLang = displayLang) {
    stopAllAudio();
    setPlaying(false);
    setGenerating(true);
    setError(null);
    try {
      const res = await fetch("/api/episode", {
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
    const url = `${window.location.origin}/?tab=radio&lang=${displayLang}&senior=1`;
    const msg =
      displayLang === "kn-IN"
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
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      replyChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) replyChunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(replyChunksRef.current, { type: rec.mimeType || "audio/webm" });
        setReplySaving(true);
        try {
          const fd = new FormData();
          fd.append("file", blob, "elder-reply.webm");
          fd.append("memberId", _members[0]?.id || "ajji");
          fd.append("language", displayLang);
          fd.append("sourceLabel", "mic");
          const res = await fetch("/api/voice-note", { method: "POST", body: fd });
          if (res.ok) {
            onQuickReplySaved("Voice reply sent to Call Radar & next Sunday's show!");
          }
        } finally {
          setReplySaving(false);
        }
      };
      replyRecorderRef.current = rec;
      rec.start();
      setReplyRecording(true);
    } catch {
      setError("Mic access blocked — allow microphone to record a quick reply.");
    }
  }

  const currentSegment = episode.segments[activeIdx] || episode.segments[0];
  const progressPct = Math.round(
    ((activeIdx + (playing ? 0.65 : 0)) / Math.max(1, episode.segments.length)) * 100
  );

  return (
    <div className="space-y-4 pb-6">
      {/* Radio Hero Card */}
      <div className="relative overflow-hidden rounded-[28px] border border-[#3E2C22] bg-gradient-to-br from-[#2B1F17] via-[#231A14] to-[#3B2619] p-5 text-[#FAF5EC] shadow-xl">
        <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-[#D99429]/15 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-10 -left-10 h-40 w-40 rounded-full bg-[#C2522D]/20 blur-2xl" />

        <div className="relative flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#D99429]/20 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-[#F4C465]">
            <Radio className="h-3 w-3" />
            Weekly · {episode.editionLabel}
          </span>
          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium text-[#EAD9C3]">
            {LANGUAGES[episode.language].nativeLabel}
          </span>
        </div>

        <h2 className={`relative mt-4 font-display font-semibold leading-tight text-[#FFF8EE] ${seniorMode ? "text-3xl" : "text-2xl"}`}>
          {episode.title}
        </h2>
        <p className="relative mt-1 text-xs text-[#D9C7B2]">{episode.subtitle}</p>

        {/* Tactile Visualizer */}
        <div className="relative my-5 flex items-center justify-between rounded-2xl border border-white/10 bg-black/20 px-4 py-3">
          <div className="flex h-8 items-end gap-1">
            <span
              className={`w-1.5 rounded-full bg-[#D99429] transition-all ${
                playing ? "h-8 animate-eq-1" : "h-2.5 opacity-50"
              }`}
            />
            <span
              className={`w-1.5 rounded-full bg-[#C2522D] transition-all ${
                playing ? "h-8 animate-eq-2" : "h-4 opacity-50"
              }`}
            />
            <span
              className={`w-1.5 rounded-full bg-[#F4C465] transition-all ${
                playing ? "h-8 animate-eq-3" : "h-3 opacity-50"
              }`}
            />
            <span
              className={`w-1.5 rounded-full bg-[#C2522D] transition-all ${
                playing ? "h-8 animate-eq-4" : "h-5 opacity-50"
              }`}
            />
            <span
              className={`w-1.5 rounded-full bg-[#D99429] transition-all ${
                playing ? "h-8 animate-eq-2" : "h-2 opacity-50"
              }`}
            />
          </div>

          <div className="text-right">
            <p className="text-[11px] font-semibold text-[#F4C465]">
              {playing ? "ON AIR" : "READY"} · Track {activeIdx + 1}/{episode.segments.length}
            </p>
            <p className="text-[10px] text-[#D9C7B2]">Host: {episode.hostName}</p>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="relative mb-4 h-1.5 w-full overflow-hidden rounded-full bg-white/15">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#D99429] to-[#C2522D] transition-all duration-500"
            style={{ width: `${Math.min(100, progressPct)}%` }}
          />
        </div>

        {/* Play Controls */}
        <div className="relative flex items-center gap-2.5">
          <button
            type="button"
            onClick={handlePlayPause}
            className={`flex flex-1 items-center justify-center gap-2.5 rounded-2xl bg-[#C2522D] font-semibold text-white shadow-lg shadow-[#C2522D]/30 transition hover:bg-[#d35e37] ${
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
            className="flex h-[50px] w-[50px] items-center justify-center rounded-2xl border border-white/15 bg-white/10 text-[#FFF8EE] hover:bg-white/20"
          >
            <SkipForward className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Live Caption Box */}
      {currentSegment && (
        <div className="rounded-2xl border border-[#DFC9A6] bg-[#FFFBF4] p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#C2522D]">
            {currentSegment.speakerLabel}
          </p>
          <p className={`mt-1.5 font-medium leading-relaxed text-[#231A14] ${seniorMode ? "text-lg" : "text-sm"}`}>
            {currentSegment.text}
          </p>
          {episode.language !== "en-IN" && (
            <p className="mt-2 border-t border-[#E8DCCA] pt-2 text-xs italic text-[#6E5B4B]">
              {currentSegment.englishCaption}
            </p>
          )}
        </div>
      )}

      {/* Language + Generate Fresh Preview */}
      <div className="rounded-2xl border border-[#E8DCCA] bg-[#FFFBF4] p-4">
        <p className="mb-2 text-xs font-semibold text-[#6E5B4B]">
          Broadcast this Sunday edition in:
        </p>
        <div className="mb-3 grid grid-cols-3 gap-2">
          {LANGUAGE_LIST.map((l) => {
            const active = displayLang === l.code;
            return (
              <button
                key={l.code}
                type="button"
                onClick={() => onChangeLang(l.code)}
                className={`rounded-xl border py-2 text-xs font-semibold transition ${
                  active
                    ? "border-[#231A14] bg-[#231A14] text-[#FAF5EC]"
                    : "border-[#E8DCCA] bg-[#FAF5EC] text-[#6E5B4B] hover:border-[#231A14]/30"
                }`}
              >
                {l.nativeLabel}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => handleGenerateFresh(displayLang)}
          disabled={generating}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#C2522D]/35 bg-[#C2522D]/10 px-4 py-2.5 text-xs font-semibold text-[#9F3E1E] transition hover:bg-[#C2522D]/16 disabled:opacity-60"
        >
          {generating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Weaving fresh {LANGUAGES[displayLang].nativeLabel} cut...
            </>
          ) : (
            <>
              {appMode === "live" ? (
                <Sparkles className="h-4 w-4" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              Preview This Week&apos;s Sunday Cut ({notes.length} clips ·{" "}
              {LANGUAGES[displayLang].shortLabel})
            </>
          )}
        </button>

        {/* Share with Ajji + One-tap Reply */}
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleShareWithFamily}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-[#2F6B55] px-3 py-2.5 text-xs font-semibold text-white hover:bg-[#245543]"
          >
            <Share2 className="h-3.5 w-3.5" />
            Share Link
          </button>
          <button
            type="button"
            onClick={toggleElderReply}
            disabled={replySaving}
            className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-white transition ${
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
        </div>

        {error && (
          <p className="mt-2 rounded-xl bg-[#C2522D]/10 px-3 py-2 text-xs text-[#9F3E1E]">
            {error}
          </p>
        )}
      </div>

      {/* Chapter List */}
      <div className="space-y-2">
        <p className="px-1 text-[11px] font-bold uppercase tracking-[0.14em] text-[#6E5B4B]">
          Episode Chapters
        </p>
        {episode.segments.map((seg, idx) => {
          const isActive = idx === activeIdx;
          return (
            <button
              key={seg.id}
              type="button"
              onClick={() => playSegmentAt(idx)}
              className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 text-left transition ${
                isActive
                  ? "border-[#C2522D]/50 bg-[#FFFBF4] shadow-sm"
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
              <span className="shrink-0 text-[10px] font-medium text-[#8E7A68]">
                {seg.durationHintSec}s
              </span>
            </button>
          );
        })}
      </div>

      {/* Persisted Weekly Archive */}
      {episodes.length > 1 && (
        <div className="space-y-2 pt-2">
          <p className="px-1 text-[11px] font-bold uppercase tracking-[0.14em] text-[#6E5B4B]">
            Past Sunday Archive ({episodes.length})
          </p>
          <div className="space-y-1.5">
            {episodes.map((ep) => {
              const selected = ep.id === episode.id;
              return (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => {
                    stopAllAudio();
                    setPlaying(false);
                    setActiveIdx(0);
                    onSelectEpisode(ep);
                  }}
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
