# Kaapi & Call: Product Requirements

| | |
|---|---|
| **Event** | Sarvam Year-End Hackathon, track 06: Call Family More |
| **Deadline** | 12 AM IST on 30 December 2026. 29 December is the last full day. |
| **Repo** | https://github.com/ashb155/kaapi-call |
| **Version** | Draft 2, 25 December 2026, checked against commit `0e4735a`. **Proposed: the team hasn't agreed to it yet.** |
| **Team** | A: ashb155 · B: Aneesh · C: third teammate |

> **Changed on 25 December, after the direction was chosen.** Where the text below disagrees, this list and [DECISIONS.md](DECISIONS.md) win.
>
> - **W5 is replaced.** Radar's order, quotes and "Call now" rules are D6 to D9.
> - **3.2 and W7:** the elder page has no radio button for now. It adds a spoken and written safety message (D10).
> - **W2:** a note is saved before it is processed (D5).
> - **W6:** follow-ups use the elder's own time zone (D11).
> - **R12, Memories and Ask** return for real families last (D13).
> - **Section 5 owners and the section 9 plan** are replaced by [the build plan](plans/2026-12-25-build-plan.md). One developer builds and the teammates test.

## 1. The product in one minute

**Kaapi & Call tells you who in your family needs a call today, why, and what to say.**

Ajji sends a voice note in Kannada. The app understands it, puts her at the top of your list, and gives you a real reason to ring: "Her knee has hurt since the rain." You call. Afterwards you say one line about how it went, and that becomes the reason for your next call.

The phone call is the goal. The app should take under a minute, then get out of the way.

### The loop

```mermaid
flowchart LR
  A[Elder sends a voice note] --> B[App works out what matters]
  B --> C[Radar card: who, why, what to say]
  C --> D[You call]
  D --> E[10-second recap]
  E --> F[Reason for the next call]
  F --> C
```

Every feature must strengthen this loop. If it doesn't, it waits until after the hackathon.

### Why this version

Many entries in this track translate voice messages or save family stories. Far fewer decide **who to call and why**. That decision is our main feature, so the app opens on it.

## 2. Who it's for

| Person | Situation | What they need |
|---|---|---|
| **The caller** (main user) | Lives away for study or work. Means to call, forgets, then doesn't know what to say. | One clear name, one real reason, one good opening line |
| **The elder** | Speaks their own language. Uses WhatsApp, but won't learn a new app. | One big button, no login, no typing, no English |
| **Other family** | Siblings and parents in other cities | To see who has been called and who hasn't |

## 3. What the final product looks like

There are two separate experiences: a small app for callers and a single page for elders.

### 3.1 Caller app

Four tabs, opening on Radar.

| Tab | Purpose |
|---|---|
| **Radar** (home) | Who to call today, why, and what to say |
| **Notes** | Every voice note, with the original audio and a translation |
| **Sunday** | A short weekly family radio show |
| **Memories** | Family photos with the elder's story attached |

**Radar**

```text
+------------------------------------+
| Good evening, Diya        [family] |
| 2 people to call today             |
|                                    |
| CALL TODAY                         |
| +--------------------------------+ |
| | Ajji · Mysuru                  | |
| | Her knee has hurt since the    | |
| | rain                           | |
| | Why: from her note at 8:10 AM  | |
| | Last call: 6 days ago          | |
| |                                | |
| | Try saying:                    | |
| | "Is the knee better today, or  | |
| |  does it still hurt on stairs?"| |
| | [hear it in Kannada]           | |
| |                                | |
| | [ CALL AJJI ]   [hear her note]| |
| +--------------------------------+ |
|                                    |
| THIS WEEK                          |
| Papa · site work ends tomorrow     |
|                                    |
| ALL GOOD                           |
| Amma · you spoke yesterday         |
|                                    |
| [ + Add a voice note ]             |
| Radar  |  Notes | Sunday | Memories|
+------------------------------------+
```

**After the call**

```text
+------------------------------------+
| How did it go with Ajji?           |
|                                    |
| [ hold to talk ]   or type a line  |
|                                    |
| [ We spoke ] [ No answer ] [ Skip ]|
+------------------------------------+
        after a recap, it shows:
+------------------------------------+
| Next time, ask about:              |
| "How was the doctor's visit?"      |
| Remind me: Monday  [change] [save] |
+------------------------------------+
```

### 3.2 Elder page

Opened from a private WhatsApp link, entirely in the elder's language. The page has no tabs, menu or login.

```text
+------------------------------------+
|        Namaskara, Ajji             |
|                                    |
|            ( RECORD )              |
|       Tap and talk to family       |
|                                    |
|  Your family can hear this note.   |
|                                    |
|  [ Listen to this week's radio ]   |
+------------------------------------+
```

After sending, the page says aloud: "Sent. Your family will hear it." (English shown here for reference.)

### 3.3 Design rules

- Keep the current look: cream background, terracotta and green, serif headings.
- Each Radar card shows one reason, two opening lines at most, and one main button.
- Always say where a reason came from: a note, a recap, or the days since the last call.
- Elder page: text at least 20px, main button at least 120px wide, every instruction spoken as well as written.
- Play the person's real voice first. Use the AI voice only for translations and the radio host.

## 4. End-to-end workflows

### W1. Set up a family (caller, under 2 minutes)

1. Open the site and choose **Create my family** or **Try the sample family**.
2. Enter your name and the language you read.
3. Add a person: name, relation, city, phone, their language, and how often you'd like to call.
4. The app creates a private link for that person.
5. Tap **Send on WhatsApp**. A message opens in their language with the link already in it.
6. Radar opens with one prompt: "Waiting for Ajji's first note. You can also add one yourself."

**If the link is lost or shared by mistake:** the caller taps **Reset link**. The old one stops working at once.

### W2. An elder sends a note (under 30 seconds of effort)

1. Ajji taps the link in WhatsApp. Her page opens in Kannada.
2. She taps the button, talks, and taps again to stop. The limit is 2 minutes.
3. She hears "Sent".
4. The note appears in the family's app without a refresh.

| If this happens | The app does this |
|---|---|
| Microphone is blocked | Shows a picture and a spoken instruction for allowing it |
| Network drops | Keeps the recording on the page and offers **Send again** |
| No speech in the recording | Says "I couldn't hear that, please try again" |

### W3. A caller adds a WhatsApp voice note

1. In WhatsApp, share or save the voice note. In the app, tap **Add a voice note** and pick the file.
2. Choose who sent it.
3. The app accepts files up to 5 minutes long. Longer files get a clear message before upload.
4. The rest is the same as W4.

### W4. The app turns a note into a Radar card

```mermaid
sequenceDiagram
  participant P as Elder or caller
  participant K as Kaapi & Call
  participant S as Sarvam
  P->>K: Voice note
  K->>K: Save audio, show "Listening to it now"
  K->>S: Turn speech into text (Saaras)
  S-->>K: Words and language
  K->>S: Does this need a call today? Any safety worry? (Prism)
  S-->>K: Probabilities
  K->>S: Write the reason and opening lines (Sarvam 105B)
  S-->>K: Headline and two lines
  K->>S: Translate for this family's languages (Mayura)
  K->>P: Radar card and translated note
```

**If a step fails:**

| Failure | What the user sees |
|---|---|
| Speech to text fails | The audio, plus "We couldn't read this one. Tap to listen." and **Try again** |
| Reason or opening lines fail | The note and translation, with the headline "New note from Ajji" and no opening lines |
| Translation fails | The original text, labelled with its language |

The app never fills a gap with invented text.

### W5. Radar decides who comes first

Checked from top to bottom. The first match wins.

| Order | Rule | Group |
|---|---|---|
| 1 | The note suggests a safety worry, such as a fall, chest pain, or being alone and scared | **Call now** |
| 2 | A follow-up from an earlier call is due today | Call today |
| 3 | Prism says the note needs a call today, with probability 0.70 or higher | Call today |
| 4 | Days since the last call exceed the chosen rhythm by 2 or more | Call today |
| 5 | Days since the last call have reached the rhythm | This week |
| 6 | None of the above | All good |

- Show at most **3** people under Call today, longest wait first. The others move to This week. **Call now** has no limit.
- A logged call clears that person's current card. A new note, a due follow-up or the rhythm brings them back.
- The 0.70 cut-off is a starting guess. Tune it on 20 sample notes the team has labelled by hand.

**Safety card wording:** "Call now. Ajji mentioned chest pain." Below it: "This app can miss things. In an emergency, call 112." The app gives no medical advice or diagnosis.

### W6. Make the call and close the loop

1. Tap **Call Ajji**. The phone dialler opens with her number.
2. When the caller returns, the app asks "How did it go?" It doesn't mark the call as done until they answer.
3. They choose **We spoke**, **No answer** or **Skip**, and can speak or type one line.
4. From that line, the app suggests a follow-up and a date. The caller can change or remove it.
5. The rest of the family sees "Diya spoke to Ajji today."

- **No answer:** the card stays, with "Try again this evening".
- **We spoke, without a recap line:** the call is logged and no follow-up is made up.

### W7. Sunday radio (weekly)

1. On Sunday, the caller or elder opens **Sunday** or the radio button.
2. A host introduces the week in the listener's language.
3. The show plays up to 3 real clips, each followed by a short translation.
4. It ends with one suggestion: "Ajji would love a call today."
5. **Share** sends the elder's private link on WhatsApp.

Target length: 2 to 3 minutes. If the week had no notes, the show isn't made, and the page asks for a first note.

### W8. Memories

1. Upload a photo, invitation or recipe card.
2. The app reads any text on it and suggests one question for the elder.
3. The elder answers by voice, and the story is pinned to the photo.

This already works in the current app. Keep it as it is, and use new stories in the Sunday show.

### W9. A judge tries it (under 2 minutes, no sign-up)

1. Tap **Try the sample family** on the first screen.
2. The judge gets their **own private copy**, so other visitors can't change it. It's deleted after 24 hours.
3. A short prompt says: "You're Diya. Record a note as Ajji and watch Radar change."
4. The note goes through the real Sarvam services, and the card appears.
5. Everything pre-made carries a **Sample** label.

Each copy allows 10 new notes, which protects our credits.

## 5. What to build

**Must** = needed for submission. **Should** = only after every Must works. **Later** = not in this hackathon.

| # | Requirement | Today | Priority | Owner |
|---|---|---|---|---|
| R1 | Separate private families, with a private link per person | Not started. Everyone shares one family, no login | **Must** | A |
| R2 | A fresh sample family for each visitor | One shared sample | **Must** | A |
| R3 | Live site that keeps its data after a restart | Dockerfile and Render setup added. Live site not confirmed. | **Must** | A |
| R4 | App opens on Radar, with cards as in 3.1 | Opens on Group chat | **Must** | A |
| R5 | Notes longer than 30 seconds | Not handled. The app uses the quick request only. | **Must** | B |
| R6 | Correct voices and checked translations for Kannada, Telugu and Tamil | Languages added, but they use an English–Hindi voice | **Must** | B |
| R7 | Radar rules from W5, including the safety card | AI picks one urgency label | **Must** | B |
| R8 | No invented text when something fails | Generic text can appear as if real | **Must** | B |
| R9 | Elder page with one record button | Larger text on the normal app | **Must** | C |
| R10 | Call flow from W6, asking before logging | Partly there; an empty recap still creates a follow-up | **Must** | C |
| R11 | Delete a note, a person or the whole family | Notes and people only | **Must** | A |
| R12 | Sunday show plays real clips | AI voice reads everything | Should | B |
| R13 | "I'll call Ajji" so siblings don't double up | None | Should | C |
| R14 | Phone notifications for Call today | Calendar file only | Should | A |
| R15 | Share straight from WhatsApp on Android | Pick the file by hand | Should | C |
| R16 | The same voice and translation checks for the other 6 languages | Languages added, not checked | Should | B |
| R17 | Elder phones a number instead of opening a link | None | Later | – |
| R18 | Automatic WhatsApp messages, native apps, payments | None | Later | – |

**Remove or hide for now:** the Ask Your Family search box and the "As: Ajji / Amma / Papa" picker. Keep the picker in the sample family only, where a judge needs it.

## 6. How we know it's done

| Test | Pass when |
|---|---|
| Privacy | Two families open on two phones. Neither can see, play or change the other's notes, even with a copied audio link. |
| Restart | Restart the server. All notes, audio and calls are still there. |
| Long note | A 90-second WhatsApp note becomes a card with the full message. |
| Kannada, Telugu and Tamil | A native speaker checks 5 notes in each, and the voice sounds right. The language is right every time and the meaning is right in at least 4. |
| Ranking | On 20 hand-labelled notes, all safety notes show Call now, and at least 16 of 20 land in the right group. |
| Honesty | With the Sarvam key removed, no made-up transcript, reason or opening line appears for a new note. |
| Elder page | Someone over 55 sends a note without help, within 1 minute of opening the link. |
| Speed (target) | A card appears within 15 seconds for a short note and 90 seconds for a long one. |
| Judge path | A new visitor goes from first screen to a new Radar card in under 2 minutes. |

**Real-use goal by 28 December:** 2–3 real families, 10 or more real notes, and 5 or more calls started from a card. Put the actual numbers in the submission, even if they're lower.

## 7. Privacy and safety

- The elder page says who can hear the note before recording starts, in writing and aloud.
- Links use long random codes. Audio files check the family before playing.
- Deleting a note also deletes its audio, translation, AI voice copy and Radar card.
- We don't copy or imitate a family member's voice.
- Recordings go to Sarvam for processing. Say so on the setup screen.
- Real family recordings appear in the demo video only with that person's permission.
- The Sarvam key stays on the server and out of the repo.

## 8. Technical plan

### Keep

Next.js app, SQLite database, local audio storage, live updates between phones, and saved AI audio to avoid paying twice. Run it as **one server with a permanent disk**. The repo already has a Render setup with a 1 GB disk. The current storage won't last on Vercel.

### Which Sarvam product does what

| Job | Product | Notes |
|---|---|---|
| Speech to text, up to 30 seconds | Saaras v4, quick request | Already in the app |
| Speech to text, over 30 seconds | Saaras v4, batch job | Up to 2 hours per file. Check status every 5 seconds. |
| Needs a call? Safety worry? Mood? | Sarvam Prism | New. Returns a probability for each answer. |
| Reason, opening lines, follow-up, radio script | Sarvam 105B | Already in the app |
| Translation | Mayura, then Sarvam Translate as backup | Only into languages the family uses |
| Spoken translations and radio host | Bulbul v4 Flash, with v3 as backup | Pick a voice made for each language. Sarvam's docs disagree on whether v4 Flash covers Malayalam and Odia, so test those. |
| Text on photos | Document AI | Already in the app |

**Prism request for each note** (`POST /v2/systemone`):

```json
{
  "model": "sarvam-prism",
  "state": "Speaker: Ajji, grandmother, lives in Mysuru. Last call: 6 days ago. Note: <transcript>",
  "questions": {
    "needs_call_today": {
      "type": "noul",
      "instructions": "Would a caring family member want to phone this person today because of this note?"
    },
    "safety": {
      "type": "noul",
      "instructions": "Does the note mention a possible emergency, a fall, severe pain, or feeling unsafe?"
    },
    "mood": {
      "type": "choice",
      "criteria": {
        "warm": "Content or affectionate",
        "tired": "Tired or unwell",
        "celebrating": "Sharing good news",
        "worried": "Anxious or upset",
        "nostalgic": "Remembering the past"
      },
      "instructions": "What is the main mood?"
    }
  }
}
```

`noul` is Sarvam's name for a yes/no question. The answer is a probability from 0 to 1. Start the safety cut-off low, at 0.40, because a missed warning is worse than an extra call.

### Data changes

Every main table already has a `family_id`, but the code always uses one fixed family. Replace that with the family from the visitor's link.

| Table | Add |
|---|---|
| `families` | `kind` (real or sample), `expires_at` |
| `members` | `role` (caller or elder), `link_hash`, `agreed_at` |
| `voice_notes` | `status` (processing, ready, failed), `batch_job_id`, real length in seconds |
| `call_nudges` | `group`, `reason_source`, `needs_call_p`, `safety_p` |
| `call_logs` | `outcome` (spoke, no answer), `caller_id` |
| `tts_cache` | `family_id`, so deletion works |

### Code problems to fix along the way

1. Nine of the 11 languages use the voice `ishita_enhi_companion`, which is made for mixed English and Hindi. Sarvam says to pick a voice that matches the language. Fix this in `src/lib/languages.ts`, starting with Kannada, because the elder demo uses it.
2. Notes recorded in Group chat are always saved as 6 seconds long. Use the real recording time.
3. Attached WhatsApp files are always saved as 18 seconds long. Read the real length, and send unknown lengths to the batch job.
4. Audio links work for anyone who has them. Check the family first.
5. Every note is translated into English, Hindi and Kannada, whatever the family speaks. Translate only into the languages the family uses.
6. If a translation fails, the original text is saved as if it were the translation. Save nothing and show **Try again**.
7. Notes in a language outside the 11 are saved as English. Keep the real language and show the original text.

### Cost

Rough cost for a 1-minute note of about 900 characters, translated once and played once:

| Step | Cost |
|---|---|
| Speech to text | ₹0.49 |
| Translate the note and opening lines (about 1,100 characters) | ₹2.20 |
| Speak the translation | ₹1.80 |
| Prism and 105B | under ₹0.10 |
| **Total** | **about ₹4.60** |

If 1 credit equals ₹1, one account's 1,000 credits cover about 215 such notes. Sarvam's docs don't confirm that rate, so compare the balance before and after 5 notes. Limits are per account: 60 requests a minute for 105B and for translation on the basic plan. That's enough for judging if we retry when busy.

## 9. Plan to 29 December

| Day | A | B | C | Done by night |
|---|---|---|---|---|
| **Fri 25** | R1: private families | R5: long notes | R9: elder page design | Everyone has read this PRD. Update form sent. |
| **Sat 26** | R3: live site, R2: sample copies | R7: Radar rules | R9: elder page working | A note sent from a real phone creates a card |
| **Sun 27** | R4: Radar home, R11: delete | R6: voices and translations, R8: honest errors | R10: call flow | Every Must works on the live site |
| **Mon 28** | Fix bugs | Ranking test, language checks | Test with 2–3 families | **No new features after 8 PM** |
| **Tue 29** | Final checks on live site | README and setup steps | Demo video | **Submit by 8 PM**, 4 hours early |

If we fall behind by Sunday night, drop the Tamil checks first, then the delete-family button. Don't drop R1, R3, R5 or R7.

**Leaderboard points (10% of the score):**

- Commit every day from 25 to 29 December.
- Post 5 times, about once a day, tagging @SarvamAI and @SarvamForDevs with #SarvamYearEndHackathon.
- Send the update form whenever something ships.
- Fill in the product feedback form once.

## 10. Demo video (about 2 minutes)

| Time | Show |
|---|---|
| 0:00–0:15 | "I meant to call Ajji all week. I didn't know what to say." |
| 0:15–0:40 | Ajji opens her link, taps once and talks in Kannada |
| 0:40–1:05 | The Radar card appears: who, why, what to say |
| 1:05–1:25 | Diya calls. They talk about the knee. |
| 1:25–1:45 | A one-line recap becomes next Monday's reason to call |
| 1:45–2:00 | A few seconds of Sunday radio, then the real numbers from family testing |

**Submission checklist:** live link, public repo, README with setup steps, demo video, team name, all three names, and the track. The final form will be shared on Discord.

## 11. Risks

| Risk | What we do |
|---|---|
| Elders don't open the link | Callers can add WhatsApp notes themselves (W3) |
| Radar feels wrong or pushy | Always show the reason, cap at 3, let callers change the rhythm |
| A real warning is missed | Low safety cut-off, clear wording, and never claim to monitor health |
| Speech errors in dialects or noise | Original audio is always one tap away |
| Sarvam is slow or down during judging | Sample family has saved audio, and new notes offer **Try again** |
| Credits run out | 10 notes per sample copy, saved audio, daily balance check |
| Too many features | Nothing in Should starts until every Must passes |

## 12. Decisions the team needs to make today

1. **Are all three of you registered on Luma?** Registration is closed, so ask on Discord if anyone isn't.
2. **Whose Sarvam account runs the live site?** Suggested: A's, with B's as backup.
3. **Which families will test on the 28th?** At least one should speak Telugu or Tamil.
4. **Is this the product we all want?** The current README keeps Group chat as the first tab and features Ask Your Family. This PRD opens on Radar and hides that search.

Sarvam hasn't published detailed judging criteria on the hackathon page or FAQ. If they appear on Discord, check this plan against them.

## Sources

- [Hackathon page](https://www.sarvam.ai/year-end-hackathon) and [FAQ](https://www.sarvam.ai/year-end-hackathon/faq)
- Sarvam docs: [speech to text](https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/overview), [Prism](https://docs.sarvam.ai/api-reference/decisions/systemone), [languages](https://docs.sarvam.ai/api/getting-started/supported-languages), [pricing](https://docs.sarvam.ai/api/getting-started/pricing), [limits](https://docs.sarvam.ai/api/getting-started/rate-limits)
