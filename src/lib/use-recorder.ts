import { useEffect, useState } from "react";

/** The longest note, in seconds. */
export const NOTE_SECONDS = 120;

/** What to tell someone, for each `error`. */
export const RECORDER_ERRORS = {
  blocked: "Allow the microphone in your browser settings, then tap record again.",
  unsupported: "No microphone is working here, so attach a recording or type instead.",
};

/** Why a recording ended when nobody tapped Stop. */
export function whyItStopped(seconds: number): string {
  return `${seconds >= NOTE_SECONDS ? "That's the 2 minute limit." : "The microphone stopped."} Your recording is kept.`;
}

export function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Read the fields fresh each time: they change in place, also after the screen has gone. */
export interface Recorder {
  /** "recording" lasts until the audio is in hand, a moment after stop(). "stopped" without a blob means it was empty. */
  state: "idle" | "recording" | "stopped";
  seconds: number;
  blob: Blob | null;
  error: "blocked" | "unsupported" | null;
  /** Settles once the recording has ended and is in `blob`, or couldn't start. Does nothing if one is running or waiting. */
  start(): Promise<void>;
  stop(): void;
  clear(): void;
}

interface Phone {
  openMicrophone: () => Promise<MediaStream>;
  newRecorder: (stream: MediaStream) => MediaRecorder;
}

export function createRecorder(maxSeconds: number, phone: Phone, changed: () => void): Recorder {
  let current: object | null = null; // the try that is opening the microphone or recording
  let stopCurrent: (() => void) | null = null; // set only while recording

  const set = (now: Partial<Recorder>) => {
    Object.assign(rec, now);
    changed();
  };
  const turnOff = (stream: MediaStream | undefined) => stream?.getTracks().forEach((t) => t.stop());

  const rec: Recorder = {
    state: "idle",
    seconds: 0,
    blob: null,
    error: null,

    async start() {
      if (current || rec.blob) return;
      const mine = (current = {});
      set({ state: "idle", seconds: 0, error: null });

      let stream: MediaStream | undefined;
      try {
        stream = await phone.openMicrophone();
        if (current !== mine) return turnOff(stream); // stopped before it opened
        // No format is asked for: each phone picks one it can record, mp4 on an iPhone and webm on Android
        const recorder = phone.newRecorder(stream);
        await new Promise<void>((done) => {
          const chunks: Blob[] = [];
          const startedAt = Date.now();
          let endedAt = 0;
          const elapsed = () => ((endedAt || Date.now()) - startedAt) / 1000;

          const stop = () => {
            endedAt ||= Date.now();
            clearInterval(timer);
            if (recorder.state !== "inactive") recorder.stop();
          };
          recorder.ondataavailable = (ev) => {
            if (ev.data.size > 0) chunks.push(ev.data);
          };
          // Also runs when the browser ends the recording itself, such as after an error
          recorder.onstop = () => {
            stop();
            turnOff(stream);
            current = stopCurrent = null;
            set({
              state: "stopped",
              seconds: chunks.length ? Math.max(1, Math.round(elapsed())) : 0,
              blob: chunks.length ? new Blob(chunks, { type: recorder.mimeType || chunks[0].type }) : null,
            });
            done();
          };

          recorder.start();
          const timer = setInterval(() => {
            if (elapsed() >= maxSeconds) stop();
            else if (Math.floor(elapsed()) !== rec.seconds) set({ seconds: Math.floor(elapsed()) });
          }, 250);
          for (const track of stream!.getTracks()) {
            track.addEventListener("ended", stop); // unplugged, or permission taken back
            track.addEventListener("mute", stop); // a phone call has the microphone
          }
          stopCurrent = stop;
          set({ state: "recording" });
        });
      } catch (err) {
        turnOff(stream);
        if (current !== mine) return;
        current = null;
        const refused = err instanceof DOMException && err.name === "NotAllowedError";
        set({ error: refused ? "blocked" : "unsupported" });
      }
    },

    stop() {
      if (stopCurrent) stopCurrent();
      else current = null;
    },

    clear() {
      if (!current) set({ state: "idle", seconds: 0, blob: null, error: null });
    },
  };
  return rec;
}

/** Records once and takes the finished recording, or gives null. Works after the screen has gone too. */
export async function recordClip(rec: Recorder): Promise<{ blob: Blob; seconds: number } | null> {
  await rec.start();
  const { blob, seconds } = rec;
  if (!blob) return null;
  rec.clear(); // so nobody else can take it
  return { blob, seconds };
}

/** One microphone for one screen. Leaving the screen, or the app, stops it. */
export function useRecorder({ maxSeconds }: { maxSeconds: number }): Recorder {
  const [, redraw] = useState(0);
  const [rec] = useState(() =>
    createRecorder(
      maxSeconds,
      {
        openMicrophone: () => navigator.mediaDevices.getUserMedia({ audio: true }),
        newRecorder: (stream) => new MediaRecorder(stream),
      },
      () => redraw((n) => n + 1)
    )
  );
  useEffect(() => {
    const appLeft = () => {
      if (document.hidden && rec.state === "recording") rec.stop();
    };
    document.addEventListener("visibilitychange", appLeft);
    return () => {
      document.removeEventListener("visibilitychange", appLeft);
      rec.stop();
    };
  }, [rec]);
  return rec;
}
