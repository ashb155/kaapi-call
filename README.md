# Kaapi & Call

A voice circle for one family. Each person sends short voice notes in their own language. The app turns them into a daily list of who to call, why, and what to say.

Built for the Sarvam AI Year-End Hackathon 2026 (Resolution 06, Call Family More).

**Live site:** [https://kaapi-call.onrender.com](https://kaapi-call.onrender.com). Click **Open demo**. No password or sign-up is needed. You get a made-up family of your own, which lasts up to 24 hours and has room for 10 new notes. It runs on free hosting: the first visit can take a minute to wake up, and everything saved there is wiped at each restart.

![Kaapi & Call — Call Radar powered by Sarvam Prism with hand-painted portraits and Sunday Radio kaapi cover art](docs/screenshots/kaapi-and-call-radar.jpg)

## What is open

| Part | Real family | Open demo |
|---|---|---|
| **Group** (voice-note chat) | Open | Open (10 notes/demo) |
| **Radar** (who to call) | Open | Open |
| **Elder page** (`/elder`, one big button) | Open | Open (preview via **Try Elder Page**) |
| **Radio** (Sunday show) | Open: the family's own recordings | Sample show + host-narrated updates from your new notes |
| **Memories** (photo wall + OCR + stories) | Open (20 readings/day) | Open (5 readings/demo) |
| **Ask Your Family** | Open (20 questions/day) | Open (5 questions/demo) |

Each **Open demo** visitor gets an isolated 24-hour family with strict per-demo and daily caps so Sarvam credits stay protected with zero sign-up or password needed.

---

## Why it exists

Many people stop calling family, not because they stop caring, but because of language gaps, small talk that goes nowhere, bad timing, and voice notes lost in a group chat. Kaapi & Call shows who has not been called, what they said, and a starting line for the call.

## What the app does

- **Group.** A family chat of voice notes. Each note shows its text, translated into the family's languages, and plays as audio. Includes search/filters (keyword, person, mood), quiet **Mark heard** acknowledgments synced live, and a 1-tap **Remind** shortcut to Radar.
- **Radar.** One card per person, with their own words and every worry since the last call. Buttons: **Listen**, **Call now**, **We spoke**, **No answer** and **Undo**. After a call, add a recap by voice or by typing it. Reminders come at each person's local time, support inline **Edit**, **Completed / Reopen**, **Once / Daily / Weekly** rollover, 3-hour snooze, and a **Calendar** `.ics` export for the whole family's recurring call schedule + Sunday Radio ritual.
- **Elder page.** Each person has a private link to their family. The elder page has one big button. Tap it to start recording, and tap again to stop and send. What is said is kept on the phone while recording.
- **Radio.** A real family's show plays their own recordings from the last 7 days, up to 3, with a few fixed lines between them. Where a note is in another language, its translation follows, labelled and read by the app. No AI writes a script, and the show is not stored. The demo's show is a made-up sample to look at.
- **Memories.** An archive for old photos and letters, each with a story in the person's own voice. Includes search/person filtering, inline **Edit**, and a **Print Keepsake** postcard view. The recording is saved before it is read, and the question on a card is a fixed line. Writing on a photo is read only if you tick **It has writing on it**. Each real family gets 20 readings a day (Open demo gets 5).
- **Ask.** Type or say a question about your family. The answer is written by AI only from your family's people, Radar, notes, recaps, reminders and memories, and shows up to 3 of them with the saved words. If they don't say, it says it doesn't know. Questions and answers are not saved. Each real family gets 20 questions a day (Open demo gets 5).

Every note is saved before it is read. If a Sarvam call fails, the app says so and offers **Try again**. It never shows made-up text.

## Languages

The app works in 11 languages: English (with Hinglish), Hindi, Kannada, Tamil, Telugu, Malayalam, Bengali, Marathi, Gujarati, Punjabi and Odia. Translations go into the languages of the family.

## Sarvam AI APIs

| Job | Model and endpoint | Used for | Status |
|---|---|---|---|
| Speech-to-text | `saaras:v4` (`POST /speech-to-text`, `mode=codemix`) | Voice notes and recaps in mixed languages | Open |
| Call triage | `sarvam-prism` (`POST /v2/systemone`) | Worry and call scores that order Radar | Open |
| Chat | `sarvam-105b-conversations`, with `sarvam-105b` as backup (`POST /v2/chat/completions`) | Starting lines and follow-up plans for Radar. Also the Radio script, and answers in Ask. | Radar and Ask open. Radio script off. |
| Translation | `mayura:v1`, with `sarvam-translate:v1` as backup (`POST /translate`) | Translating notes and starting lines | Open |
| Text-to-speech | `bulbul:v4-flash`, with `bulbul:v3` as backup (`POST /text-to-speech`) | Reading starting lines and notes aloud. Radio audio. | Open. Radio reads only its fixed lines and translations. |
| Document AI | Sarvam Vision (`POST /doc-ai/v1/job/parse`) | Reading text from photos and letters | Open: in Memories, only when ticked |

## Architecture

```mermaid
flowchart LR
  UI["Next.js app<br/>(Group · Radar · Elder page · Radio · Memories)"]
  SSE["Live updates<br/>GET /api/events"]
  API["Next.js route handlers<br/>(/api/voice-note · /api/calls · /api/reminders<br/>/api/tts · /api/translate · /api/state)"]
  DB["SQLite (node:sqlite)<br/>data/kaapi-and-call.db"]
  MEDIA["Local media<br/>data/media/"]
  SARVAM["Sarvam AI APIs"]

  UI -->|"Record / Upload / Log"| API
  API --> SARVAM
  API --> DB
  API --> MEDIA
  API -->|"emitLiveUpdate()"| SSE
  SSE -->|"Open phones update"| UI
  MEDIA -->|"Audio playback"| UI
```

### Key details

- **SQLite with no database server.** The app uses Node's built-in `node:sqlite`. It needs no database server and no native database package. Tables: `families`, `links`, `members`, `voice_notes`, `call_nudges`, `call_logs`, `call_reminders`, `recaps`, `episodes`, `memories`, `tts_cache` and `sample_costs`.
- **Replay cache for speech.** Each Bulbul clip is saved under `data/media/tts/`, named by its SHA-256 hash. Playing the same clip again does not call Sarvam.
- **Audio playback.** Media files are served with HTTP `206` byte ranges, so audio can be scrubbed. Each file path is checked before it is read.
- **Live updates.** Server-Sent Events on `/api/events` keep open phones in step without a refresh.
- **Demo Mode.** Without `SARVAM_API_KEY`, the header says **Demo Mode**. With a key set in `.env.local`, it says **Sarvam AI Live**.

---

## Local Quickstart

**Prerequisites:** Node.js 22.13 or newer (24 is best), npm.

```bash
git clone https://github.com/ashb155/kaapi-call.git
cd kaapi-call
npm ci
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
- **App:** `http://localhost:3000` (opens on **Group**)
- **Radar:** `http://localhost:3000/?tab=radar`

### Scripts
- `npm run dev`: start the development server
- `npm run build`: production build
- `npm run start`: serve the production build
- `npm run typecheck`: run `tsc --noEmit`
- `npm test`: run the tests. They never call Sarvam.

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
- To cap what samples cost, each takes 10 new notes, recaps and retries, and all together take 40 a day. Set `SAMPLE_NOTES_A_DAY` to change the 40. Reading aloud and translating stop at 8,000 characters a day in one sample and 40,000 in all. A recording in a sample is 30 seconds long at most. Real families don't share these limits. Theirs are 20 memory readings and 20 Ask questions a day each.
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

## API Routes

| Method & route | Purpose | Status |
|---|---|---|
| `GET /api/status` | Demo or live mode, and the model names | Open |
| `GET /api/state` | Family, notes, reminders and stats. Radio and Memories only where they are open. | Open |
| `GET /api/events` | Live update stream (Server-Sent Events) | Open |
| `GET /api/elder` | What an elder's page shows | Open |
| `PATCH /api/family` | Rename the family | Open |
| `POST /api/members` · `PATCH/DELETE /api/members/[id]` | Add, edit and remove people | Open |
| `POST /api/voice-note` · `GET/DELETE /api/voice-note/[id]` · `POST /api/voice-note/[id]/retry` | Save, transcribe, translate and update Radar | Open |
| `POST /api/calls` · `DELETE /api/calls/[id]` | Log a call | Open |
| `POST /api/calls/recap` · `POST /api/calls/recap/[id]/retry` · `POST /api/calls/recap/[id]/dismiss` | Recap after a call | Open |
| `GET/POST /api/reminders` · `PATCH/DELETE /api/reminders/[id]` | Reminders, with repeat and snooze | Open |
| `POST /api/tts` · `POST /api/translate` | Read aloud and translate on request | Open |
| `GET /api/media/[category]/[filename]` | Audio and photo files, with byte ranges | Open |
| `POST /api/episode` | Build the Sunday Radio episode | Off |
| `POST /api/ask` | Answer a question from the family's own notes | Open |
| `POST /api/memory` · `DELETE /api/memory/[id]` | Photo or letter upload, with Vision reading | Open |
| `POST /api/memory-story` | Voice story for a memory card, and retry of its reading | Open |

---

## Suggested Demo Flow (about 90 seconds)

1. **Start:** open the live site and click **Open demo**. You get your own made-up family.
2. **Group:** play a voice note and read its translation. Post a voice note as someone else with the **Speak as** picker. This picker is in the demo only.
3. **Radar:** open a card and read the person's own words. Tap **Listen**, then **Call now**. Mark **We spoke**, then add a recap by voice or by typing it.
4. **Radio and Memories:** look only. Open the sample show and the sample cards. Ask is off.

---

## Known limits

- The live site is on free hosting without a disk, so everything saved there is wiped at each restart. A real family needs the disk that `render.yaml` sets up.
- Ask reads only the newest 40 notes, 15 recaps, 15 reminders and 20 memories. An AI writes the answer, so check it against the sources.
- The fixed lines of Ask have not been checked by a reader of every language.
- The question on a memory card has not been checked by a reader of every language.
- The Radio show is made on the phone from the last 7 days, so there is no archive of past shows. Its fixed lines have not been checked by a reader of every language.
- Real families have few spending limits: only memory readings and Ask questions. The demo has more.
- Live updates work within one server process only. Run one server.
- The app has not been tested widely on real phones.
- The password page is in English only.
