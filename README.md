# Kaapi & Call

**Live Call Radar · Weekly Sunday Family Radio · Evergreen Photo Memory Wall**

Built for the **Sarvam AI Year-End Hackathon 2026** (*Resolution 06: Call Family More*).

## What it does
1. **Call Radar (Regular / Live):** Drop a messy voice note (or WhatsApp `.ogg`) in **Hindi, Kannada, or English/Hinglish**. Kaapi & Call extracts mood & urgency and immediately surfaces *who needs a call today*, *best time to call*, and *2 non-awkward starters* (no more "had food?").
2. **Sunday Radio (Weekly Edition):** Once a week (or on-demand via **Generate Fresh Sunday Preview**), Kaapi & Call weaves all collected family updates, Call Radar nudges, and Memory Wall highlights into a warm radio show narrated in your preferred language.
3. **Memory Wall (Evergreen):** Upload an old family photo, wedding invite, or handwritten recipe card. **Sarvam Vision Document AI** extracts printed/handwritten text when present, crafts a warm interview question for your elder, and pins their translated voice story permanently onto the photo.

## Sarvam AI Stack
- **Speech-to-Text:** `saaras:v4` (`POST /speech-to-text`, `mode=codemix`)
- **Reasoning & Scripts:** `sarvam-105b` (`POST /v2/chat/completions`)
- **Translation:** `mayura:v1` with `sarvam-translate:v1` fallback (`POST /translate`)
- **Text-to-Speech:** `bulbul:v4-flash` with `bulbul:v3` fallback (`POST /text-to-speech`)
- **Document AI / OCR:** Sarvam Vision (`POST /doc-ai/v1/job/parse`)

## Run locally
```bash
npm install
cp .env.example .env.local
# Paste your SARVAM_API_KEY from https://dashboard.sarvam.ai into .env.local
npm run dev
```
Without `SARVAM_API_KEY`, Kaapi & Call automatically runs in transparent **Demo Mode** using seeded Hindi, Kannada, and English family data.
