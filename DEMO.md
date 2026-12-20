# SignSetu — demo script (HackHer · CODE-AI 7 · 20 Dec 2026)

**One line:** SignSetu turns Indian Sign Language into spoken Tamil and English, from any phone camera, in the browser, with nothing to install.

**The test that must always work:** sign **ME · WATER · WANT** → the phone says **"எனக்கு தண்ணீர் வேண்டும்" / "I need water."**

---

## 1. Before you go on stage (10 minutes)

On the **demo phone** (and a backup laptop):

1. Open the production URL **once with internet**. Wait about 20 s: the app, the sign model and the hand model (about 22 MB) are saved on the phone for offline use.
2. Chrome menu → **Add to Home screen**. Open SignSetu from the home-screen icon from now on.
3. Tap **Status**: everything should be green, except Voice can be amber (see 4).
4. **Voice:** if Voice is amber ("No Tamil voice"), Tamil sentences use the Sarvam voice (needs internet). Install a Tamil voice for offline speech: Settings → Google → Text-to-speech → Install voice data → Tamil.
5. **Light:** face a window or light; avoid a bright light behind the signer. Plain background if possible.
6. Allow **camera**, **microphone** and **location** once, so no permission pop-ups appear mid-demo.
7. Volume up. Silent mode off.
8. Test once: ME · WATER · WANT → Speak.
9. Clear the chips, close the Teach and Learn panels, choose the 🏥 hospital pack.

---

## 2. The 3-minute demo

| Time | Who | What to do | What to say |
|---|---|---|---|
| 0:00 | Speaker | Show the phone | "At a hospital counter or a bus stand, most people can't understand Indian Sign Language. SignSetu is a bridge: the camera reads ISL, the phone speaks Tamil." (If you quote how many deaf people there are in India, use a source you've checked, e.g. Census 2011, and say which.) |
| 0:20 | Signer | Tap **Start camera**, show the hand skeleton | "Only hand landmarks, 21 points per hand, are used. Video never leaves the phone." |
| 0:35 | Signer | Sign **ME**, **WATER**, **WANT** (hold each until the ring turns green) | "A sign counts only after it's held for 0.7 seconds, so nothing flickers." |
| 0:55 | Signer | Tap **🔊 பேசு · Speak** | (phone says) **"எனக்கு தண்ணீர் வேண்டும்"** — "ISL word order is different from Tamil, so an AI turns the signs into a proper sentence." |
| 1:15 | Speaker | Point at the small line under the caption ("→ Gemini") | "If Gemini fails it falls back to Groq, then Sarvam, then an offline phrase table. It always speaks." |
| 1:30 | Judge / speaker | In **👂 Listen**, tap the mic and say **"மருத்துவர் எங்கே?"** | "Two-way: the hearing person speaks Tamil, the deaf person sees the words and the sign cards." |
| 1:55 | Signer | Open **✋ Teach a new sign**, type a word, 5 takes (about 10 s), then sign it | "Any home sign or regional variant can be taught in 10 seconds, no retraining. It even works for a new person's own way of signing." |
| 2:25 | Signer | Sign **HELP** | "HELP starts an SOS with the location. In this demo it is a simulation: no SMS is sent." Tap **Cancel**. |
| 2:40 | Speaker | Turn on **airplane mode**, tap a hospital phrase, sign ME · WATER · WANT → Speak | "And it still works with no internet." |
| 2:55 | Speaker | — | "SignSetu: free for the deaf user, runs on a budget phone, Tamil first." |

---

## 3. If something goes wrong

| Problem | Do this |
|---|---|
| Hall Wi-Fi is down | Keep going: signing, sentences (phrase table) and the hospital/bus/shop phrases work offline. Two-way mode needs internet: switch to mobile data or skip it. |
| WANT / HELP / DOCTOR / PAIN / MEDICINE not recognised | These are two-hand signs: keep **both hands** inside the camera picture (the counter must say "2 hands"). Sit a little further from a laptop camera. |
| A sign isn't recognised | Move closer to the light, hold the hand steady in the middle of the screen. The counter (top left of the camera) shows what the model sees. Or tap the matching phrase in the pack: it speaks at once. |
| A judge's signs aren't recognised | Expected (we tested: the model is trained on two signers). Show **Teach a sign**: they teach their own WATER in 10 s and it works. |
| No sound | Volume / silent mode. The caption is always shown, read it out. |
| Sentence AI is slow | It moves to the next provider after 2.5 s; the phrase table answers instantly for the demo sentences. |
| Camera won't start | Check the site permission (lock icon → Camera → Allow). Must be the https:// URL. |
| SOS opens by accident | Tap **Cancel · ரத்து** (5 s countdown). Untick "HELP sign starts an SOS" for the rest of the demo. |
| Phone dies | Backup laptop, same URL, same steps. |

---

## 4. Numbers you can say (all measured — don't claim anything else)

- **Recognising a sign:** about 0.2 ms per prediction on the phone/laptop CPU; the hold-to-confirm is 0.7 s.
- **Random hand shapes:** 0 of 500 accepted as a sign (with our "unknown hand" check; 218 of 500 without it).
- **Accuracy:** for a person the model has *never seen*, 71–80% of frames classified correctly. That's why teach-a-sign exists. (Don't quote the 100% random-split figure: it is inflated.)
- **Teach a sign:** about 10 seconds; a taught sign re-signed with the hand tilted 15° is still recognised (100% in our test), and 0 of 1,280 core-sign frames were taken over by a taught sign.
- **Sentence:** 0.4–0.9 s with Gemini; offline phrase table instantly (19 sentences).
- **Two-way:** Sarvam speech-to-text 0.15–0.4 s; the language is always sent (auto-detect heard Tamil "தண்ணீர்" as Telugu).
- **Offline:** after one online visit, the app and both models (about 22 MB) are cached on the phone.

---

## 5. Rehearsal checklist (do it twice)

| # | Check | Run 1 | Run 2 |
|---|---|---|---|
| 1 | Production `/api/health`: Gemini ✓ Groq ✓ Sarvam ✓ (`npm run health`) | ☐ | ☐ |
| 2 | Demo phone: opens from home screen, Status green | ☐ | ☐ |
| 3 | ME · WATER · WANT → "எனக்கு தண்ணீர் வேண்டும்" spoken + captions | ☐ | ☐ |
| 4 | Each of the 15 signs recognised (both signers) | ☐ | ☐ |
| 5 | Random hand waving → "no sign" | ☐ | ☐ |
| 6 | Listen: "தண்ணீர்" → WATER card | ☐ | ☐ |
| 7 | Teach a sign in under 20 s, works after reload | ☐ | ☐ |
| 8 | HELP → SOS simulation with coordinates → Cancel works | ☐ | ☐ |
| 9 | Airplane mode: app opens, ME · WATER · WANT → spoken from phrase table | ☐ | ☐ |
| 10 | Whole demo inside 3 minutes | ☐ | ☐ |

---

## 6. Deploying (Vercel)

1. Vercel project → Settings → Environment Variables. Add (Production and Preview), values from your `.env`:
   `GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, `GROQ_MODEL`, `SARVAM_API_KEY`, `SARVAM_CHAT_MODEL`, `SARVAM_TTS_MODEL`, `SARVAM_STT_MODEL`, `LLM_TIMEOUT_MS` (and optionally `SARVAM_TTS_SPEAKER`).
2. Deploy: `npx vercel deploy --prod` (or re-enable git deploys in `vercel.json`).
3. Check: `npm run health` (it reads `DEPLOY_URL` from `.env`) shows all three providers ✓ on the production URL.
