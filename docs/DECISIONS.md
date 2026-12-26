# Decisions

Newest first. One row per decision. Don't delete a row: mark it **Replaced** and add the new one.

## Agreed

Aneesh made D1 to D15 on 25 December as the only developer. D16 to D19 were settled while building on 25 and 26 December, and he can change them. D20 is his, on 26 December. Teammates now test rather than build.

| # | Decision | Why |
|---|---|---|
| D20 | Show 112 as India's emergency number, never as an ambulance number. Aneesh decided this on 26 December. | It works across India. The official page says ambulances "will be integrated", so we don't promise one. |
| D19 | The person being called stays near the top until you say how it went, for 2 hours at most, but never above a worry or an unread note | You need "We spoke" when you come back, and a new worry matters more |
| D18 | A card lists every worry since the last call, each with its own words and Listen, and says how many above the Call button | One "We spoke" clears them all, so none may be hidden |
| D17 | Worried is a low bar: 40% sure is enough. "It's over" needs 80%. | A missed worry is a failure. A false one is acceptable. |
| D16 | We show an emergency number only when official sources agree on one. Otherwise we show none. India is the exception: see D20. | A wrong number is worse than none |
| D15 | We have 1,000 Sarvam credits in total. Tests fake Sarvam's replies. Live test runs are small and asked for first. The site gets a daily limit. | Families and judges need the credits |
| D14 | Build in stages. Each stage must work on the live site before the next one starts. | There is always something to show |
| D13 | Radio, Memories and Ask come back for real families last, in that order. The server refuses each one until it passes the same privacy test. | They are 17 of the 47 database calls that private links must convert |
| D12 | One shared password protects the live site until private links pass their test. It is also the fallback: one protected copy per family. | The app has no login yet |
| D11 | Each person has their own time zone and country code. Follow-ups are set for the elder's evening. | Not everyone is in India |
| D10 | The elder page says, in writing and aloud: "If you need help now, phone someone. This message may not be heard straight away." | We must not look like an emergency service |
| D9 | Only "We spoke" clears a card. "No answer" keeps it. | An unanswered call isn't a call |
| D8 | The card quotes the person's own words. The AI picks a sentence number and our code copies the sentence. The translation sits below it, labelled. | A quote can't be invented |
| D7 | A clearly past worry goes to the top with no alarm. One happening now, or one we can't place in time, says "Call now", with the emergency number for their country if we have it. Never a diagnosis. | A missed worry is a failure. A false one is acceptable. |
| D6 | Radar order: 1. something worrying, 2. they ask for a call, the note suggests one, or we couldn't read the note, 3. a follow-up is due, 4. longer than the chosen gap, 5. all good | Our code decides. The AI only reads the note. |
| D5 | Save every note before processing it | Losing a recording is worse than missing a feature |
| D4 | Never save invented text as real | Trust |
| D3 | Sample people and photos are labelled, and Call on a sample person never opens the dialler | The sample numbers may belong to strangers |
| D2 | Real families use the app before submission, through private links | Real voices and real numbers |
| D1 | Build on `ashb155/kaapi-call` | It already works, and its first commits were on day 1 |

## Proposals from the PRD

The teammates haven't confirmed these. The build plan follows the last column.

| # | Proposal | Team agreed? | What the plan does |
|---|---|---|---|
| P1 | Radar is the main feature and opens first | Not yet | Builds it |
| P2 | Group chat becomes a simple Notes tab | Not yet | Builds it for real families. The "As:" picker stays in the sample only. |
| P3 | Hide Ask Your Family | Not yet | Hidden at first, then back last (D13) |
| P4 | Private family links with no passwords | Not yet | Builds it |
| P5 | Elders get their own one-button page | Not yet | Builds it, without a radio button |
| P6 | Each judge gets a private sample family | Not yet | Builds it on the 27th |
| P7 | No new features after 8 PM on 28 December | Not yet | Follows it |

## Open questions

1. Whose Render account runs the live site?
2. Who is the elder testing on the 28th? We need their language, city, country and phone type by the evening of the 26th.
