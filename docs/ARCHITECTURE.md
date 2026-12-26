# Architecture

How the app works on the local `build` branch at `e68518d` (26 December 2026). Flows 3 and 4 are for the sample family only and haven't changed since `61bbd84`. Known problems are in [STATUS.md](STATUS.md), and numbers like "gap 5" point there.

## Parts

One Next.js 15 server does everything. It needs a permanent disk and must run as a single copy, because live updates stay inside one process.

| Part | Where |
|---|---|
| Screens | `src/components/KaapiCallApp.tsx` holds the state, with one file per tab beside it |
| Server routes | `src/app/api/` |
| Who is asking, and which family | `src/lib/session.ts`. Every private route goes through `privateRoute`. |
| Who to call | `src/lib/radar.ts` decides, with no AI and no database. `src/lib/read-note.ts` asks the AI about one note. |
| Sarvam calls | `src/lib/sarvam.ts` |
| Database | `src/lib/db.ts`, SQLite at `data/kaapi-and-call.db` |
| Audio and photos | `src/lib/storage.ts`, files in `data/media/` |
| Live updates | `src/lib/events.ts` and `src/app/api/events/route.ts`. A change makes every open phone reload `/api/state`. |
| Sample family | `src/lib/seed.ts`, added the first time the database opens |

## Data

Every table except `families` and `tts_cache` has a `family_id`, and every query uses the one from the visitor's private link. A family is either `real` or the `sample`.

A private link is `/f/<token>`. The database keeps only a hash of the token. Opening it sets a cookie that says who you are. The page also sends who it thinks it is, so an old open page can't act as someone else.

| Table | Holds |
|---|---|
| `families` | Name, code and kind |
| `links` | A hash of each working private link |
| `members` | People, phone, country, time zone, language, voice, how often to call |
| `voice_notes` | Words, translations, audio link, and what the AI read in it |
| `call_logs` | Calls: who made it, to whom, and whether they spoke |
| `recaps` | What was said about a call, with its recording |
| `call_nudges` | Cards from the old Radar. No longer used. |
| `call_reminders` | Follow-ups and reminders |
| `episodes` | Sunday radio shows |
| `memories` | Photos and their stories |
| `tts_cache` | Saved AI speech |

## Flow 1: a voice note becomes a Radar card

`GroupChatTab.tsx` or `VoiceDropSheet.tsx`, then `src/app/api/voice-note/route.ts` and `src/lib/process-note.ts`

```mermaid
sequenceDiagram
  participant U as Phone
  participant S as Server
  participant V as Sarvam
  U->>S: Audio
  S->>S: Save the audio and an unread note
  S-->>U: Saved
  S->>V: Speech to text
  V-->>S: Words
  S->>V: Any worry? Is it over? Do they want a call? Which sentence?
  V-->>S: Three scores and a sentence number
  S->>V: Translate to English and the family's languages
  S->>S: Save the reading
  S-->>U: Live update
```

Cards aren't stored. `decideRadar` works them out from the notes, calls and follow-ups each time, so Undo brings back exactly what was there. The quote is copied from the note by our code, so it can't be invented.

| Failure | What happens |
|---|---|
| Network | The recording waits under "Not sent yet", until the page is reloaded |
| Microphone | A clear message |
| Speech to text | The note says we couldn't read it, asks for a call, and offers Try again |
| The AI's reading | The note still asks for a call, with its recording |
| Translation | The original words are shown, and nothing pretends to be a translation |

## Flow 2: a call, its recap and the next reminder

`TodayTab.tsx`, `RadarCard.tsx` and `AfterCall.tsx`, then `src/app/api/calls/` and `src/lib/recap-box.ts`

```mermaid
flowchart LR
  A[Tap Call] --> B[Phone dialler]
  B --> C{How did it go?}
  C -->|We spoke| D[Call is logged and the card clears]
  C -->|No answer| E[The try is logged and the card stays]
  D --> F[Say or type a recap]
  F --> G[Saved, then read]
  G --> H[A follow-up in their evening, if one was said]
```

| Failure | What happens |
|---|---|
| Network | The recap waits on Radar and is sent once, until the page is reloaded |
| Sarvam | The recording is kept, with Try again |
| Nothing said | It says no words were heard. Nothing is made up. |
| The call was undone meanwhile | The recap joins the latest call with that person |

## Flow 3: a Sunday radio show

`RadioTab.tsx`, then `src/app/api/episode/route.ts`

```mermaid
flowchart LR
  A[Tap make a show] --> B[Latest five notes]
  B --> C[AI writes the script]
  C --> D[AI voice reads each part]
  D --> E[Show is saved and played]
```

| Failure | What happens now |
|---|---|
| Network or AI | Error shown, and the old show still plays |
| One part's speech | The phone's own voice reads it, without saying so |
| Microphone | Only used for replies. A message is shown. |

## Flow 4: a photo memory and its story

`MemoriesTab.tsx`, then `src/app/api/memory/route.ts` and `src/app/api/memory-story/route.ts`

```mermaid
flowchart LR
  A[Add a photo] --> B[Read any text on it]
  B --> C[AI suggests one question]
  C --> D[Elder answers by voice]
  D --> E[Words and translations saved with the photo]
```

| Failure | What happens now |
|---|---|
| Network | A photo can be sent again. A story recording is lost. |
| Microphone | Without a key, an invented story is saved (gap 20). With one, nothing is shown. |
| Reading the photo | Stored as "no text" |
| AI question | A general question is used |
| Translation | The original words are saved as the translation |
