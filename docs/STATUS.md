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
| 7 | An empty recap becomes "Caught up warmly…" and creates a follow-up | Confirmed, tested | `src/app/api/calls/recap/route.ts:34` | R10 |
| 8 | Without a key, a real recording gets sample text | **Fixed** for notes, tested. Recaps (gap 7) and Memories (gap 20) still do it. | `src/lib/process-note.ts` | R8 |
| 9 | Group recordings are saved as 6 s, attached files as 18 s | **Fixed** | `src/components/GroupChatTab.tsx` | Section 8 |
| 10 | Every note is translated into English, Hindi and Kannada | **Fixed.** English plus the languages the family uses. | `src/lib/process-note.ts:100` | Section 8 |
| 11 | Deleting a note leaves its Radar card and AI voice. Only a "couldn't read it" card goes with its note. | Still open | `src/lib/db.ts:1153` | R11 |
| 12 | No one-button page for elders | Confirmed | `src/app/page.tsx` is the only page | R9 |
| 13 | No automated tests | **Fixed.** `npm test` runs 49, and none call Sarvam. | `package.json` | – |
| 14 | `npm audit` reports 2 issues. No fix exists within Next.js 15. They need hostile CSS, which this app never processes, so leave them. | Confirmed | `package.json` | – |

### Found in this check

| # | Gap | Where |
|---|---|---|
| 15 | **A called card returns the next day with the same old text**, and it stops the "it's been N days" card from ever appearing. Tested at 1 and 30 days. | `src/lib/db.ts:461`, `:467` |
| 16 | **Radar order is the AI's label.** Days since the last call are used only for someone with no card at all. | `src/lib/db.ts:446`, `:470` |
| 17 | **The first Call button is 1,419 px down the Radar tab** on a 375 × 812 phone, below five other blocks. Tested. | `src/components/TodayTab.tsx:353`–`:626` |
| 18 | **Not a bug.** Sarvam accepts both `target_language_code` and `language_code` for speech. Tested live on 25 December. We move to `language_code` in Task 6 because it is the documented name. | `src/lib/sarvam.ts:208`, `:228` |
| 19 | Partly fixed. Clips saved before `61bbd84` are no longer reused. But the cache still ignores the model and voice, so the next voice change has the same problem, and a clip from the v3 backup is kept for good as if it were v4. | `src/lib/storage.ts:92`, `src/lib/sarvam.ts:222` |
| 20 | A blocked microphone on Memories saves an invented elder story when there is no key, and says it was saved | `src/components/MemoriesTab.tsx:235` |
| 21 | The app has no "me". The sample caller, Diya, is told to call Diya. | `src/lib/seed.ts:50`, `src/components/GroupChatTab.tsx:485` |
| 22 | On a server in UTC, follow-ups set for 6:30 PM land at midnight in India. No timezone is set. | `src/lib/db.ts:1183`, `Dockerfile` |
| 23 | Sample items aren't labelled. With a key set, they sit under "Sarvam Live". The three "family photos" are AI-generated. | `src/components/KaapiCallApp.tsx:430`, `public/memories/` |
| 24 | On an overdue card, tapping Called removes the card and the recap form with it. Tested. | `src/components/TodayTab.tsx:776` |
| 25 | A failed recap shows no error and loses the recording. Memory stories are lost too. **Fixed** for notes and radio replies, which wait for **Send again** until the page is reloaded. | `src/components/TodayTab.tsx:287`, `src/components/MemoriesTab.tsx` |
| 26 | Most success and error messages appear off-screen on a phone. Tested. | `src/components/KaapiCallApp.tsx:591` |
| 27 | "Called" plus a recap counts as two calls, and undo doesn't undo the count. Undo tested. | `src/lib/db.ts:754`, `:774`, `:1150` |
| 28 | Still open. The "Ajji View" link opens an English show unless someone has made a Kannada one. Tested. | `src/components/KaapiCallApp.tsx:161`, `src/lib/seed.ts:240` |
| 29 | Sunday radio never plays the family's real recordings | `src/app/api/episode/route.ts:207` |
| 30 | Sample phone numbers look real, so a judge tapping Call may ring a stranger | `src/lib/seed.ts:15` |
| 31 | **Fixed.** The README gives the right disk path, `/app/data`. | `README.md` |
| 32 | Asking for the last part of a recording returns the first part. Dates from the first commit. Task 4 edits this file. | `src/app/api/media/[category]/[filename]/route.ts:23` |
| 33 | A newer note that was read can replace an older worrying card. Tasks 5 and 8 fix it. Until then, test with made-up notes only. | `src/lib/db.ts` |
| 34 | On-screen translations outside the family's languages aren't saved, so each phone and each reload pays again. Task 9. | `src/app/api/translate/route.ts` |
| 35 | The main AI model, `sarvam-105b`, used its whole 1,800-token limit and returned nothing. The backup model wrote the card. This added about 4 seconds and nobody is told. Seen in 1 live note of 1. Task 6, and Task 5 uses the same model. | `src/lib/sarvam.ts:130` |
| 36 | Radar's reason and opening lines include things nobody said. The live note only said hello and "I'll call this evening", but the card mentioned an afternoon nap and evening tea. It also named the wrong caller, because the clip was filed under Ajji. Task 8. | `src/lib/process-note.ts:24` |
| 37 | Limits of the temporary shared password. The sign-in cookie is a plain SHA-256 of the password, so a stolen cookie could be used to guess a weak one: use a long, random password. Someone sending 600 wrong passwords a minute can also block new sign-ins, though people already signed in are not affected. Accepted because the password goes away when private links pass the gate. If we fall back to separate copies, fix both first. | `src/lib/site-password.ts` |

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
