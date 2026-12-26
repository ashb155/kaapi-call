import { useEffect, useState } from "react";
import { recordingNow } from "./phone-store";

/** The longest note, in seconds. */
export const NOTE_SECONDS = 120;

/** How long Record rests after a recording ends. A late second tap on Stop lands on the same button. */
const REST_MS = 1000;

/** Gets all that was recorded so far, about every 3 seconds while it runs, for whoever wants to keep it. */
export type OnPart = (soFar: Blob, seconds: number) => void;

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
  /** Stopped, and the last piece of the recording is still on its way. */
  finishing: boolean;
  seconds: number; // 1 for a finished recording of under a second too: see `brief`
  brief: boolean; // finished, and under a second: a slip of the finger
  blob: Blob | null;
  error: "blocked" | "unsupported" | null;
  /**
   * Settles once the recording has ended and is in `blob`, or couldn't start. Does nothing if one is running or
   * waiting, or in the second after one ends (see useRest).
   */
  start(onPart?: OnPart): Promise<void>;
  stop(): void;
  clear(): void;
}

interface Phone {
  openMicrophone: () => Promise<MediaStream>;
  newRecorder: (stream: MediaStream) => MediaRecorder;
  hidden: () => boolean; // the person is in another app
}

export function createRecorder(maxSeconds: number, phone: Phone, changed: () => void): Recorder {
  let current: object | null = null; // the try that is opening the microphone or recording
  let stopCurrent: (() => void) | null = null; // set only while recording
  let finishedAt = -Infinity;

  const set = (now: Partial<Recorder>) => {
    Object.assign(rec, now);
    changed();
  };
  const turnOff = (stream: MediaStream | undefined) => stream?.getTracks().forEach((t) => t.stop());

  const rec: Recorder = {
    state: "idle",
    finishing: false,
    seconds: 0,
    brief: false,
    blob: null,
    error: null,

    async start(onPart) {
      if (current || rec.blob || Math.abs(Date.now() - finishedAt) < REST_MS) return;
      const mine = (current = {});
      set({ state: "idle", seconds: 0, error: null });

      let stream: MediaStream | undefined;
      try {
        stream = await phone.openMicrophone();
        if (current !== mine) return turnOff(stream); // stopped before it opened
        // Checked only now, because some phones hide the page behind their own permission question
        if (phone.hidden()) {
          current = null;
          return turnOff(stream);
        }
        // No format is asked for: each phone picks one it can record, mp4 on an iPhone and webm on Android
        const recorder = phone.newRecorder(stream);
        await new Promise<void>((done) => {
          const chunks: Blob[] = [];
          const startedAt = performance.now(); // not the clock, which can be changed meanwhile
          let endedAt = 0;
          let partAt = -Infinity;
          let finished = false;
          let giveUp: ReturnType<typeof setTimeout>;
          const elapsed = () => ((endedAt || performance.now()) - startedAt) / 1000;

          const length = () => Math.max(1, Math.round(elapsed()));
          const sound = () => new Blob(chunks, { type: recorder.mimeType || chunks[0].type });

          const stop = () => {
            if (endedAt) return;
            endedAt = performance.now();
            clearInterval(timer);
            if (recorder.state !== "inactive") recorder.stop();
            // The last audio still arrives: Safari's makers do the same, https://webkit.org/blog/11353/mediarecorder-api/
            turnOff(stream);
            giveUp = setTimeout(finish, 10_000); // a slow phone may need a while for the last piece
            if (!finished) set({ finishing: true });
          };
          const finish = () => {
            if (finished) return;
            finished = true;
            stop(); // when the browser ended the recording itself, such as after an error
            clearTimeout(giveUp);
            if (chunks.length) finishedAt = Date.now(); // after an empty one they are asked to try again
            current = stopCurrent = null;
            set({
              state: "stopped",
              finishing: false,
              seconds: chunks.length ? length() : 0,
              brief: elapsed() < 1,
              blob: chunks.length ? sound() : null,
            });
            done();
          };
          recorder.ondataavailable = (ev) => {
            if (ev.data.size > 0) chunks.push(ev.data);
            // Pieces come every second. After Stop the whole recording is next, so there are no more parts.
            if (!onPart || endedAt || !chunks.length || elapsed() < 1 || elapsed() - partAt < 2.5) return;
            partAt = elapsed();
            onPart(sound(), length());
          };
          recorder.onstop = finish;

          // In pieces of a second: Safari gives no last piece when the microphone goes away by itself
          recorder.start(1000);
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
export async function recordClip(
  rec: Recorder,
  onPart?: OnPart
): Promise<{ blob: Blob; seconds: number; brief: boolean } | null> {
  await rec.start(onPart);
  const { blob, seconds, brief } = rec;
  if (!blob) return null;
  rec.clear(); // so nobody else can take it
  return { blob, seconds, brief };
}

/** True for the second in which Record ignores taps, so the button can show it. Call `rest` when a recording ends. */
export function useRest(): [boolean, () => void] {
  const [resting, setResting] = useState(false);
  useEffect(() => {
    if (!resting) return;
    const timer = setTimeout(() => setResting(false), REST_MS);
    return () => clearTimeout(timer);
  }, [resting]);
  return [resting, () => setResting(true)];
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
        hidden: () => document.hidden,
      },
      () => {
        if (rec.state === "recording") recordingNow.add(rec);
        else recordingNow.delete(rec);
        redraw((n) => n + 1);
      }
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
