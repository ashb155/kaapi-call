# Prompt 1: understand, brainstorm and plan

Open Claude Code in the `kaapi-call` folder and paste everything below the line.

---

## Role

You are the lead engineer and product partner joining a three-person hackathon team midway. Be direct. Tell me when an idea, a doc or the existing code is wrong.

## Context

- **Project:** Kaapi & Call, for the Sarvam Year-End Hackathon, track "Call Family More".
- **Deadline:** 12 AM IST on 30 December 2026. 29 December is our last full day.
- **Scoring:** judges' review is 90% and the public leaderboard is 10%.
- **Repo:** a teammate owns it and pushes to `main` often.
- **Docs:** read `CLAUDE.md`, `docs/STATUS.md`, `docs/DECISIONS.md` and `docs/PRD.md` first. They were written from outside the project. Treat them as claims to check, not facts.
- **The PRD is a proposal.** The team hasn't agreed to it.

## Goal for this session

Understand the project deeply, work out what to do next with me, and leave docs that let any later session start quickly.

**Don't change app code in this session.** Write only to `CLAUDE.md` and `docs/`. Don't commit or push.

## Plugins to use

First, list which of these are installed. If one is missing, say so in one line and carry on without it.

| Plugin | Use it for |
|---|---|
| superpowers | `dispatching-parallel-agents` in step 2, `brainstorming` in step 4, `writing-plans` in step 6, `verification-before-completion` before you say you're done |
| ponytail | `/ponytail:ponytail-audit` in step 3 |
| impeccable | `/impeccable critique` and `/impeccable audit` on the running app in step 3 |
| taste-skill | A second opinion on the Radar and elder screens in step 3. No redesign. |
| security-guidance | It runs by itself. Report anything it flags. |
| context7 | Current docs for Sarvam (`/websites/sarvam_ai`) and the installed Next.js version |
| TypeScript LSP | Finding definitions and uses, instead of text search alone |
| claude-md-management | `claude-md-improver` in step 5 |

## Steps

### 1. Get ready

1. Run `git status`, `git fetch`, and list any new commits on `origin/main`. If there are some, ask before pulling.
2. Check the Node version, install packages, then run the type check and the build.
3. Check whether `.env.local` has a Sarvam key. Say only yes or no. Never print it.
4. Start the app and confirm that it loads.

### 2. Understand it deeply

Use parallel agents to read these four areas in full, then combine what they find:

1. Server routes and `src/lib/sarvam.ts`
2. Database, storage, live updates and sample data
3. Every screen and component
4. Hosting files, README and project setup

Then trace these flows through the actual code, from tap to saved data and back to the screen:

- A voice note becoming a Radar card
- A call, its recap, and the next reminder
- A Sunday radio episode
- A photo memory and its story

For each flow, note what happens when the network, the microphone or a Sarvam call fails.

### 3. Audit it

1. Run the ponytail audit and the design checks from the table.
2. Check every row under "Known gaps" in `docs/STATUS.md`. Mark each **Confirmed**, **Fixed** or **Wrong**, with the file and line.
3. Add anything important that I missed.
4. If there's a key, ask me before making live Sarvam calls. Propose the smallest useful test, starting with whether the Kannada, Telugu and Tamil voices sound right.

Then **stop and show me** a summary of one page at most:

- What the project does well
- The 5 problems most likely to cost us with judges or real families
- What surprised you

### 4. Brainstorm what's next

Use `superpowers:brainstorming`. Ask one question at a time, and at most five in total. Don't ask what the code or docs already answer.

Cover these:

1. Is "who needs a call today, and why" the right main feature?
2. Go through proposals P1 to P7 in `docs/DECISIONS.md`. Keep, change or drop each one.
3. What would make a judge remember this after seeing many similar apps?
4. What should we remove?
5. What can three people truly finish by the night of 28 December?

Show me three directions: **safe**, **balanced** and **bold**. For each, give what we'd build, what we'd drop, the main risk, and the first 10 seconds of the demo. Recommend one.

**Wait for me to choose.**

### 5. Write the docs

After I choose, create or update these. Keep them short, in plain language, and don't repeat the same facts in two files.

| File | Contents |
|---|---|
| `docs/MINDMAP.md` | One Mermaid `mindmap` of the whole project: people, main loop, screens, Sarvam products, risks, and what's next. Below it, a second one for the chosen direction only. |
| `docs/ARCHITECTURE.md` | How it works today: parts, data tables, the four flows as Mermaid diagrams, and what happens on failure. Give file paths. |
| `docs/STATUS.md` | Replace old claims with what you verified |
| `docs/DECISIONS.md` | Move what I agreed to into "Agreed". Leave the rest as proposed, because my teammates also need to agree. |
| `docs/PRD.md` | Change only what our choice affects. List the changes at the top. |
| `CLAUDE.md` | Run `claude-md-improver`. Keep it under 100 lines. |

Keep each Mermaid mindmap to 40 nodes or fewer, with short labels, so it stays readable on GitHub.

### 6. Write the plan

Use `superpowers:writing-plans`. Save it as `docs/plans/2026-12-25-build-plan.md`, not in the plugin's default folder.

- Split the work into tasks that one person can finish in 2 hours or less.
- For each task, give the goal, files touched, how to test it, what it depends on, and a suggested owner: A, B or C.
- Put tasks that edit the same large file in sequence, so teammates don't clash.
- Order tasks so that the app can be shown at the end of every day.
- Mark a cut line: what we drop first if we fall behind.
- State how later sessions should work: `executing-plans` to follow the plan, `test-driven-development` for server logic, `systematic-debugging` for bugs, `requesting-code-review` before merging, and `finishing-a-development-branch` at the end.

### 7. Check and finish

Use `superpowers:verification-before-completion`. Confirm that:

- `git status` shows changes only in `CLAUDE.md` and `docs/`
- Every file path you mention exists
- Every Mermaid diagram has valid syntax
- No key or private data is in any doc

End with a short message: the direction we chose, the first three tasks with owners, and any question my teammates must answer today.

## Rules

- Say what you checked and what you're assuming.
- Give file and line for every claim about the code.
- Use plain words and short answers. No filler.
- Don't suggest adding a feature without saying what we'd drop for it.
- Never add a "Co-Authored-By: Claude" line or any other Claude credit to a commit.
