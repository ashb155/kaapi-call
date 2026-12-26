# Kaapi & Call

**A multilingual family voice circle, daily call tracker, weekly Sunday radio show, and evergreen photo memory wall — built across 10 Indian languages & English/Hinglish.**

Built for the **Sarvam AI Year-End Hackathon 2026** (*Resolution 06 · Call Family More*).

**Live demo:** [https://kaapi-call.onrender.com](https://kaapi-call.onrender.com) — click **Open demo** (no password or sign-up needed). You get a made-up family of your own, which ends within 24 hours. *(Hosted on Render Free: first visit after inactivity may take ~30–60s to wake up, and test entries reset to the seeded family on restart.)*

---

## Why Kaapi & Call?

Most people don't stop calling family because they don't care — they stop because of **language gaps**, **awkward *"had food?"* small talk**, **missed timing**, and **chaotic voice notes buried in group chats**.

**Kaapi & Call** turns that chaos into a calm, realistic rhythm:

| Tab | Cadence | What it does |
|---|---|---|
| **Group** *(default)* | Real-time | Warm family voice-note chat room where every clip/message shows its **original script + audio** alongside auto-translated subtitles in **EN / HI / KN** and mood/urgency tags. Includes a **`As:`** sender picker to switch personas or attach WhatsApp `.ogg` clips. |
| **Radar** | Daily / Regular | **Call Rhythm** weekly progress bar (`X of Y reached`), persistent **Daily Reminders** (Once / Daily / Weekly rollover, `+3h` snooze, `.ics` calendar download), **Live Call Radar** nudges with non-awkward starters (and Bulbul voice playback), a **10s Post-Call Voice Recap** that auto-creates follow-up reminders, and **"Ask Your Family"** voice/text search. |
| **Radio** | **Weekly** (Sunday) | Compiles the week's scattered notes, Call Radar picks, and Memory Wall highlights into a cozy host-narrated Sunday episode in **English/Hinglish, Hindi, or Kannada**. Features a live **Web Audio `AnalyserNode` waveform**, interactive scrubber, **cached Bulbul WAV playback**, past Sunday archive, **Share Link** (WhatsApp), and one-tap **Reply by Voice**. |
| **Memories** | Evergreen | Polaroid-style archive for old family photos, wedding invites, and handwritten recipe cards. **Sarvam Vision OCR** extracts printed/handwritten text when present, generates a warm interview question for elders, and pins their translated voice story permanently onto the card. |

> **Zero app install for grandparents:** Tap **Share Link** (or **Try Ajji View · ಕನ್ನಡ** on desktop) to open `/?tab=radio&lang=kn-IN&senior=1` — launches straight into **Sunday Radio** in Kannada with larger elder-friendly **Senior Mode**.

---

## Sarvam AI Stack (6 APIs)

| Capability | Sarvam Model / Endpoint | Role in Kaapi & Call |
|---|---|---|
| **Speech-to-Text** | `saaras:v4` (`POST /speech-to-text`, `mode=codemix`) | Transcribes Hindi, Kannada, English & code-mixed WhatsApp `.ogg`/`.mp3`/`.wav`/`.webm` voice notes and recaps |
| **Worry & Call Triage** | `sarvam-prism` (`POST /v2/systemone`) | Returns calibrated `noul` probabilities (`worry`, `over`, `call`) for every voice note to prioritize **Call Radar** safely without generative guesswork |
| **Reasoning & Scripts** | `sarvam-105b-conversations` with `sarvam-105b` (`reasoning_effort: "none"`) fallback (`POST /v2/chat/completions`) | Mood/urgency extraction, non-awkward starters, post-call follow-up plans, weekly Sunday Radio scripts, photo interview prompts, and **"Ask Your Family"** grounded answers |
| **Translation** | `mayura:v1` with `sarvam-translate:v1` fallback (`POST /translate`) | Bridges every voice note, starter, prompt, and memory story across `en-IN`, `hi-IN`, and `kn-IN` |
| **Text-to-Speech** | `bulbul:v4-flash` with `bulbul:v3` fallback (`POST /text-to-speech`) | Warm Indian narration for Sunday Radio episodes, starters, group translations, and memory stories |
| **Document AI / OCR** | Sarvam Vision (`POST /doc-ai/v1/job/parse`) | Extracts dates, names, and handwritten Indic/English notes from uploaded letters, invites & photo backs |

---

## Architecture

```mermaid
flowchart LR
  UI["Mobile-First Next.js PWA<br/>(Group · Radar · Radio · Memories)"]
  SSE["Live SSE Stream<br/>GET /api/events"]
  API["Next.js App Router APIs<br/>(/api/voice-note · /api/calls · /api/reminders<br/>/api/episode · /api/ask · /api/memory · /api/tts)"]
  DB["SQLite (node:sqlite)<br/>data/kaapi-and-call.db"]
  MEDIA["Local Media & WAV Cache<br/>data/media/ (HTTP 206 Ranges)"]
  SARVAM["Sarvam AI APIs<br/>(Saaras v4 · Prism · 105B · Mayura · Bulbul · Vision)"]

  UI -->|"Record / Upload / Ask / Log"| API
  API --> SARVAM
  API --> DB
  API --> MEDIA
  API -->|"emitLiveUpdate()"| SSE
  SSE -->|"Instant multi-tab sync"| UI
  MEDIA -->|"Zero-credit cached playback"| UI
```

### Key Engineering Details
- **Zero native dependency database:** Uses Node 24's built-in `node:sqlite` (`DatabaseSync`) with normalized tables (`families`, `members`, `voice_notes`, `call_nudges`, `call_logs`, `call_reminders`, `episodes`, `memories`, `tts_cache`).
- **0-credit TTS replay cache:** Every synthesized Bulbul `.wav` clip is SHA-256 hashed and stored under `data/media/tts/`, so replaying episodes or starters costs **0 Sarvam credits**.
- **Smooth audio scrubbing:** `/api/media/[category]/[filename]` supports HTTP `206 Partial Content` byte ranges with strict path-traversal guards.
- **Full Family Circle CRUD:** Add, edit, remove members, rename your family circle, and delete voice notes or memories (cleans up disk media automatically).
- **Real-time sync:** Server-Sent Events (`/api/events`) keep multiple tabs/devices synced without refreshes.
- **Graceful Demo Mode:** Runs cleanly out of the box without `SARVAM_API_KEY` (clearly labeled **Demo Mode**); flips automatically to **Sarvam Live** the moment a key is set in `.env.local`.

---

## Local Quickstart

**Prerequisites:** Node.js `>= 22.13` (recommended `v24+` for `node:sqlite`), npm.

```bash
git clone https://github.com/ashb155/kaapi-call.git
cd kaapi-call
npm install
cp .env.example .env.local
```

Paste your Sarvam API key from [dashboard.sarvam.ai](https://dashboard.sarvam.ai) into `.env.local`:

```env
SARVAM_API_KEY=sk_your_key_here
```

Run the app:

```bash
npm run dev
```

Open:
- **App:** `http://localhost:3000` (lands on **Group**)
- **Call Radar deep link:** `http://localhost:3000/?tab=radar`
- **Ajji View (Elder Kannada Sunday Radio):** `http://localhost:3000/?tab=radio&lang=kn-IN&senior=1`

### Scripts
- `npm run dev` — Start development server
- `npm run build` — Production build
- `npm run start` — Serve production build
- `npm run typecheck` — Run `tsc --noEmit`

---

## Deployment Note

SQLite (`data/kaapi-and-call.db`) and uploaded media (`data/media/`) need a **persistent disk mounted at `/app/data`**. Without it, every recording is lost on the next deploy. Serverless hosts like Vercel won't work.

### Put it on Render

1. In the Render dashboard, choose **New > Blueprint** and pick this repo. `render.yaml` sets up one server in Singapore with a 1 GB disk at `/app/data`.
2. Render asks for two values: `SARVAM_API_KEY` and `SITE_PASSWORD`. Paste them there and nowhere else.
3. Leave Render's edge caching off, so it never keeps a copy of a family's recordings.
4. When the deploy finishes, open the `https://` address and enter the password.
5. On Render the app takes a visitor's address from `CF-Connecting-IP`, which Render's Cloudflare writes. To check that before you share the link: on one phone, using mobile data, enter a wrong password 11 times until it says "Too many tries". Within a minute, enter a wrong password on a second phone that is on Wi-Fi. It has to say "That password isn't right". On another host the app uses the last entry of `X-Forwarded-For`: see `clientAddress` in `src/lib/site-password.ts`.

Render asks for these values only when the Blueprint is first created. If the service already exists, add `SITE_PASSWORD` yourself under **Environment**.

### The sample family

- Give a judge the address ending in `/try`. One tap makes a sample family of their own. It is deleted, with its recordings, 24 hours after it was made, when the next one is made or the server starts.
- To cap what samples cost, each takes 10 new notes, recaps and retries, and all together take 40 a day. Set `SAMPLE_NOTES_A_DAY` to change the 40. Reading aloud and translating stop at 8,000 characters a day in one sample and 40,000 in all. A recording in a sample is 30 seconds long at most. Real families don't share these limits.
- One address can open 20 samples and start 5 families an hour, counted by the same address as in step 5 above.

### The shared password

- `SITE_PASSWORD` protects every page, recording and API route. Only `/api/status`, the password page and the app's own static files stay open.
- Make it long and random, such as five random words, and don't use it anywhere else.
- A private family link that works opens that family without the password. Starting a family and, unless the demo is on, `/start` and `/try` still need it. Resetting the link, or removing the person, ends it at once.
- Each phone that typed it stays unlocked for 7 days. Ten wrong tries in a minute block that address for a minute.
- To change it, edit it under **Environment** in Render and let the service redeploy. Every phone that used the old one then has to enter the new one. Private links keep working.
- If it's missing on the live site, every page answers 503 instead of opening.
- On your own computer you can leave it out.
- For a public demo, set `SHOW_DEMO_PASSWORD=true` alongside `SITE_PASSWORD`. The password page then has an **Open demo** button that opens a private sample family, with its limits. It never gives out the password or its cookie, and starting a real family still needs the password.

### Why phones need https

Phone browsers only allow the microphone on `https://` pages. Render gives you https for free. `http://localhost:3000` works on your own computer, but opening that computer's address from a phone won't let you record.

---

## API Routes Overview

| Method & Route | Purpose |
|---|---|
| `GET /api/status` | Live vs. Demo mode and active model config |
| `GET /api/state` | Full hydrated circle state, auto-overdue nudges & stats |
| `GET /api/events` | Real-time SSE update stream |
| `PATCH /api/family` | Rename family circle |
| `POST /api/members` · `PATCH/DELETE /api/members/[id]` | Family Circle CRUD |
| `POST /api/voice-note` · `DELETE /api/voice-note/[id]` | STT + analysis + EN/HI/KN translation + Call Radar update |
| `POST /api/calls` · `POST /api/calls/recap` | Log call + 10s post-call voice recap → auto follow-up reminder |
| `GET/POST /api/reminders` · `PATCH/DELETE /api/reminders/[id]` | Daily/weekly recurring reminders with rollover & snooze |
| `POST /api/episode` | Build weekly Sunday Radio script + cached Bulbul `.wav` segments |
| `POST /api/ask` | Grounded voice/text search across notes, recaps, reminders & memories |
| `POST /api/memory` · `DELETE /api/memory/[id]` | Photo/letter upload + Sarvam Vision OCR + interview prompt |
| `POST /api/memory-story` | Record & translate elder's voice story onto a memory card |
| `POST /api/tts` · `POST /api/translate` | Cached TTS synthesis & on-demand translation |
| `GET /api/media/[category]/[filename]` | Safe media streaming with HTTP `206` byte ranges |

---

## Suggested 90-Second Demo Flow
1. **Group:** Play a Kannada voice note and show its live Hindi/English translation, then post a quick voice note as **Diya** and watch **Call Radar** update across tabs via SSE.
2. **Radar:** Highlight the Call Rhythm bar, check off a daily reminder (`.ics` export), log a call + **10s Post-Call Recap**, and ask **"Ask Your Family"**: *"What is Ajji's dosa trick and what did Papa ask?"*
3. **Radio:** Hit **Play Sunday Edition** to show the dancing **Web Audio** waveform on real **Bulbul v4** audio, then click **Try Ajji View · ಕನ್ನಡ**.
4. **Memories:** Show a scanned handwritten note with **Vision OCR** + pinned translated voice story.
