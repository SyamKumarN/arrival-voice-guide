# JesTiny Arrival Guide (Voice)

A voice guide for Indian travellers in their first hour after landing abroad: speak in Telugu, Hindi or English and it walks you, one step at a time, to a fair exchange counter, a SIM counter or the taxi stand.

**Live:** https://arrival-voice.vercel.app (Chrome on Android or desktop)

**Try it**
1. Pick an airport from "Select the airport" (or just say it, for example "Dubai terminal 3").
2. Tap the mic and speak, or type, in Telugu, Hindi or English: "దుబాయ్ టెర్మినల్ 3, డబ్బు మార్చాలి", "मुझे सिम चाहिए", "I need a taxi".
3. Say "next", "repeat" or "can't find it" as you walk. Tap **Ask staff** to show a card in the local language.

Built for the Scaler × Wispr Flow "India Runs on Voice" hackathon.

## The problem

You land tired, with a bag in each hand. The first exchange counter you see, often inside the baggage hall, can give a much poorer rate than one a few minutes' walk away. Signs are in English and the local language, and typing on your phone while walking is hard. Asking in your own language is easy.

## What it does

- **A voice guide for the first hour after landing.** It confirms where you are ("Dubai, Terminal 3. Is that right?"), asks what you need first, then speaks one step at a time and highlights the same step on screen. Hands-free mode listens again after each step.
- **5 airports:** Dubai (DXB), London Heathrow (LHR), Delhi (DEL), Singapore (SIN) and Bangkok (BKK).
  - **Exchange routes at all 5.** At London Heathrow each terminal (T2–T5) has a counter before Customs and one after, with opening hours.
  - **SIM and taxi routes at all 5 airports:** where the SIM counters are before and after Customs, with prices where the operator lists them, and the official taxi stand with the metered fare, surcharges and where app cars (Uber, Grab and others) pick up. Each route ends with an approximate price (checked 13 Dec 2026); the meter or counter price is final. Ask "how much is a taxi?" and it takes you to the stand first, with the price at the last step. Anything the official pages don't confirm shows ❔ with "check at the counter".
- **Accepts INR?** Exchange counter cards at Dubai, London Heathrow, Singapore and Bangkok show whether the counter takes Indian rupees: ✅ yes, ⚠️ one way only, ❌ no, or ❔ not confirmed yet, each with the date it was checked. In Delhi it says rupees are the local money.
- **Fair-rate check, 7 currencies** (AED, EUR, GBP, INR, SGD, THB, USD). Say "500 dollar ke satrah sau dirham de rahe hain" and it compares the offer with the live mid-market rate, says how far below it is and how much you should get, and reminds you to ask for the final amount before you pay.
- **Automatic language detection.** The reply follows the language you speak, whatever letters the mic used: Hindi in Telugu letters, Telugu in English letters, and mixed sentences such as "నాకు taxi కావాలి".
- **Staff card.** A big card with your question in the local language (Arabic in Dubai, Thai in Bangkok), read aloud, to show airport staff.
- **Emergencies first.** "My child is lost", medical help, a robbery or feeling unsafe gets the safety reply and help card straight away, whatever else is going on.
- **Offline after "Save for my trip".** Routes, counters, staff cards, tips and the latest rates stay on the phone. The app installs to the home screen and works offline with the buttons.
- **Two-button questions when unclear.** Short sentences that could mean two things ("card", "taxi driver", "change") get a quick two-button question; clear sentences and emergencies are answered straight away.

It also handles the moments that cost travellers money: money tips and traps to avoid, forex and card advice, ATM and pickup tips, "rupees or local currency?" (always local), connecting flights, a closed counter, and common problems such as a declined card or a lost wallet, each with a short, safe answer.

## What we built ourselves (not just a chatbot)

- **Language detection** across three languages and three scripts, including mixed and transliterated speech.
- **A rules engine** (`public/js/parser.js`, `dialog.js`, `decide.js`) that understands airports, terminals, needs, commands, what you can see, and amounts in digits or words ("satrah sau", "पाँच सौ", "ఐదువందలు"), then picks the fair counter and builds the route.
- **Checked, dated airport data** (`public/data/airports.json`): counters, routes, signs and baggage belts, from official airport and operator pages, with the date each airport was last checked. Where something isn't confirmed, the guide says to ask at the info desk instead of guessing.
- **The rate check** (`public/js/price.js`) against live mid-market rates, refreshed at most every 30 minutes, with dated sample rates as a silent fallback.
- **INR data** (`public/data/inr.json`): the only place "Accepts INR?" answers come from; anything not in it shows ❔.
- **Offline mode** (`public/sw.js`): everything needed for the trip is saved on the phone.
- **The staff card** in Arabic, Thai, Hindi, English and Telugu for every topic.
- **Tests:** 3,138 automated checks (see Testing).

The AI only helps understand hard sentences. It is called only when the rules don't understand a sentence, and it can only fill in the app's own fixed form, choosing from the app's lists. The answer always comes from our own data, so the AI never writes the answer or names a place. With no AI, offline, or no reply within 2.5 seconds, the rules answer, and everything above works without it.

## Privacy

There's no login and no account. Your phone's own speech service turns your voice into text; it usually needs an internet connection, and this guide never receives or keeps a recording. To understand some sentences better, the guide sends the text (never your voice) to our server, which may pass it to an AI service; we don't save it. Our server only notes when something fails (which part, and the type of error), never what you said. Your trip (airport, terminal, step and chat), your language and the latest rates are saved only on your phone, and after 12 hours the guide starts fresh; Clear chat and Start over remove parts of it. The guide runs no analytics or tracking.

## Testing

`npm test` runs 3,138 checks, all passing, with no keys and no network:

| Group | Checks |
|---|---|
| Golden set: 230 traveller questions × English, Hindi and Telugu, end to end | 690 |
| Scenario matrix: 5 airports × 4 language styles × 49 scenarios | 980 |
| Parser (sentences in English, Hindi, Hinglish and Telugu) | 301 |
| Language (detection, scripts, greeting, FAQs, two-button questions, staff-card requests) | 278 |
| Conversation flows | 127 |
| SIM and taxi at Bangkok, Singapore and Delhi: every route × 3 languages; ❔ on every unconfirmed fact; Dubai and London unchanged | 81 |
| Approximate prices: every SIM and taxi route ends with one; price questions at every airport × 3 languages | 71 |
| "Tax" heard for "taxi": ride words mean taxi; "tax" alone asks Taxi or Tax-free shopping | 16 |
| London Heathrow: every terminal × money, SIM, taxi × 3 languages; rupees ❔; Bengaluru no longer listed; dropdown order | 50 |
| Look and layout (contrast, layout, panels, glass, accessibility, button colours, tap sizes) | 127 |
| AI fallback (fixed form only, invented values dropped, no-key behaviour) | 102 |
| Emergency flow | 28 |
| Accepts INR? | 19 |
| Numbers | 18 |
| Microphone (a simulated phone recogniser that stops early; 5 s silence stop, 2.5 s end pause, reading wait, 2 silent rounds) | 33 |
| Offline warning only when offline (offline/online events, mic tapped offline) | 10 |
| Speak slower (0.7 rate on/normal off, remembered, visible switch) | 4 |
| Emergency button beside Can't find it: calm line + Baggage lost / Child lost / Other × 3 languages | 18 |
| New landmarks (Dubai du SIM tip + T1 and T3 app pickup, London meeting points, Singapore T1/T3 pickup) × 3 languages, other data unchanged | 57 |
| Staff not helping: info desk / other staff, staff card + Emergency buttons, route keeps its step, one red Emergency on screen × 3 languages | 28 |
| Not found / can't find: in a route = Can't find it button, no route = What can't you find? + Money exchange / SIM card / Taxi × 3 languages | 28 |
| Tip lists | 15 |
| Page loads | 13 |
| First load | 10 |
| Price check | 9 |
| Refresh / resume | 9 |
| Rates fallback | 7 |
| Staff cards | 5 |
| Short answers | 4 |

Offline support was also checked in a headless browser: the server was stopped mid-test and the whole flow still worked from the phone's storage. A manual phone checklist is in [docs/phone-test-checklist.md](docs/phone-test-checklist.md).

## Honest limits

- **Some SIM and taxi facts aren't confirmed yet** and show ❔: for example taxi fares to the city in Bangkok and Delhi, whether taxis take cards in Bangkok and Singapore, and where exactly the Airtel store and the prepaid taxi booth are in Delhi.
- **At London Heathrow, some details aren't confirmed yet** and show ❔: whether Global Exchange takes rupees, and Sim Local's exact opening hours.
- **"Accepts INR?" covers Dubai, Singapore and Bangkok only,** and some counters are still ❔ not confirmed.
- **Voice input needs Chrome and a connection.** Offline, the buttons still work.
- **Spoken replies need a voice for that language on the device.** Without one, the text stays on screen and a note says so.
- **Information can change.** Signs and counters move, so confirm with airport staff and signs on the day. The guide gives information, not official advice, and doesn't exchange money or take bookings.

## Run it

```
docker compose up
```

Then open http://localhost:8080 in Chrome. It needs no keys and no `.env` file. Without Docker (Node 20 or newer): `npm start`. To run the tests: `npm test`.

The microphone works on `localhost` and over `https`. Chrome blocks it on a plain `http://<your-pc-ip>:8080` address, so to test on a phone, use the live link.

Optional keys (a more natural voice, and AI understanding for hard sentences) are listed with empty placeholders in `.env.example`. The app runs fully without them. The page footer shows which build is running ("build abc1234" = the GitHub commit the live site was deployed from).

## Project layout

```
public/            the app (static files)
  data/            airports.json, inr.json (Accepts INR?), rates-sample.json
  js/              parser, numbers, dialog, decide, price, phrases, inr
  sw.js            offline support ("Save for my trip")
  manifest.webmanifest, icons/   installable app
lib/core.js        API logic: config, rates, optional voice and understanding
server.js          small Node server for Docker / npm start
api/index.js       the same API as a serverless function
tests/             unit tests, scenario matrix and golden set
```

## Licence

MIT. See [LICENSE](LICENSE).
