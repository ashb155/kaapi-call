# Architecture

How the app works at commit `61bbd84`, before the build plan starts. Known problems are in [STATUS.md](STATUS.md), and numbers like "gap 5" point there.

## Parts

One Next.js 15 server does everything. It needs a permanent disk and must run as a single copy, because live updates stay inside one process.

| Part | Where |
|---|---|
| Screens | `src/components/KaapiCallApp.tsx` holds the state, with one file per tab beside it |
| Server routes | `src/app/api/` |
| Sarvam calls | `src/lib/sarvam.ts` |
| Database | `src/lib/db.ts`, SQLite at `data/kaapi-and-call.db` |
| Audio and photos | `src/lib/storage.ts`, files in `data/media/` |
| Live updates | `src/lib/events.ts` and `src/app/api/events/route.ts`. A change makes every open phone reload `/api/state`. |
| Sample family | `src/lib/seed.ts`, added the first time the database opens |

## Data

Every table except `families` and `tts_cache` has a `family_id`, but the code always uses one fixed family.

| Table | Holds |
|---|---|
| `families` | Name and code |
| `members` | People, phone, language, voice, how often to call, last call |
| `voice_notes` | Words, translations, mood, audio link |
| `call_nudges` | Radar cards |
| `call_logs` | Calls and recaps |
| `call_reminders` | Follow-ups and reminders |
| `episodes` | Sunday radio shows |
| `memories` | Photos and their stories |
| `tts_cache` | Saved AI speech |

## Flow 1: a voice note becomes a Radar card

`GroupChatTab.tsx` or `VoiceDropSheet.tsx`, then `src/app/api/voice-note/route.ts`

```mermaid
sequenceDiagram
  participant U as Phone
  participant S as Server
  participant V as Sarvam
  U->>S: Audio
  S->>S: Save the audio file
  S->>V: Speech to text
  V-->>S: Words
  S->>V: Mood, urgency, reason, openers
  S->>V: Translate to English, Hindi and Kannada
  S->>S: Save the note and replace the card
  S-->>U: New notes and cards
```

| Failure | What happens now |
|---|---|
| Network | Error shown. Group chat loses the recording. The other sheet keeps it. |
| Microphone | A clear message |
| Speech to text | Error shown. The audio stays on disk, but no screen lists it. |
| AI or translation | Generic or untranslated text is saved as real (gaps 5 and 6) |

## Flow 2: a call, its recap and the next reminder

`TodayTab.tsx`, then `src/app/api/calls/route.ts` and `src/app/api/calls/recap/route.ts`

```mermaid
flowchart LR
  A[Tap Call] --> B[Phone dialler]
  B --> C[Tap Called]
  C --> D[Call is logged]
  D --> E[Say or type a recap]
  E --> F[AI suggests a follow-up]
  F --> G[Card and reminder updated]
```

| Failure | What happens now |
|---|---|
| Network or Sarvam | No message, and the recording is lost (gap 25) |
| Microphone | No message. Typing still works. |
| Nothing said | Invented text is saved (gap 7) |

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
