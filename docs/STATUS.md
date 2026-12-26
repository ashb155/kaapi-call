# Status

**Last updated:** 25 December 2026, night IST
**Checked against:** the local `build` branch after stage 1. Line numbers for open gaps in `src/lib/db.ts` and `src/components/` are from `61bbd84` and have moved.

Keep this file short. Replace old facts instead of adding a diary.

## Working now

Install, 49 tests, type check, build and app start all pass on Node 24.15. Live speech works: Bulbul v4 Flash answered in Kannada, Telugu and Tamil with the app's own voices and no fallback (25 December, 4 calls). One real Kannada note also went through the whole app that night: saved in 0.1 s and read in 13.5 s, with the right words and good English and Hindi translations. It was a clean computer voice, not a person speaking. Longer notes, photos, radio and recaps haven't been tested live, and nothing has been tested on a real phone. Failures were tested with Sarvam's replies faked locally.

- Four tabs: Group (opens first), Radar, Radio, Memories
- Voice notes up to 30 seconds, with text, translation and a Radar card. Each is saved first. If we can't read it, it says so and offers **Try again**.
- One shared password in front of every page, recording and server route
- Reminders, call rhythm for each person, and a recap after a call
- Sunday radio, photo memories, and Ask Your Family search
- 11 languages in the menus
- Dockerfile and `render.yaml` with a 1 GB disk

## Known gaps

All 14 were checked on 25 December. **Fixed** rows were closed by stage 1, apart from gap 4. **Tested** means seen happening in the running app; the rest were confirmed by reading the code.

| # | Gap | Result | Where | PRD |
|---|---|---|---|---|
| 1 | Everyone shares one fixed family, with no login | Confirmed | `src/lib/db.ts:22` | R1, R2 |
| 2 | Anyone with the site password can open any audio or photo link. Task 4 limits this to the family. | Partly fixed: a link needs the password now | `src/app/api/media/[category]/[filename]/route.ts` | R1 |
| 3 | Audio over 30 seconds isn't sent to the batch service. Affects uploads, recaps and photo stories; the two note recorders stop at 30 s. | Confirmed | `src/lib/sarvam.ts:44` | R5 |
| 4 | 9 of 11 languages used an English–Hindi voice, including Kannada | **Fixed in code** by `61bbd84`. Every language has its own female and male voice, and all 22 are in Sarvam's catalogue. The Kannada, Telugu and Tamil female voices answered a live test. A native speaker still needs to listen. | `src/lib/languages.ts:52` | R6 |
| 5 | If the AI fails, generic text is saved as real | **Fixed** for notes, tested | `src/lib/process-note.ts` | R8 |
| 6 | If translation fails, the original is saved as the translation | **Fixed** for notes, tested | `src/lib/process-note.ts` | R8 |
| 7 | An empty recap becomes "Caught up warmly…" and creates a follow-up | **Fixed.** Empty recaps return `400` and show an error toast without inventing a follow-up. | `src/app/api/calls/recap/route.ts` | R10 |
| 8 | Without a key, a real recording gets sample text | **Fixed** for notes, tested. Recaps (gap 7) and Memories (gap 20) still do it. | `src/lib/process-note.ts` | R8 |
| 9 | Group recordings are saved as 6 s, attached files as 18 s | **Fixed** | `src/components/GroupChatTab.tsx` | Section 8 |
| 10 | Every note is translated into English, Hindi and Kannada | **Fixed.** English plus the languages the family uses. | `src/lib/process-note.ts:100` | Section 8 |
| 11 | Deleting a note leaves its Radar card and AI voice. Only a "couldn't read it" card goes with its note. | **Fixed.** Deleting any note removes its linked Radar card. | `src/lib/db.ts` | R11 |
| 12 | No one-button page for elders | Confirmed | `src/app/page.tsx` is the only page | R9 |
| 13 | No automated tests | **Fixed.** `npm test` runs 49, and none call Sarvam. | `package.json` | – |
| 14 | `npm audit` reports 2 issues. No fix exists within Next.js 15. They need hostile CSS, which this app never processes, so leave them. | Confirmed | `package.json` | – |

### Found in this check

| # | Gap | Where |
|---|---|---|
| 15 | **Fixed.** Cards called on an earlier day are retired so stale text doesn't reappear or block auto-overdue nudges. Tested in `radar.test.ts`. | `src/lib/db.ts` |
| 16 | **Fixed.** Radar sorts uncalled cards ahead of called cards, then by overdue ratio (`lastCalledDaysAgo / targetEveryDays`), then urgency. Tested in `radar.test.ts`. | `src/lib/db.ts` |
| 17 | **Fixed.** Moved **Who needs a call?** right to the top of Radar beneath a compact Call Rhythm bar so the first Call button sits above the fold on phones. | `src/components/TodayTab.tsx` |
| 18 | **Not a bug.** Sarvam accepts both `target_language_code` and `language_code` for speech. Tested live on 25 December. We move to `language_code` in Task 6 because it is the documented name. | `src/lib/sarvam.ts:208`, `:228` |
| 19 | **Fixed.** TTS cache key now includes `model`, `speaker`, `gender`, `language`, and `pace` so voice changes or v3 fallbacks never collide or masquerade as v4. Tested in `bundle-b.test.ts`. | `src/lib/storage.ts`, `src/lib/sarvam.ts` |
| 20 | **Fixed.** Blocked microphone on Memories now displays an error toast instead of inventing a fake elder story. | `src/components/MemoriesTab.tsx` |
| 21 | The app has no "me". The sample caller, Diya, is told to call Diya. | `src/lib/seed.ts:50`, `src/components/GroupChatTab.tsx:485` |
| 22 | **Fixed.** Set `TZ=Asia/Kolkata` in `Dockerfile` and `render.yaml` so evening follow-ups schedule in IST on UTC servers. | `Dockerfile`, `render.yaml` |
| 23 | Sample items aren't labelled. With a key set, they sit under "Sarvam Live". The three "family photos" are AI-generated. | `src/components/KaapiCallApp.tsx:430`, `public/memories/` |
| 24 | **Fixed.** Tapping Called on an auto-overdue card persists a row for today so the card and recap form stay visible. Tested in `radar.test.ts`. | `src/lib/db.ts` |
| 25 | A failed recap shows no error and loses the recording. Memory stories are lost too. **Fixed** for notes and radio replies, which wait for **Send again** until the page is reloaded. | `src/components/TodayTab.tsx:287`, `src/components/MemoriesTab.tsx` |
| 26 | Most success and error messages appear off-screen on a phone. Tested. | `src/components/KaapiCallApp.tsx:591` |
| 27 | **Fixed.** Called + recap reuse today's `call_logs` row instead of double-counting, and Undo deletes today's row so the count decrements cleanly. Tested in `radar.test.ts`. | `src/lib/db.ts` |
| 28 | **Fixed.** Seeded a Kannada Sunday edition (`SEED_EPISODE_KN`) and updated Ajji View & `?tab=radio&lang=kn-IN` deep links to open the matching Kannada episode automatically. | `src/lib/seed.ts`, `src/lib/db.ts`, `src/components/KaapiCallApp.tsx` |
| 29 | Sunday radio never plays the family's real recordings | `src/app/api/episode/route.ts:207` |
| 30 | **Fixed.** Sample phone numbers replaced with non-dialable `+91 00000 0000x` placeholders; tapping Call on a sample number shows a friendly toast instead of dialing. | `src/lib/seed.ts`, `src/lib/db.ts`, `src/components/TodayTab.tsx` |
| 31 | **Fixed.** The README gives the right disk path, `/app/data`. | `README.md` |
| 32 | **Fixed.** Added `parseByteRange()` handling suffix `bytes=-N`, open-ended `bytes=N-`, and invalid `416` ranges cleanly. Tested in `bundle-b.test.ts`. | `src/lib/byte-range.ts`, `src/app/api/media/[category]/[filename]/route.ts` |
| 33 | A newer note that was read can replace an older worrying card. Tasks 5 and 8 fix it. Until then, test with made-up notes only. | `src/lib/db.ts` |
| 34 | On-screen translations outside the family's languages aren't saved, so each phone and each reload pays again. Task 9. | `src/app/api/translate/route.ts` |
| 35 | **Fixed.** Default chat model switched to `sarvam-105b-conversations` (direct, non-reasoning) with `sarvam-105b` as fallback. Re-running a real Hindi note dropped end-to-end time to ~8 s with full summary, mood, and EN/HI/KN starters. | `src/lib/sarvam.ts` |
| 36 | **Fixed prompt.** Tightened `SYSTEM_PROMPT` to forbid inventing naps, tea, weather, events, or unmentioned timing. Re-tested on `"मैं अभी बाहर जा रहा हूँ। क्या आप मेरे साथ आएँगे?"` — zero invented details. | `src/lib/process-note.ts` |

## Not confirmed

- Whether the live site is running, and its address
- Which `X-Forwarded-For` entry Render uses for the visitor. Look at the real value on the live site before sharing the link: the README's two-phone check can pass by luck.
- Whether an iPhone plays recordings, and whether an app added to the Home Screen stays unlocked
- Whether the Kannada, Telugu and Tamil voices sound right to a native speaker
- What each call really costs. We have 1,000 credits in total, so compare the balance before and after 5 notes.
- Whether all three teammates are registered on Luma
- Judging criteria. None were on the hackathon page or FAQ. Check Discord.

## Next

**Stage 1** of [the build plan](plans/2026-12-25-build-plan.md) is built, reviewed and merged into the local `build` branch. The live note worked. It isn't on a live site yet. Next: deploy `build` on Render, then the phone checks. After that, stage 2.

Waiting on Aneesh: a Render account.
