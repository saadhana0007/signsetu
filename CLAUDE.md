# CLAUDE.md — SignSetu (ISL → Speech)

SignSetu ("sign bridge") turns **Indian Sign Language (ISL)** into **spoken Tamil and English** from any phone or laptop camera, in the browser, with nothing to install.

Built for **HackHer · CODE-AI 7 · Topic 06 (Accessibility)**, RMK Engineering College, **20 December 2026**. The build window is one day (9 AM to 4 PM), so **get the core feature working first, then add extras.**

The acceptance test for every build is one sentence: the user signs **ME · WATER · WANT**, and the phone says **"I need water."** / **"எனக்கு தண்ணீர் வேண்டும்"**.

---

## 1. Tech stack (final choices)

> Model names and free-tier limits change often. Before starting, confirm each model ID in its provider's console (Google AI Studio, GroqCloud, Sarvam dashboard), and keep every model ID in `.env` so it can be swapped without code changes.

### 1.1 Frontend and app

| Need | Use | Why |
|---|---|---|
| Language | **JavaScript (ES modules)**, no TypeScript | Fastest to write in one day |
| Dev server / build | **Vite** (`npm create vite@latest signsetu -- --template vanilla`) | Instant reload, simple build |
| UI | **Plain HTML + CSS** (CSS variables, flexbox). No React, no Tailwind | Fewer moving parts, faster load on budget phones |
| HTTPS for phone testing | **`@vitejs/plugin-basic-ssl`** + `vite --host` | Phones only allow camera and mic on HTTPS |
| Offline / installable (optional) | **`vite-plugin-pwa`** | Caches the model and app for flaky hall Wi-Fi |
| Location for SOS | Browser **Geolocation API** | Built in; no key needed |
| Unit tests | **Vitest** | Same config as Vite; test `normalise.js` and the phrase lookup |

### 1.2 Vision and sign model (all in the browser)

| Need | Use | Notes |
|---|---|---|
| Hand landmarks | **`@mediapipe/tasks-vision` → `HandLandmarker`** | Use this, **not** the older `@mediapipe/hands` package. Settings: `runningMode: "VIDEO"`, `numHands: 2`, `delegate: "GPU"` (fall back to CPU) |
| Model file | `hand_landmarker.task` (float16) | Download it into `public/models/` so the demo doesn't depend on the CDN |
| Classifier | **`@tensorflow/tfjs`**: small dense net (e.g. 126 → 128 → 64 → N, softmax) | Input = 2 hands × 21 points × 3 coords = 126 numbers; zero-fill a missing hand |
| Few-shot / teach-a-sign | **`@tensorflow-models/knn-classifier`** | Add 5 examples and the new sign works immediately |
| Training | **In the browser** (`scripts/record.html` → `model.fit` → `model.save('downloads://signsetu')`) | No Python setup needed. Copy the saved files into `public/model/` |
| Combining the two | Use the NN for the 15 core signs and the kNN for taught signs; pick the higher-confidence result | Both must pass the confidence threshold |

### 1.3 LLMs: sentence building (in fallback order)

The LLM gets only the keyword list (e.g. `["ME","WATER","WANT"]`) and returns one short sentence. Try each option in turn, with a **2.5 s timeout** each:

| Order | Provider and model | Use it for | Get the key at |
|---|---|---|---|
| **1 (primary)** | **Google Gemini: `gemini-3.5-flash-lite`** (or the newest Flash-Lite listed in AI Studio) via **`@google/genai`** | Fast, cheap, good Tamil and English. Ask for JSON output | aistudio.google.com |
| **2 (backup)** | **Groq: `llama-3.3-70b-versatile`** or **`openai/gpt-oss-120b`** (OpenAI-compatible API at `https://api.groq.com/openai/v1`) | Very low latency; free tier with rate limits. English is strong, Tamil is weaker, so check the Tamil output | console.groq.com |
| **3 (Indian-language option)** | **Sarvam AI: `sarvam-105b`** chat | Built for Indian languages; use it if Gemini's Tamil isn't good enough | dashboard.sarvam.ai |
| **4 (always works)** | **Offline phrase table** (`src/data/phrases.json`) | No network needed. Must cover every demo sentence | — |

**Prompt contract** (put this in `api/sentence.js`):

```
System: You convert Indian Sign Language keyword sequences into one short,
natural sentence. ISL order is often SUBJECT-OBJECT-VERB and drops small words.
Keep the meaning; add nothing new. Reply ONLY as JSON:
{"en": "<English sentence>", "ta": "<Tamil sentence in Tamil script>"}
User: ["ME","WATER","WANT"]
Expected: {"en":"I need water.","ta":"எனக்கு தண்ணீர் வேண்டும்."}
```

- Use temperature 0–0.3 and a max of about 100 output tokens.
- Cache results for keyword sequences already seen (a `Map` in memory plus `localStorage`), so repeated demo sentences are instant and use no quota.
- If the JSON doesn't parse, or the timeout is hit, move on to the next option.

### 1.4 Speech (Tamil and English)

| Direction | Primary (free, built in) | Fallback (better Tamil quality) |
|---|---|---|
| **Text → speech** | **Web Speech `speechSynthesis`**, `lang: "ta-IN"` / `"en-IN"` | **Sarvam Bulbul TTS** (Tamil voices, through `api/tts.js`), or Gemini TTS |
| **Speech → text** (reverse mode) | **Web Speech `SpeechRecognition`** (Chrome on Android), `lang: "ta-IN"` | **Sarvam Saaras STT** (handles Tamil and Tanglish), through `api/stt.js` |

- On start, check `speechSynthesis.getVoices()` for a `ta-IN` voice. If there isn't one, use Sarvam TTS automatically, and always show the Tamil caption.
- `SpeechRecognition` isn't available in every browser (Firefox lacks it). Detect support and hide reverse mode, or switch to Sarvam STT.
- Sarvam gives free credits on signup, but they're small, so use it only as a fallback.

### 1.5 Backend: a small API proxy (keeps keys off the phone)

| Need | Use |
|---|---|
| Hosting + HTTPS URL for the demo | **Vercel** (static Vite build + serverless functions in `/api`) |
| Endpoints | `POST /api/sentence` (LLM chain), `POST /api/tts` (Sarvam TTS), `POST /api/stt` (Sarvam STT) |
| Secrets | Vercel environment variables. Locally, use `.env.local` (git-ignored) |
| Local dev | `vercel dev` runs both the Vite app and the `/api` functions |

`.env.example` (commit this file; never commit real keys):
```
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
GROQ_API_KEY=
GROQ_MODEL=llama-3.3-70b-versatile
SARVAM_API_KEY=
SARVAM_CHAT_MODEL=sarvam-105b
LLM_TIMEOUT_MS=2500
```

### 1.6 npm packages

```bash
npm i @mediapipe/tasks-vision @tensorflow/tfjs @tensorflow-models/knn-classifier @google/genai
npm i -D vite @vitejs/plugin-basic-ssl vite-plugin-pwa vitest vercel
```
Groq and Sarvam are called with plain `fetch` from the `/api` functions, so they need no SDK.

### 1.7 Dev tools

- **Claude Code**: builds the app, following this file.
- **Git + GitHub**: commit after every milestone.
- **Chrome DevTools remote debugging** (`chrome://inspect`): debug the app on a real Android phone over USB.
- **Two test phones**, including one budget Android, plus one laptop.

### 1.8 Do tonight (before the hackathon)

Items 5–7 together make up **Phase 0** in section 4. Run Phase 0 in Claude Code tonight, so the day starts with every connection already live.

1. Create the API keys: Google AI Studio, GroqCloud and Sarvam. Test each one once with `curl`.
2. On every test phone, check that `speechSynthesis.getVoices()` includes a Tamil voice. Note which phones don't have one.
3. Choose and freeze the **15 signs** and check each one in the ISLRTC dictionary.
4. Write `phrases.json` for every demo sentence, in English and Tamil.
5. Download `hand_landmarker.task` into `public/models/`.
6. Run `npm create vite@latest` and `npm i` with all the packages above, so the morning starts with a working blank app.
7. Connect the GitHub repo to Vercel and do one test deploy.

---

## 2. Pipeline (architecture)

```
01 CAMERA ─▶ 02 MEDIAPIPE HANDS ─▶ 03 NORMALISE ─▶ 04 CLASSIFY
  webcam       21 pts/hand, 2 hands   wrist-relative     NN + kNN, 15 signs
                                      scale-invariant
                                                            │
07 SPEAK ◀─ 06 BUILD THE SENTENCE ◀─ 05 CONFIRM ◀────────────┘
 Tamil/English    LLM fixes ISL grammar;   hold sign 0.7 s
 voice + captions offline phrase table     so nothing flickers
```

All hand tracking and classification run **in the browser**. The only network calls are to the LLM chain and, if needed, the Sarvam speech fallbacks, all through `/api`. The app must keep working when every one of those calls fails.

---

## 3. Features

### Core (must work first)
1. **Live camera capture.** Front or rear camera on phones, webcam on laptops, via `getUserMedia`.
2. **Hand landmarks.** MediaPipe Hands gives 21 (x, y, z) points per hand, for up to 2 hands.
3. **Normalisation.** Make landmarks relative to the wrist and scale by hand size, so distance from the camera, hand size and skin tone don't affect the result.
4. **Sign classification.** A TF.js neural net combined with a kNN gives a label and a confidence score. Starting vocabulary: **15 ISL signs**, checked against the **ISLRTC dictionary**.
5. **Confirmation.** A sign only counts after it's held steadily for **0.7 s** above a confidence threshold. Show a progress ring while the sign is held.
6. **Keyword buffer.** Confirmed signs build up as chips (for example ME · WATER · WANT), with undo and clear buttons.
7. **Sentence building.** An LLM turns the keywords into a natural sentence in Tamil and English. If the LLM is slow, unavailable or offline, an **offline phrase table** is used instead.
8. **Speech output.** The sentence is spoken in Tamil or English, with **large captions** on screen.

### Extras (only after the core is solid)
9. **Teach a sign in 20 seconds.** Record any new sign **5 times** and it works straight away through kNN, with **no retraining**. This covers home signs and regional variants.
10. **Two-way conversation (reverse mode).** The hearing person speaks Tamil or English, speech-to-text turns it into text, and the app shows the matching **sign cards**.
11. **Context packs.** Ready phrase sets for the **hospital**, **bus stand / station / e-Sevai counter** and **shop**.
12. **SOS.** A **HELP** sign triggers an alert with the user's location. **This is simulated SMS only.**
13. **Learning mode.** Teaches signs back to hearing users, such as classmates and shopkeepers.

### Product principles
- Tamil first, English second.
- Must run smoothly on **budget Android phones**.
- Free for the deaf user.

---

## 4. Build phases, with a gate after each one

### 4.0 The phase gate protocol (Claude Code MUST follow this)

The build happens in **phases 0 to 8**. Work on **one phase at a time**. At the end of every phase:

1. **Run the automated checks** for that phase: `npm test`, `npm run build`, and `curl` against `/api/health` and any endpoint the phase added. Paste the actual output.
2. **Run the live connection check** (`/api/health`, section 4.1) and show the result table.
3. **Give me the manual test steps** to do on my phone or laptop, numbered and short.
4. **Commit**: `git commit -m "Phase N: <name> — passing"`. From Phase 0 onward, also deploy a Vercel preview and give me the URL.
5. **Write a Phase Report** in this format:
   ```
   ## Phase N report: <name>
   Done:          <what was built>
   Auto checks:   <pass/fail for each, with output>
   Live status:   <table from /api/health>
   Manual tests:  <steps for me to try>
   Known issues:  <anything flaky or skipped>
   Commit / URL:  <hash> / <preview URL>
   ```
6. **STOP and ask:** *"Phase N is complete and tested. Shall I proceed to Phase N+1: <name>?"*
7. **Wait for my explicit "yes" / "proceed".** Don't start the next phase, and don't "just set things up" for it, until I answer.

Rules:
- If any test in a phase fails, **fix it within that phase** before asking to proceed. If a fix will take more than 15 minutes, tell me and offer options (fix, simplify or skip).
- If I say **"behind schedule"**, suggest what to cut, using the cut list in section 4.3.
- Never break an earlier phase. Re-run the earlier phases' auto checks at every gate.

### 4.1 Keeping the connections live

Build these in **Phase 0** and keep them working in every phase:

- **`GET /api/health`** makes a tiny real call to each provider and returns:
  ```json
  { "gemini": {"ok": true,  "ms": 420, "model": "gemini-3.5-flash-lite"},
    "groq":   {"ok": true,  "ms": 180, "model": "llama-3.3-70b-versatile"},
    "sarvam": {"ok": true,  "ms": 650},
    "time": "<ISO timestamp>" }
  ```
  It never returns key values, only `ok`, latency, model and an error message.
- An **on-screen status bar** in the app (small, collapsible) shows:
  `Camera ✓ · Hands ✓ · Model ✓ · LLM: Gemini ✓ · Voice ta-IN ✓ · Online ✓`
  Each item is green, amber (using a fallback) or red.
- Every `/api/sentence` response includes **`"source"`** (`gemini` | `groq` | `sarvam` | `phrase-table`), so we always know which path answered.
- `npm run health` is a script that curls the local and deployed `/api/health` and prints the table.

### 4.2 The phases

| Phase | Time | Build | Live test to pass at the gate |
|---|---|---|---|
| **0. Setup and connections** | Tonight | Vite app, HTTPS dev server, `.env.local`, `/api/health`, `/api/sentence` stub, status bar, Vercel deploy | `/api/health` shows **all 3 providers ok**, locally **and** on the Vercel URL. The app opens on a phone over HTTPS. `npm test` and `npm run build` pass |
| **1. Camera + hand landmarks** | 9:00–9:45 | `camera.js`, `hands.js`: camera switch, HandLandmarker in VIDEO mode, skeleton overlay, FPS counter | On a phone: both hands are tracked with a skeleton drawn, **≥ 15 FPS**, the front/rear switch works, and denying the camera shows a friendly message |
| **2. Normalise + record the dataset** | 9:45–10:30 | `normalise.js` + unit tests, `scripts/record.html` (pick a sign, then record N frames), saving to `dataset.json` | Unit tests pass (shift and scale invariance). The dataset has **all 15 signs, ≥ 40 samples each, from both team members** |
| **3. Classify + confirm + speak a word** | 10:30–11:45 | Train the TF.js model in the browser, `classifier.js`, `confirm.js` (0.7 s hold + progress ring), single-word TTS | Each of the 15 signs is recognised. Holding one speaks the word once, with no flicker. A random hand gives **"no sign"**. The status bar shows Model ✓ |
| **4. Sentences + Tamil speech (MVP)** | 11:45–1:00 | Keyword chips with undo and clear, the real `/api/sentence` chain (Gemini → Groq → Sarvam → phrase table), captions, ta-IN/en-IN TTS + Sarvam TTS fallback | **"ME · WATER · WANT" → "I need water." / "எனக்கு தண்ணீர் வேண்டும்"** spoken with captions. **Fallback drill:** blank the Gemini key → `source: groq`. Turn the phone's Wi-Fi off → `source: phrase-table` and it still speaks. Tag `v1-mvp` and deploy |
| **5. Teach a sign** | 1:45–2:15 | `teach.js` with the kNN: name a sign, record 5 samples, use it at once, saved to `localStorage` | A brand-new sign taught on stage works within **20 s** and survives a page reload. The 15 core signs still work |
| **6. Two-way mode** | 2:15–2:45 | `reverse.js`: mic → STT (Web Speech; Sarvam fallback through `/api/stt`) → matching sign cards | Speaking Tamil "தண்ணீர்" shows the WATER card. Unsupported browsers show a clear message or use the fallback |
| **7. Context packs + SOS + learning mode** | 2:45–3:30 | `context-packs.json` UI (hospital, transport, shop), HELP sign → `sos.js` with location and a **clearly labelled simulated** alert, simple learning mode | Switching packs changes the suggested phrases. The HELP sign shows the simulated alert with coordinates. **No real SMS is sent** |
| **8. Freeze + demo hardening** | 3:30–4:00 | Production deploy, PWA cache, demo script, bug fixes only | Full run on the **budget phone** in hall lighting. Airplane-mode run works (phrase table + cached model). `/api/health` is all green on the production URL. Rehearse twice |

### 4.3 Cut list (if behind schedule, cut from the bottom up)

1. Learning mode
2. Context-pack UI (keep the phrases in the phrase table)
3. Sarvam STT fallback (keep Web Speech only)
4. Two-way mode
5. Teach-a-sign (only if Phase 4 is at risk)

**Never cut:** Phases 0–4, the phrase-table fallback, captions, or the "I need water" demo.

---

## 5. Suggested project structure

```
signsetu/
├── index.html
├── src/
│   ├── main.js            # app bootstrap, UI wiring
│   ├── camera.js          # getUserMedia, camera switch
│   ├── hands.js           # MediaPipe Hands setup + landmark stream
│   ├── normalise.js       # wrist-relative, scale-normalised feature vector
│   ├── classifier.js      # TF.js model + kNN, predict(), addExample()
│   ├── confirm.js         # 0.7 s hold logic, confidence threshold
│   ├── sentence.js        # LLM call + offline phrase table fallback
│   ├── speech.js          # TTS / STT wrappers (ta-IN, en-IN)
│   ├── teach.js           # teach-a-sign flow (5 samples)
│   ├── reverse.js         # speech → sign cards
│   ├── sos.js             # HELP sign → simulated alert with location
│   └── data/
│       ├── signs.json         # vocabulary: id, English, Tamil, ISLRTC ref
│       ├── phrases.json       # offline keyword-sequence → sentence table
│       └── context-packs.json # hospital / transport / shop phrase sets
├── public/
│   ├── models/            # hand_landmarker.task (MediaPipe)
│   ├── model/             # exported TF.js sign model (model.json + weights)
│   └── sign-cards/        # our OWN photos/GIFs of each sign, for reverse mode
├── scripts/
│   └── record.html        # landmark recording + in-browser training tool
├── api/                   # Vercel serverless functions (keys live here only)
│   ├── sentence.js        # Gemini → Groq → Sarvam chain, with timeouts
│   ├── tts.js             # Sarvam Bulbul TTS fallback
│   └── stt.js             # Sarvam Saaras STT fallback
├── .env.example           # variable names only; real keys go in .env.local
└── vite.config.js         # basic-ssl + PWA plugins
```

---

## 6. DO's ✅

**Model and accuracy**
- **Do** classify **landmarks, not raw pixels.** This keeps the model small and copes with lighting and skin tone.
- **Do** normalise every landmark frame the same way, both when recording and when predicting.
- **Do** record training data from **several people, both hands, varied lighting and distances**.
- **Do** keep a confidence threshold and an "unknown / no sign" class, so random hand movement isn't read as a sign.
- **Do** smooth predictions over frames and use the 0.7 s hold, so the output never flickers.
- **Do** check every sign against the **ISLRTC dictionary**, so the signs are real ISL.

**Language and speech**
- **Do** send the LLM **only the keyword list** and ask for one short sentence in the target language. Keep the prompt tight and the output short.
- **Do** set a timeout on the LLM call (about 2–3 s) and **fall back to the phrase table** automatically.
- **Do** check `speechSynthesis.getVoices()` for a `ta-IN` voice. If there isn't one, show the Tamil caption clearly and tell the user.
- **Do** always show **large, high-contrast captions** next to the speech. The deaf user needs to see what's being said for them.

**App and UX**
- **Do** design **mobile first**: big touch targets, portrait layout, works one-handed.
- **Do** run inference off the main render path (`requestAnimationFrame` loop, throttle if needed) so the UI stays smooth on budget phones.
- **Do** load the model and MediaPipe assets once, and show a loading state while they load.
- **Do** ask for camera and microphone permission with a clear explanation, and handle denial gracefully.
- **Do** keep each module small and testable. Write a quick unit test for `normalise.js` and the phrase-table lookup.
- **Do** commit working states often during the day (`git commit` after each milestone).

**Privacy and safety**
- **Do** keep all camera processing **on the device**.
- **Do** keep the LLM API key in an environment variable behind the `api/` proxy.
- **Do** label SOS clearly as a **simulation** in the UI.

---

## 7. DON'Ts ❌

- **Don't** build extras before the core "I need water" flow works end to end.
- **Don't** translate word by word. ISL word order isn't English or Tamil word order, which is why the sentence-building step exists.
- **Don't** let the app depend on the LLM. With no network it must still speak a sentence from the phrase table.
- **Don't** upload, store or log **camera video or images** anywhere. Only landmark numbers are used, and they stay on the device.
- **Don't** put API keys in front-end code or commit `.env` files. Add `.env` to `.gitignore`.
- **Don't** send real SMS or contact real emergency services from SOS during the demo. It's simulated.
- **Don't** invent signs or use ASL signs in place of ISL.
- **Don't** retrain the full model for teach-a-sign. New signs go into the kNN only.
- **Don't** add heavy frameworks, large model files or native-app requirements. It must load fast on a budget phone over mobile data.
- **Don't** add features after the **3:30 PM freeze**. Only fix bugs and rehearse.
- **Don't** claim accuracy numbers in the UI or pitch that we haven't measured.
- **Don't** use the old `@mediapipe/hands` package; use `@mediapipe/tasks-vision`.
- **Don't** call Gemini, Groq or Sarvam straight from the browser. Always go through `/api`.
- **Don't** hard-code model IDs. Read them from env variables.
- **Don't** copy ISLRTC or YouTube sign videos into the app. Make the sign cards from our own photos or recordings.
- **Don't** test the camera on a phone over plain `http://`. It won't work, so use HTTPS.

---

## 8. Instructions for Claude Code

- Before writing code, read this whole file. Then say which phase you're starting and list its tasks.
- **Follow the phase gate protocol in section 4.0 exactly.** Finish one phase, test it, report, then **stop and ask before proceeding**. Never chain phases together on your own.
- At the start of a new session, run `git log --oneline -5` and `npm run health`, tell me which phase we're in, and ask before continuing.
- Prefer **small, incremental changes**, each leaving the app runnable.
- After each change, tell me how to test it in the browser, ideally on a phone.
- When unsure about an ISL sign or a Tamil phrase, **ask instead of guessing**.
- Keep vocabulary, phrases and context packs in `src/data/*.json`, not hard-coded in logic.
- Use clear names and short comments. This code will be explained to judges.

## 9. Roadmap (after the hackathon; don't build now)
- Continuous signing with a sequence model.
- Full ISLRTC vocabulary, reviewed by deaf signers.
- Android app with TensorFlow Lite, fully offline.
- More Indian languages beyond Tamil.
