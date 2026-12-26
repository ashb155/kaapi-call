import type { SupportedLang } from "./types";

// Kept for as long as the page is open, across tab switches and reloads of the family's data,
// because every translation costs credits.
const requests = new Map<string, Promise<string>>();
const failed = new Set<string>();

/**
 * Asks for a translation once. The same words in the same language share one request.
 * A failure is remembered for a minute, or until `again`, for a tap on Try again.
 */
export function translateOnce(
  text: string,
  sourceLang: SupportedLang | "auto",
  targetLang: SupportedLang,
  again = false
): Promise<string> {
  const key = `${sourceLang}|${targetLang}|${text}`;
  const known = requests.get(key);
  if (known && !(again && failed.has(key))) return known;
  failed.delete(key);

  const request = fetch("/api/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, sourceLang, targetLang }),
  })
    .then((r) => r.json())
    .then((d) => {
      if (!d.translatedText) throw new Error("No translation");
      return d.translatedText as string;
    });
  requests.set(key, request);
  // A failure may be asked for again, but not on every refresh
  request.catch(() => {
    failed.add(key);
    setTimeout(() => requests.get(key) === request && requests.delete(key), 60000);
  });
  return request;
}
