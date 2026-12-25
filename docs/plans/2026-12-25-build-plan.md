# Kaapi & Call Build Plan, 25 to 29 December

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An elder taps one link and talks. The right person in the family then sees who to call, why, and in whose words.

**Architecture:** One Next.js server with SQLite on a permanent disk. Every request is tied to one person by a private link. The AI reads a note, and plain tested code in `src/lib/radar.ts` decides the order.

**Tech Stack:** Next.js 15.5, React 19, `node:sqlite`, Sarvam APIs, Node's built-in test runner with `tsx`.

**Spec:** [DECISIONS.md](../DECISIONS.md) first, then [PRD.md](../PRD.md). Known gaps are numbered in [STATUS.md](../STATUS.md).

## Global Constraints

- Never save or show invented text as real. If something fails, say so and offer a retry.
- Save every note before processing it.
- Never print, log or commit the Sarvam key. Tests never call Sarvam: they replace `globalThis.fetch`.
- Never use the server's clock for a person's "today" or "evening". Use their time zone.
- No default country, `+91` or emergency number.
- No new packages except `tsx` as a dev dependency.
- Commit locally with no Claude credit. Never push without being asked.
- Never touch the repo's own `data/` folder. Tests set `DATA_DIR` to a temporary folder.
- User-facing text is short and plain. No em dashes.

## Review Focus

1. A note arrives while the server restarts. It must become "couldn't read it" with a retry, not stay stuck. (Task 2)
2. A family member opens someone else's link on the same phone. They become that person, and see nothing of the first family. (Task 4)
3. WhatsApp previews a link before anyone taps it. Nothing may change or expire. (Task 4)
4. A worry said as a joke, or in a language outside our 11. It must still reach the top or group 2. (Task 5)
5. The elder's evening falls on a different date from the caller's. The follow-up must show the right day for both. (Task 7)

## How to work

- **Branches:** `build` is the working branch. Each task gets its own branch and worktree under `.worktrees/`. `main` stays untouched until Aneesh says push.
- **Parallel tracks:** two agents never edit the same file, and only one task at a time may touch `src/lib/db.ts`.
- **Ports:** main checkout 3000, then 3101 and up, one per worktree. Each worktree has its own `data/`, because the data folder follows the working folder.
- **Skills:** `test-driven-development` for privacy, Radar and server logic. `systematic-debugging` for bugs. `requesting-code-review` before every merge into `build`. `finishing-a-development-branch` at the end.
- **After each stage:** give Aneesh a phone checklist of 5 minutes or less, and update `docs/STATUS.md`.

## Stages

| Stage | When | Tasks | Works on the live site when |
|---|---|---|---|
| 1 | 25 Dec, night | 1, 2, 3 | A note sent from a phone survives a failure and a restart |
| 2 | 26 Dec | 4 to 10 | **9 PM gate:** two families can't reach each other |
| 3 | 27 Dec | 11, 12 | An elder sends a note from a real phone |
| 4 | 27 night, 28 Dec | 13, 14, 15 | Each feature passes the privacy test |
| 5 | 28 Dec, 8 PM | 16 | Nothing new. Unfinished features stay off. |
| 6 | 29 Dec | 17 | Submitted by 8 PM |

**Cut line, first to go:** 15 Ask, 14 Memories, 13 Radio, 12's private copy for each judge (use one shared play-only sample instead). **Never cut:** 2, 4, 5, 8, 10.

**If the 9 PM gate fails:** tell Aneesh at once. Run one password-protected copy per family with Task 3's password.
**If the elder page isn't working on a real phone by the night of the 27th:** upload WhatsApp notes on the 28th.

---

# Stage 1: 25 December, night

Tasks 1, 2 and 3 run in parallel. They share no files.

### Task 1: Speech test

**Files:**
- Create: `scripts/speech-test.mjs`

**Interfaces:**
- Produces: a printed table and WAV files. It answers gap 18 for Task 6.

- [ ] **Step 1:** Write the script. Run it with `node --env-file=.env.local scripts/speech-test.mjs <output folder>`. It makes at most 4 calls to `POST https://api.sarvam.ai/text-to-speech`, all on `bulbul:v4-flash` with **no fallback**:
  1. Kannada, `chaitra_kn_conversation`, field `target_language_code`
  2. The same text and voice, field `language_code`
  3. Telugu, `sravani_te_companion`, with a field that worked
  4. Tamil, `meenakshi_ta_narration`, with a field that worked
- [ ] **Step 2:** Print for each call: status, model, voice, field, audio length in seconds, and Sarvam's error message. Never print the key. If both 1 and 2 fail, stop.
- [ ] **Step 3:** Run it without a key. Expected: "No SARVAM_API_KEY found" and exit code 1.
- [ ] **Step 4:** Commit: `test: add a four-call speech check`

### Task 2: Save notes first

**Files:**
- Create: `src/lib/process-note.ts`, `src/lib/process-note.test.ts`, `src/app/api/voice-note/[id]/retry/route.ts`
- Modify: `src/lib/db.ts`, `src/lib/storage.ts`, `src/lib/types.ts`, `src/app/api/voice-note/route.ts`, `src/components/GroupChatTab.tsx`, `src/components/VoiceDropSheet.tsx`, `src/components/TodayTab.tsx`, `src/components/KaapiCallApp.tsx`, `package.json`

**Interfaces:**
- Produces in `types.ts`: `type NoteStatus = "processing" | "ready" | "failed"`; `VoiceNote.status: NoteStatus`; `VoiceNote.failReason?: "no_key" | "no_speech" | "service" | "interrupted"`; `VoiceNote.mood: MoodTag | ""`
- Produces in `db.ts`: `insertPendingNote(note: VoiceNote): void`; `getVoiceNote(id: string): VoiceNote | null`; `finishVoiceNote(note: VoiceNote, nudge: CallNudge): void`; `failVoiceNote(id: string, reason: NonNullable<VoiceNote["failReason"]>): void`; `restartVoiceNote(id: string): boolean`
- Produces in `process-note.ts`: `processNote(noteId: string): Promise<void>`. It never throws.
- Produces in `storage.ts`: the data folder is `process.env.DATA_DIR`, or `data` in the working folder

**Behaviour:**
- `POST /api/voice-note` saves the audio, inserts the row as `processing`, answers at once, then runs `processNote` inside `after()` from `next/server`.
- `finishVoiceNote` writes the note and its card in one transaction.
- On first open, `db.ts` marks any row still `processing` as `failed` with `interrupted`.
- `failVoiceNote` also writes a card: headline `New note from <first name>`, reason `We couldn't read it. Tap to listen.`, urgency `today`, no opening lines.
- If speech to text works but the AI fails: status `ready`, the real words, empty summary, mood `""`, headline `New note from <first name>`, empty reason, no opening lines, urgency `today`.
- Translate only into English and the languages the family's members use. If one fails, leave that language out.
- If Sarvam reports a language outside our 11, keep its code and never relabel it as English.
- Typed text with no key: status `ready` with the typed words and nothing else added.
- Screens: `processing` shows "Listening to it now". `failed` shows the audio, "We couldn't read this one. Tap to listen." and **Try again**. A missing translation shows the original words, with no translation label. A failed send in Group keeps the recording and offers **Send again**.
- Group recordings are timed with a real clock, not the counter that always gave 6 seconds. Attached files read their length from the audio element, and send 0 if it is unknown. Screens hide a length of 0.

- [ ] **Step 1:** Add `tsx` as a dev dependency and the script `"test": "node --import tsx --test \"src/**/*.test.ts\""`
- [ ] **Step 2:** Write failing tests in `process-note.test.ts`, with `DATA_DIR` in a temporary folder and `fetch` replaced:
  - `note is on disk and in the database before Sarvam is called`
  - `no key: status failed, reason no_key, audio kept, transcript empty`
  - `speech to text returns 503: status failed, reason service, card says "We couldn't read it. Tap to listen."`
  - `empty transcript: status failed, reason no_speech`
  - `AI fails after speech works: status ready, transcript is exactly what Sarvam returned, summary "", no opening lines`
  - `Hindi translation fails: translations has no hi-IN key`
  - `retry after a failure: status ready and one card, not two`
  - `row left processing by a crash becomes failed with reason interrupted`
  - `AI leaves out the headline: the note and card are still saved together`
- [ ] **Step 3:** Run `npm test`. Expected: all fail, because the functions don't exist.
- [ ] **Step 4:** Implement until `npm test`, `npm run typecheck` and `npm run build` pass.
- [ ] **Step 5:** Commit: `feat: save every voice note before processing it`

### Task 3: Shared password and hosting

**Files:**
- Create: `src/middleware.ts`, `src/lib/site-password.ts`, `src/lib/site-password.test.ts`, `src/app/unlock/page.tsx`, `src/app/api/unlock/route.ts`
- Modify: `render.yaml`, `.env.example`, `README.md`, `Dockerfile`

**Interfaces:**
- Produces in `site-password.ts`: `SITE_COOKIE = "kc_site"`; `siteToken(password: string): Promise<string>` (SHA-256 hex through Web Crypto); `isPublicPath(pathname: string): boolean`; `siteAccess(input: { password: string | undefined; production: boolean; cookie: string | undefined; pathname: string }): Promise<"allow" | "locked" | "misconfigured">`
- Task 4 extends `isPublicPath`.

**Behaviour:**
- `SITE_PASSWORD` set: pages without the cookie go to `/unlock`, and API calls get 401 JSON.
- Not set, in development: open. Not set, in production: 503 on everything except `/api/status`. Never open by accident.
- Always public: `/unlock`, `/api/unlock`, `/api/status`, `/_next/static/`, `/icon.svg`, `/manifest.json`, `/sw.js`.
- The cookie is httpOnly, `SameSite=Lax`, secure in production, and lasts 7 days.
- `/api/unlock` compares in constant time and allows 10 tries a minute for each address.
- `render.yaml`: add `SITE_PASSWORD` with `sync: false` and `region: singapore`. Keep one instance and the disk at `/app/data`.
- README: fix the disk path to `/app/data`, and add short steps for Render, for the password and for why phones need https.

- [ ] **Step 1:** Write failing tests in `site-password.test.ts`:
  - `right cookie is allowed`, `wrong cookie is locked`, `no cookie is locked`
  - `no password in production is misconfigured`, `no password in development is allowed`
  - `/api/status is always allowed`
  - `/api/statusx, /unlockme and /api/media/notes/a.webm are not public`
- [ ] **Step 2:** Run `node --import tsx --test src/lib/site-password.test.ts`. Expected: fail. If `tsx` isn't installed on this branch, run it with `npx tsx --test`. Don't edit `package.json`: Task 2 owns it.
- [ ] **Step 3:** Implement. Then start the production build with a password on port 3103 and check with `curl`: `/` redirects, `/api/state` gives 401, `/api/media/notes/x` gives 401, `/api/status` gives 200, and the right password opens all of them.
- [ ] **Step 4:** Commit: `feat: protect the site with one shared password`

---

# Stage 2: 26 December

Tasks 4, 5, 6 and 7 run in parallel. Then 8 and 9 run in parallel. Then 10.

### Task 4: Private family links and "me"

The only task touching `src/lib/db.ts` or the existing routes until it merges.

**Files:**
- Create: `src/lib/session.ts`, `src/lib/features.ts`, `src/lib/privacy.test.ts`, `src/app/f/[token]/route.ts`, `src/app/api/families/route.ts`, `src/app/api/links/route.ts`, `src/app/start/page.tsx`
- Modify: `src/lib/db.ts`, `src/lib/events.ts`, `src/lib/storage.ts`, `src/lib/types.ts`, `src/lib/site-password.ts`, every file in `src/app/api/`, `src/components/KaapiCallApp.tsx`, `src/components/FamilySheet.tsx`

**Interfaces:**
- Produces in `session.ts`: `interface Session { familyId: string; memberId: string; role: "caller" | "elder"; kind: "real" | "sample" }`; `getSession(req: NextRequest): Session | null`; `SESSION_COOKIE = "kc_session"`
- Produces in `features.ts`: `type Feature = "radio" | "memories" | "ask"`; `canUse(session: Session, feature: Feature, action: "view" | "change"): boolean`. Real families: all false. Sample: radio and memories view only, ask false.
- Produces in `db.ts`: every exported query takes `familyId: string` first. `createLink(familyId, memberId, role): string` returns a token once. `resetLink(familyId, memberId): string`. `sessionForToken(token: string): Session | null`. `mediaBelongsTo(familyId: string, url: string): boolean`. `createFamily(input): { familyId: string; memberId: string }`
- `members` gains `timezone TEXT` (IANA name), `country TEXT` (two letters) and `role TEXT`, all empty when unknown. `families` gains `kind`. `tts_cache` gains `family_id`.

**Behaviour:**
- Tokens are 32 random bytes. The database stores only their SHA-256. The cookie holds the token, so a reset link stops working on the next request.
- Opening a link only sets the cookie and redirects: callers to `/`, elders to `/elder`. It changes nothing else.
- No session: 401 from every route except `/api/status` and creating a family. An elder may only send a note, and see that it was sent.
- A record or file from another family gives 404. Media is `Cache-Control: private, no-store`.
- Live updates reach only the same family.
- New IDs use `crypto.randomUUID()`. The defaults `"ajji"`, `"+91"` and `SEED_EPISODE` go.
- `/api/state` leaves out radio, memories and ask data when `canUse` is false. An empty family looks empty, never like the sample.
- "Me" is never in my own Radar. The "As:" picker shows only in the sample.

- [ ] **Step 1:** Write failing tests in `privacy.test.ts` with two families, calling the route handlers directly:
  - `family B gets 404 for family A's note, retry, delete, member, reminder, photo and audio link`
  - `family B's state contains no text, name, phone or link from family A`
  - `a copied audio link gives 401 without a cookie and 404 with family B's`
  - `AI speech made for family A gives 404 to family B`
  - `family B's live stream stays silent when family A saves a note`
  - `real family gets 403 from episode, memory, memory-story and ask`
  - `state for a real family has no episodes or memories`
  - `a reset link stops working on the next request`
  - `opening a link twice changes nothing in the database`
  - `an elder can't read state, delete a note or add a member`
  - `every route file under src/app/api answers 401 without a session, except the named public ones` (reads the folder, so a new route can't be forgotten)
- [ ] **Step 2:** Run them. Expected: fail.
- [ ] **Step 3:** Implement. Pass `familyId` explicitly, so the compiler finds every missed call.
- [ ] **Step 4:** `npm test`, `npm run typecheck` and `npm run build` pass. Commit: `feat: private family links`

### Task 5: Radar rules

**Files:**
- Create: `src/lib/radar.ts`, `src/lib/radar.test.ts`, `src/lib/read-note.ts`, `src/lib/read-note.test.ts`, `src/lib/radar-notes.fixture.ts`, `scripts/radar-check.mjs`

**Interfaces:**
- Produces in `radar.ts`:
  - `type RadarGroup = "worry" | "wants_call" | "follow_up" | "overdue" | "good"`
  - `interface NoteReading { worry: "none" | "past" | "now"; wantsCall: boolean; quoteIndex: number | null }`
  - `interface RadarNote { id: string; memberId: string; createdAt: string; status: "processing" | "ready" | "failed"; transcript: string; reading: NoteReading | null }`
  - `interface RadarInput { me: string; now: Date; members: { id: string; everyDays: number; addedAt: string }[]; notes: RadarNote[]; calls: { memberId: string; at: string; outcome: "spoke" | "no_answer" }[]; followUps: { id: string; memberId: string; dueAt: string; done: boolean }[] }`
  - `interface RadarCard { memberId: string; group: RadarGroup; callNow: boolean; unread: boolean; noteId: string | null; quote: string | null; followUpId: string | null; daysSinceCall: number | null; waitingSince: string }`
  - `splitSentences(text: string): string[]`, including the danda `।`
  - `decideRadar(input: RadarInput): RadarCard[]`, one card per person, sorted
- Produces in `read-note.ts`: `readNote(input: { transcript: string; language: string; relation: string }): Promise<NoteReading | null>`. Null when the service fails.

**Behaviour:**
- Only a `spoke` call later than a note clears that note. All uncleared notes count, so a cheerful note never hides an earlier worry.
- Inside "worry", happening now comes before past. After that, the longest wait comes first.
- A `failed` note, or a `ready` note whose reading is null, is group `wants_call`. `unread` is true only for `failed`.
- `readNote` numbers the sentences and asks for a number. An index out of range becomes null, and the card shows no quote.
- `readNote` asks Prism (`POST /v2/systemone`, `sarvam-prism`) three yes/no questions: any worry, clearly over, wants or needs a call. Worry at 0.40 or more counts. It is `past` only when "clearly over" is 0.80 or more. "Fine now" never removes the worry. The sentence number comes from `sarvam-105b`.
- If a worry is found but no sentence is picked, the card still goes to the top, without a quote.
- `sarvam-105b` can spend its whole token limit thinking and return nothing (gap 35). Test the sentence step with an empty reply.

- [ ] **Step 1:** Write failing tests in `radar.test.ts`:
  - `order is worry, wants_call, follow_up, overdue, good`
  - `worry now sorts above worry past, and only now sets callNow`
  - `a called card does not come back the next day` (gap 15)
  - `after a call, overdue returns once the chosen gap passes` (gaps 15 and 16)
  - `no_answer keeps the card`
  - `a cheerful note after a worrying one keeps the worry on top`
  - `an unread note is wants_call with unread true`
  - `I never appear in my own Radar` (gap 21)
  - `the quote is a sentence copied from the transcript, for every fixture`
  - `someone never called counts from the day they were added`
- [ ] **Step 2:** Write failing tests in `read-note.test.ts` with `fetch` replaced: `worry 0.45 and over 0.50 is now`, `worry 0.45 and over 0.85 is past`, `service error gives null`, `sentence 99 gives quoteIndex null but keeps the worry`
- [ ] **Step 3:** Implement until they pass.
- [ ] **Step 4:** Write 20 made-up notes in `radar-notes.fixture.ts`, each with the expected group and worry: at least 4 happening now, 4 past, 3 joking, 3 asking for a call and 6 ordinary, across Kannada, Hindi, Telugu, Tamil and English. Mark them as made up.
- [ ] **Step 5:** Write `scripts/radar-check.mjs`, which sends the 20 notes through `readNote` with a real key. It fails if any worry is missed and reports false worries without failing. **Ask before running it: it makes up to 40 live calls.**
- [ ] **Step 6:** Commit: `feat: Radar decides who to call with tested rules`

### Task 6: Long notes and speech requests

**Files:**
- Modify: `src/lib/sarvam.ts`
- Create: `src/lib/sarvam.test.ts`

**Interfaces:**
- `transcribeAudio(...)` keeps its signature, so no route changes.
- `synthesizeSpeech(...)` returns `Promise<{ audio: string; model: string; speaker: string }>`. Task 8 updates its two callers and the saved-speech key. Until then, keep the old function name returning a string and add `synthesizeSpeechDetailed`.

**Behaviour:**
- On a 400 whose message contains `exceeds the maximum limit of 30 seconds`, use the batch service: create the job, get an upload link, `PUT` with `x-ms-blob-type: BlockBlob`, start, check every 5 seconds for up to 5 minutes, then download the result. Check Sarvam's current docs for each response first.
- Send the language field that Task 1 proves right, to both v4 and v3.
- A timeout or network error on the first model tries the backup, just as a bad status does.
- A 200 with no translated text is an error, not the original text.
- Stop `sarvam-105b` returning an empty answer (gap 35). Check Sarvam's current docs for the reasoning setting and token limit first. Test: `empty first answer uses the backup model`.

- [ ] **Step 1:** Write failing tests with `fetch` replaced: `short note uses one request`, `31 second error switches to batch and returns the full words`, `batch job fails: throws`, `v4 timeout falls back to v3 and reports bulbul:v3`, `empty translation throws`
- [ ] **Step 2:** Implement until they pass. Commit: `feat: handle voice notes longer than 30 seconds`

### Task 7: Local time and countries

**Files:**
- Create: `src/lib/when.ts`, `src/lib/when.test.ts`, `src/lib/countries.ts`, `src/lib/countries.test.ts`

**Interfaces:**
- `eveningFor(timeZone: string, daysAhead: number, now: Date): Date`, 18:30 on that person's date
- `isSameLocalDay(a: Date, b: Date, timeZone: string): boolean`
- `formatBoth(at: Date, theirs: string, mine: string, theirName: string): string`, one time if the clocks match, otherwise both
- `COUNTRIES: { code: string; name: string; dial: string; emergency: string | null }[]`; `normalisePhone(raw: string, countryCode: string): string | null`

**Behaviour:** use `Intl` only. Include an emergency number only when an official source confirms it, with the source in a comment. Otherwise use null, and the app leaves the number out.

- [ ] **Step 1:** Write failing tests: `18:30 in Asia/Kolkata from a UTC server`, `18:30 in America/New_York the day clocks change`, `a caller in Sydney and an elder in Mysuru see different dates`, `an unknown time zone throws`, `a number starting with + keeps its own country code`, `a local number without a country gives null`
- [ ] **Step 2:** Implement until they pass. Commit: `feat: use each person's own time zone and country`

### Task 8: Put the new Radar on screen

Starts after 4, 5, 6 and 7 merge. The only task touching `src/lib/db.ts`. It also owns `src/components/KaapiCallApp.tsx`, only to load and pass Radar's data.

**Files:**
- Create: `src/components/RadarCard.tsx`, `src/lib/calls.test.ts`
- Modify: `src/lib/db.ts`, `src/lib/process-note.ts`, `src/lib/storage.ts`, `src/lib/types.ts`, `src/app/api/calls/route.ts`, `src/app/api/calls/recap/route.ts`, `src/app/api/tts/route.ts`, `src/app/api/episode/route.ts`, `src/components/TodayTab.tsx`

**Interfaces:**
- `voice_notes` gains `reading_json`. `call_logs` gains `outcome` and `caller_id`. `/api/state` returns `radar: RadarCard[]`, worked out on each request.

**Behaviour:**
- Radar cards come first on the page. The first Call button is visible without scrolling on a 375 × 812 phone (gap 17).
- A card shows the quote, a listen button, the translation labelled with its language, and where the reason came from.
- The AI's own reason is no longer shown. Opening lines only use what the note says: no guessed naps, tea or routines (gap 36). If the note gives nothing to ask about, show no opening lines.
- "Call now" shows only when `callNow` is true, with the emergency number if we have one. Both worry cards say "This app can miss things."
- After Call: **We spoke**, **No answer**, **Skip**. One tap logs one call. A recap adds to that call and never logs another (gap 27).
- An empty recap saves no text and no follow-up (gap 7). A failed recap keeps the recording and offers **Try again** (gap 25).
- Follow-ups use `eveningFor` with the elder's time zone (gap 22).
- The saved-speech key includes model and voice. A clip from the backup voice is not saved (gap 19).
- A sample person's Call button opens a short "this is a sample" message, never the dialler (gap 30).
- A recap keeps both the typed words and the recording. If speech gives no words, the recording stays and nothing is invented.
- When a translation fails, show no translation. Never put the original in its place.
- A long note's speech is read in full or says it stopped early. It is never cut silently.
- An emergency number is labelled "<Country>'s emergency number", never "ambulance". No number for the country means none is shown.
- The member routes save `country` and `timezone`. The server checks the phone with `normalisePhone` and the zone with `Intl`, and refuses bad values with a plain message.
- Deleting a note also deletes its AI voice clip (gap 11).

- [ ] **Step 1:** Write failing tests in `calls.test.ts`: `spoke plus recap is one call`, `undo removes that call and restores the last one`, `empty recap creates no follow-up`, `no key: a recap keeps typed words only`, `a follow-up from a UTC server lands at 18:30 for the elder`
- [ ] **Step 2:** Implement. Check the layout in the browser at 375 × 812.
- [ ] **Step 3:** Commit: `feat: show Radar's reasons in the person's own words`

### Task 9: One recorder, and messages people can see

Part A runs beside Task 8 and shares no file with it. Part B starts after both merge, because it needs `KaapiCallApp.tsx`.

**Files:**
- Create: `src/lib/use-recorder.ts`
- Part A modifies: `src/components/GroupChatTab.tsx`, `src/components/VoiceDropSheet.tsx`, `src/components/FamilySheet.tsx`, `src/app/api/translate/route.ts`
- Part B modifies: `src/components/KaapiCallApp.tsx`, `src/app/api/voice-note/route.ts`, `src/lib/process-note.ts`, `src/lib/db.ts`

**Interfaces:**
- `useRecorder(options: { maxSeconds: number }): { state: "idle" | "recording" | "stopped"; seconds: number; blob: Blob | null; error: "blocked" | "unsupported" | null; start(): Promise<void>; stop(): void; clear(): void }`. The recording stays until `clear()`. Leaving the screen stops the microphone.

**Part A behaviour:**
- Notes may be 2 minutes long. Send works only once the finished recording is in hand.
- `translate` returns an error when it can't translate, and a translation is saved so other phones and reloads don't pay again (gap 34).
- The member form asks for country and time zone, with no default. It shows the full number and country before saving, such as "+1 984 501 2345, United States". A refused number says "Start with + and the country code."

**Part B behaviour:**
- Messages stay on screen on a phone (gap 26). The app opens on Radar. Notes replaces Group for real families.
- An unsent recording survives a reload, stays with its owner, and can be removed by them.
- Sending the same recording twice saves one note.

- [ ] **Step 1:** Implement, then check in the browser at 375 × 812: a message is visible after tapping a button at the bottom of Radar, and switching tabs while recording turns the microphone off.
- [ ] **Step 2:** Commit: `fix: never lose a recording or hide a message`

### Task 10: The 9 PM gate

**Files:**
- Create: `scripts/privacy-check.mjs`

- [ ] **Step 1:** Write a script that takes a site address and two private links, then checks from outside: state, copied audio link, note delete, live updates, and refusals from `episode`, `memory`, `memory-story` and `ask`. It prints pass or fail for each and never prints a link.
- [ ] **Step 2:** Run it against the live site. Then two people repeat it by hand on two phones.
- [ ] **Step 3:** Pass: remove the shared password for private links and the sample. Fail: tell Aneesh at once and use separate copies.

---

# Stage 3: 27 December

Write the full steps for each task at the start of its stage, from the merged code.

### Task 11: Elder page

**Files:** create `src/app/elder/page.tsx`, `src/components/ElderPage.tsx`, `src/lib/elder-text.ts`

- One big button, in the elder's language, at least 120 px wide. Text at least 20 px. No tabs, no menu, no radio button.
- Written and spoken: who can hear the note, "Sent", a blocked microphone, and D10's safety message. A native speaker checks each sentence before the 28th.
- The recording stays on the phone until the server confirms it is saved, with **Send again**.
- **Pass when:** it works on one iPhone and one Android opened from WhatsApp, and someone over 55 sends a note within a minute without help.

### Task 12: A private sample for each judge

**Files:** modify `src/lib/seed.ts`, `src/lib/db.ts`; create `src/lib/sample.test.ts`, `src/app/try/route.ts`

- "Try the sample family" makes a private copy with its own IDs. It is deleted after 24 hours.
- 10 new notes per copy, and a daily limit for the whole site. Over the limit, it says so plainly.
- Every sample person, note and photo says **Sample**. The photos say they are AI-made. Wording that quotes a fixed number of days is replaced.
- The sample radio show is made once, stored, and shared by all copies. No uploads or new shows.
- **Pass when:** two judges can't see each other's notes, and a new visitor gets from the first screen to a new Radar card in under 2 minutes.

---

# Stage 4: 27 December, night, and 28 December

One at a time. Each starts only when every must-have passes. Each flips its switch in `src/lib/features.ts` last, after `privacy.test.ts` and `scripts/privacy-check.mjs` cover it.

### Task 13: Sunday radio with real recordings

**Files:** `src/app/api/episode/route.ts`, `src/components/RadioTab.tsx`

- Up to 3 real clips from the last 7 days, each followed by a labelled translation. The host links them.
- No notes this week: no show, and it asks for a first note.
- The listener's link opens the show in their language (gap 28).

### Task 14: Memories

**Files:** `src/app/api/memory/route.ts`, `src/app/api/memory-story/route.ts`, `src/components/MemoriesTab.tsx`

- A blocked microphone saves nothing and says so (gap 20). A failed story keeps its recording. No "Vision OCR" badge unless text was read.

### Task 15: Ask

**Files:** `src/app/api/ask/route.ts`, `src/components/AskFamilyBar.tsx`

- Answers only from this family's data, shows its sources, and says when it doesn't know. Its suggestions use this family's names.

---

# Stage 5: 28 December, 8 PM

### Task 16: Stop

- [ ] No new features. Any switch in `src/lib/features.ts` that hasn't passed stays off.
- [ ] 2 to 3 real families have used the app. Write the real numbers in `docs/STATUS.md`, even if they are low.

# Stage 6: 29 December

### Task 17: Submit by 8 PM

- [ ] Whole-branch review, then `finishing-a-development-branch`
- [ ] README: what it does, setup, Sarvam products used, known limits
- [ ] Run the privacy check and the judge path on the live site
- [ ] Record the video. Real recordings appear only with that person's permission.
- [ ] Submit: live link, repo, video, team name, all three names, track
