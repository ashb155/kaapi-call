import { ELDER_TEXT, type SpokenLine } from "./elder-text";
import { LANGUAGES } from "./languages";
import type { SupportedLang } from "./types";

// Reads the elder page's lines aloud: a recording of the line if there is one, or the phone's own voice.

const phone = () => (typeof speechSynthesis === "undefined" ? undefined : speechSynthesis);

/** Only ever a voice for this language. Another one would read it as nonsense. */
function phoneVoice(lang: SupportedLang): SpeechSynthesisVoice | undefined {
  const [code] = LANGUAGES[lang].browserLocale.split("-");
  const same = phone()?.getVoices().filter((v) => v.lang.toLowerCase().split(/[-_]/)[0] === code) ?? [];
  return same.find((v) => /[-_]in$/i.test(v.lang)) ?? same[0];
}

export const canSpeak = (lang: SupportedLang) => ELDER_TEXT[lang].checked || phoneVoice(lang) !== undefined;

let turn = 0;
let player: HTMLAudioElement | undefined; // one for the page: a phone lets it play later once a tap has started it
let speaking: SpeechSynthesisUtterance | undefined; // held here, or Chrome can drop it and never say it ended

/** Silence, now and for whatever was still to come. */
export function hush(): void {
  turn++;
  player?.pause();
  phone()?.cancel();
}

/** Call in the first tap. An iPhone's voice stays off until something is spoken inside one, and then "Sent" can be heard. */
export function wake(): void {
  if (typeof SpeechSynthesisUtterance !== "undefined") phone()?.speak(new SpeechSynthesisUtterance(""));
}

/** True when it played to the end. */
const playRecording = (lang: SupportedLang, line: SpokenLine) =>
  new Promise<boolean>((done) => {
    player ??= new Audio();
    player.onended = () => done(true);
    player.src = `/elder/${lang}/${line}.wav`;
    player.play().catch(() => done(false)); // there is no such file, or the phone won't play it
  });

const sayWith = (voice: SpeechSynthesisVoice, text: string) =>
  new Promise<void>((done) => {
    speaking = new SpeechSynthesisUtterance(text);
    Object.assign(speaking, { voice, lang: voice.lang, rate: 0.9, onend: done, onerror: done });
    phone()?.speak(speaking);
  });

export async function speak(lang: SupportedLang, lines: SpokenLine[]): Promise<void> {
  hush();
  const mine = turn;
  for (const line of lines) {
    if (mine !== turn) return;
    if (ELDER_TEXT[lang].checked && (await playRecording(lang, line))) continue;
    const voice = phoneVoice(lang);
    if (mine !== turn || !voice) return;
    await sayWith(voice, ELDER_TEXT[lang][line]);
  }
}
