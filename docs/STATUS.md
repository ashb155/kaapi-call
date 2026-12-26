# Status

**Last updated:** 26 December 2026, morning IST
**Checked against:** the local `build` branch at `e68518d`, with Tasks 4 to 8 and 9A merged. GitHub's `build` has stage 1 only.

Keep this file short. Replace old facts instead of adding a diary.

## Working now

Install, 268 tests, type check, build and app start all pass on Node 24.15. Live speech works: Bulbul v4 Flash answered in Kannada, Telugu and Tamil with the app's own voices and no fallback (25 December, 4 calls). One real Kannada note also went through the whole app that night: saved in 0.1 s and read in 13.5 s, with the right words and good English and Hindi translations. It was a clean computer voice, not a person speaking. The new Radar reading, longer notes, photos, radio and recaps haven't been tested live, and nothing has been tested on a real phone. Failures were tested with Sarvam's replies faked locally.

- Group (opens first) and Radar for real families. The sample family also has Radio and Memories, to look at only.
- Voice notes up to 2 minutes. Each is saved first. If we can't read it, it says so and offers **Try again**.
- **The new Radar** (local only): one card per person, with their own words, every worry since the last call, Listen, Call now and an emergency number where we have one. **We spoke**, **No answer** and Undo. A recap can be said or typed, and a failed one keeps its recording. A reviewer tried 5,168 mixes of notes and couldn't hide a worry.
- One shared password in front of every page, recording and server route
- Private links (local only): each person has their own link, and the server refuses another family's notes, audio, speech and live updates. A reviewer attacked it and found no way across. Not tested on a real phone or the live site.
- Reminders, at a local time for each person, and how often to call
- Radio, Memories and Ask are refused by the server for real families until stage 4
- 11 languages in the menus
- Dockerfile and `render.yaml` with a 1 GB disk

## Known gaps

Closed on the local branch and removed from this list: 1, 2, 4 to 10, 13, 15 to 19, 21, 22, 24, 27, 30 to 33 and 36. Git history has the details. Private links (1 and 2) still have to pass the 9 PM gate on two real phones, and Radar's reading still needs its live check.

| # | Gap | Result | Where | PRD |
|---|---|---|---|---|
| 3 | Audio over 30 seconds isn't sent to the batch service | **Fixed** locally from Sarvam's docs. Needs one live 40 to 60 second note. | `src/lib/sarvam.ts` | R5 |
| 11 | Deleting a note removes its Radar card and saved speech, but not a clip of a translation made on screen. Task 9. | Mostly fixed | `src/lib/db.ts` | R11 |
| 12 | No one-button page for elders | Confirmed | `src/app/page.tsx` is the only page | R9 |
| 14 | `npm audit` reports 2 issues. No fix exists within Next.js 15. They need hostile CSS, which this app never processes, so leave them. | Confirmed | `package.json` | – |

### Found in this check

| # | Gap | Where |
|---|---|---|
| 20 | A blocked microphone on Memories saves an invented elder story when there is no key, and says it was saved | `src/components/MemoriesTab.tsx:235` |
| 23 | Sample items aren't labelled. With a key set, they sit under "Sarvam Live". The three "family photos" are AI-generated. | `src/components/KaapiCallApp.tsx:430`, `public/memories/` |
| 25 | Memory stories are lost when sending fails. Notes, radio replies and recaps wait to be sent again, but only until the page is reloaded. Task 9. | `src/components/MemoriesTab.tsx` |
| 26 | Most success and error messages appear off-screen on a phone. Tested. | `src/components/KaapiCallApp.tsx:591` |
| 28 | Still open. The "Ajji View" link opens an English show unless someone has made a Kannada one. Tested. | `src/components/KaapiCallApp.tsx:161`, `src/lib/seed.ts:240` |
| 29 | Sunday radio never plays the family's real recordings | `src/app/api/episode/route.ts:207` |
| 34 | On-screen translations outside the family's languages aren't saved, so each phone and each reload pays again. Task 9. | `src/app/api/translate/route.ts` |
| 35 | The main AI model, `sarvam-105b`, used its whole 1,800-token limit and returned nothing, seen in 1 live note of 1. Its thinking is now turned off, and a warning is logged when the backup model answers. Sarvam's docs disagree on this setting, so check one live note. | `src/lib/sarvam.ts` |
| 37 | Limits of the temporary shared password. The sign-in cookie is a plain SHA-256 of the password, so a stolen cookie could be used to guess a weak one: use a long, random password. Someone sending 600 wrong passwords a minute can also block new sign-ins, though people already signed in are not affected. Accepted because the password goes away when private links pass the gate. If we fall back to separate copies, fix both first. | `src/lib/site-password.ts` |
| 38 | A slow or lost reply to **We spoke**, then a second tap, logs the call twice. Each can be undone. Task 9. | `src/app/api/calls/route.ts` |
| 39 | At 150% text or on a very small phone, a very long card can need a scroll to reach Call. The name, badge and reason stay on the first screen. Accepted. | `src/components/RadarCard.tsx` |
| 40 | A call with a recap can't be undone, because that would delete the recording. Accepted. | `src/lib/db.ts` |

## Not confirmed

- Whether the live site is running, and its address
- Which `X-Forwarded-For` entry Render uses for the visitor. Look at the real value on the live site before sharing the link: the README's two-phone check can pass by luck.
- Whether an iPhone plays recordings, and whether an app added to the Home Screen stays unlocked
- Whether the Kannada, Telugu and Tamil voices sound right to a native speaker
- What each call really costs. We have 1,000 credits in total, so compare the balance before and after 5 notes.
- Whether all three teammates are registered on Luma
- Judging criteria. None were on the hackathon page or FAQ. Check Discord.

## Next

**Stage 1** of [the build plan](plans/2026-12-25-build-plan.md) is on GitHub's `build` branch and waits for Render. **Stage 2** is being built locally: Tasks 4 to 8 and 9A are merged. 9B (clear messages, unsent notes that survive a reload) and the privacy script for the 9 PM gate on the 26th are in progress. Nothing from stage 2 is pushed.

Live checks to ask Aneesh for: 20 made-up notes through Radar's reading (20 to 60 calls), one 40 to 60 second note, and one note that shows which model answered.

Waiting on Aneesh: a Render account, whether to show 112 for India, and native readers for the made-up Kannada, Hindi, Telugu and Tamil notes.

Before private links go live: use made-up notes only on the stage 1 site, because everything saved there becomes the sample family. Check whether Render's logs keep web addresses, because a private link is part of one.
