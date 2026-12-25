# Kaapi & Call

An app that tells you who in your family needs a call today, why, and what to say. Built for the Sarvam Year-End Hackathon, track 06: Call Family More.

**Deadline:** 12 AM IST on 30 December 2026. We submit by 8 PM on 29 December.
**People:** Aneesh is the only developer. The teammates test. `ashb155` owns the repo.

## Start of every session

1. Read `docs/STATUS.md`, then the current stage in `docs/plans/2026-12-25-build-plan.md`.
2. Run `git fetch` and `git log HEAD..origin/main --oneline`.
3. If the code and the docs disagree, the code is right. Fix the doc.

`docs/DECISIONS.md` settles arguments. `docs/ARCHITECTURE.md` explains the flows. Read `docs/PRD.md` only for product detail.

## End of every session

Update `docs/STATUS.md`: what changed, what was tested, what's next. Add new decisions to `docs/DECISIONS.md`.

## Commands

| Command | Use |
|---|---|
| `npm ci` | Install packages. Needs Node 22.13 or newer; 24 is best. |
| `npm run dev` | Run locally at http://localhost:3000 |
| `npm test` | Run the tests. They never call Sarvam. |
| `npm run typecheck` | Check types |
| `npm run build` | Production build. Don't run it while `dev` is running: they share `.next`. |

## Where things are

| Path | What it does |
|---|---|
| `src/app/api/**/route.ts` | Server routes |
| `src/lib/sarvam.ts` | All calls to Sarvam |
| `src/lib/db.ts` | SQLite tables and queries |
| `src/lib/process-note.ts` | Saves a note, then reads it |
| `src/middleware.ts` | Shared site password |
| `src/lib/storage.ts` | Audio and photo files in `data/media/` |
| `src/lib/languages.ts` | The 11 languages and their voices |
| `src/lib/seed.ts` | Sample family |
| `src/lib/events.ts` | Live updates between open phones |
| `src/components/KaapiCallApp.tsx` | Main app and tabs |
| `src/components/TodayTab.tsx` | Call Radar |

## Traps

- The server may run in UTC. Never use the server's clock for "today" or "this evening". Use the person's time zone.
- Don't assume India: no default `+91` and no default emergency number.
- Speech falls back from Bulbul v4 to v3 without saying so.
- The phone microphone needs https, except on localhost.
- Run one server only. Live updates don't cross processes.

## Rules

- **Never show invented text as real.** If a Sarvam call fails, say so and offer a retry. Label sample data as sample.
- **Save a note before processing it.** Never lose a recording.
- **Keep the Sarvam key on the server.** Never print it, log it or commit it. It belongs in `.env.local`.
- **Check Sarvam's current docs** before changing an API call. Use Context7 with `/websites/sarvam_ai`.
- **Ask before spending credits** on anything beyond a few short test calls. Each account has 1,000.
- **Never delete or reset `data/`** without asking. It may hold real family recordings.
- **Parallel agents** each get their own worktree, port and data folder. Two agents never edit the same file, and only one works on `src/lib/db.ts`.
- **Work on a branch.** Commit locally. Don't push, merge to `main` or open a pull request without being asked.
- **Commits:** never add a "Co-Authored-By: Claude" line or any other Claude credit.
- **Docs are Markdown**, in plain language, inside `docs/`.
