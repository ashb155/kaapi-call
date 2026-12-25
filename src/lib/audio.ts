"use client";

import { LANGUAGES } from "./languages";
import type { SupportedLang } from "./types";

/**
 * Plays a gentle warm marimba-style Kaapi & Call radio intro chime using Web Audio API.
 * Zero external MP3 dependencies, works offline.
 */
export function playRadioChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const notes = [392.0, 493.88, 587.33, 783.99]; // G4, B4, D5, G5 — warm morning chord
    const now = ctx.currentTime;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.09, now + idx * 0.11 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.85);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.9);
    });
  } catch {
    // Ignore autoplay errors silently
  }
}

let playing: HTMLAudioElement | null = null;

/** Silences whatever is playing, for when someone else's link opens on this phone. */
export function stopSound(): void {
  playing?.pause();
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

export function playAudioUrl(
  url: string,
  onEnd?: () => void
): HTMLAudioElement | null {
  if (typeof window === "undefined" || !url) return null;
  const audio = new Audio(url);
  playing = audio;
  if (onEnd) {
    audio.onended = onEnd;
    audio.onerror = onEnd;
  }
  audio.play().catch(() => {
    onEnd?.();
  });
  return audio;
}

/** Length of a clip in whole seconds, or 0 if the browser can't tell. */
export function readAudioDuration(clip: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(clip);
    const audio = new Audio();
    const done = () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(audio.duration) ? Math.round(audio.duration) : 0);
    };
    const timer = window.setTimeout(done, 3000);
    audio.preload = "metadata";
    audio.onloadedmetadata = done;
    audio.onerror = done;
    audio.src = url;
  });
}

export function playBase64Audio(
  base64Wav: string,
  onEnd?: () => void
): HTMLAudioElement | null {
  return playAudioUrl(`data:audio/wav;base64,${base64Wav}`, onEnd);
}

/**
 * Plays spoken text using browser SpeechSynthesis as a Demo Mode fallback
 * when SARVAM_API_KEY isn't configured yet.
 */
export function speakFallback(
  text: string,
  lang: SupportedLang,
  rate = 0.95,
  onEnd?: () => void
): () => void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    const t = globalThis.setTimeout(() => onEnd?.(), Math.min(4500, Math.max(1800, text.length * 42)));
    return () => globalThis.clearTimeout(t);
  }

  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = LANGUAGES[lang].browserLocale;
  utter.rate = rate;

  const voices = window.speechSynthesis.getVoices();
  const matched =
    voices.find((v) => v.lang.toLowerCase().startsWith(lang.toLowerCase())) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(lang.split("-")[0].toLowerCase())) ||
    voices.find((v) => v.lang.toLowerCase().includes("en-in"));
  if (matched) utter.voice = matched;

  let finished = false;
  const done = () => {
    if (!finished) {
      finished = true;
      onEnd?.();
    }
  };

  utter.onend = done;
  utter.onerror = done;

  // Safety timeout in case a headless/silent browser stalls onended
  const safety = window.setTimeout(done, Math.min(22000, Math.max(4000, text.length * 90)));

  window.speechSynthesis.speak(utter);

  return () => {
    finished = true;
    window.clearTimeout(safety);
    window.speechSynthesis.cancel();
  };
}
