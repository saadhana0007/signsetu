// SignSetu app bootstrap.
// Phase 1: camera + hand landmarks. Phase 3: classify, hold to confirm, speak the word.
// Phase 4: keyword chips -> sentence (Gemini/Groq/Sarvam/phrase table) -> Tamil speech.
import './style.css';
import { render, setStatus, llmStateFromHealth, voiceStateFromVoices } from './status.js';
import { startCamera, hasMultipleCameras, cameraErrorMessage } from './camera.js';
import { createHands, detectHands, drawHands } from './hands.js';
import { createFpsMeter } from './fps.js';
import { normaliseFrame, handsFromResult } from './normalise.js';
import { loadClassifier, classify } from './classifier.js';
import { createConfirmer } from './confirm.js';
import { speak, speakSentence } from './speech.js';
import { createKeywordBuffer } from './keywords.js';
import { getSentence } from './sentence.js';
import vocab from './data/signs.json';

render();

// ---- Sign model ------------------------------------------------------------
const signInfo = Object.fromEntries(vocab.signs.map((s) => [s.id, s]));
let classifier = null;
const confirmer = createConfirmer();
setStatus('model', 'todo', 'loading…');
loadClassifier()
  .then((c) => {
    classifier = c;
    confirmer.config.noSign = c.noSign;
    setStatus('model', 'ok', `${c.labels.length - 1} signs + no-sign`);
  })
  .catch((err) => {
    console.error(err);
    setStatus('model', 'bad', `sign model failed to load: ${err.message}`);
  });

// ---- Camera + hand tracking ------------------------------------------------
const stage = document.getElementById('stage');
const video = document.getElementById('video');
const overlay = document.getElementById('overlay');
const ctx = overlay.getContext('2d');
const note = document.getElementById('stage-note');
const hud = document.getElementById('hud');
const fpsEl = document.getElementById('fps');
const handCountEl = document.getElementById('hand-count');
const btnCamera = document.getElementById('btn-camera');
const btnSwitch = document.getElementById('btn-switch');

let facing = 'user';
let hands = null; // { landmarker, delegate } once loaded
let lastVideoTime = -1;
let lastHandCount = -1;
const fps = createFpsMeter();

// Start loading the hand model straight away, while the user reads the camera note.
setStatus('hands', 'todo', 'loading model…');
const handsReady = createHands()
  .then((h) => {
    hands = h;
    setStatus('hands', h.delegate === 'GPU' ? 'ok' : 'warn', `ready (${h.delegate})`);
  })
  .catch((err) => {
    console.error(err);
    setStatus('hands', 'bad', `model failed to load: ${err.message}`);
  });

function showNote(message, isError) {
  note.hidden = false;
  note.classList.toggle('error', Boolean(isError));
  note.querySelector('p').textContent = message;
}

async function openCamera() {
  btnCamera.disabled = true;
  btnCamera.textContent = 'Starting…';
  try {
    const cam = await startCamera(video, facing);
    stage.classList.toggle('mirrored', facing === 'user'); // selfie view feels natural
    note.hidden = true;
    hud.hidden = false;
    btnSwitch.hidden = !(await hasMultipleCameras());
    setStatus('camera', 'ok', `${facing === 'user' ? 'front' : 'rear'}: ${cam.label}`);
    requestAnimationFrame(loop);
  } catch (err) {
    console.error(err);
    showNote(cameraErrorMessage(err), true);
    setStatus('camera', 'bad', cameraErrorMessage(err));
  } finally {
    btnCamera.disabled = false;
    btnCamera.textContent = 'Start camera';
  }
}

/** One frame: detect hands only when the video has a new frame, then draw. */
function loop() {
  if (!video.srcObject) return;
  if (hands && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    if (overlay.width !== video.videoWidth) {
      overlay.width = video.videoWidth;
      overlay.height = video.videoHeight;
    }
    const now = performance.now();
    const result = detectHands(hands.landmarker, video, now);
    drawHands(ctx, result);
    fps.tick(now);
    updateHud(result.landmarks.length);
    recognise(result, now);
  }
  requestAnimationFrame(loop);
}

// ---- Recognise -> hold -> confirm -> speak ---------------------------------
const holdEl = document.getElementById('hold');
const holdFill = document.getElementById('hold-fill');
const liveSign = document.getElementById('live-sign');
const RING = 276.5;

function recognise(result, now) {
  if (!classifier) return;
  let prediction = null;
  if (result.landmarks.length) {
    const features = normaliseFrame(handsFromResult(result), video.videoWidth / video.videoHeight);
    prediction = classify(classifier, features);
  }
  // Testing aid: what the model sees right now ("?" = rejected as an unknown hand shape).
  liveSign.textContent = !prediction
    ? 'no sign'
    : prediction.gated
      ? `no sign (${prediction.raw}?)`
      : prediction.label === classifier.noSign
        ? 'no sign'
        : `${prediction.label} ${(prediction.confidence * 100).toFixed(0)}%`;

  const state = confirmer.update(prediction, now);
  if (state.label) {
    const info = signInfo[state.label] || {};
    holdEl.hidden = false;
    holdEl.classList.toggle('done', state.progress >= 1);
    holdFill.style.strokeDashoffset = String(RING * (1 - state.progress));
    document.getElementById('hold-ta').textContent = info.ta || state.label;
    document.getElementById('hold-en').textContent = info.en || '';
  } else {
    holdEl.hidden = true;
  }
  if (state.confirmed) onConfirmed(state.confirmed);
}

/** A sign was held for 0.7 s: add it as a chip and say the word once (device voice only: instant). */
function onConfirmed(label) {
  const info = signInfo[label] || { en: label, ta: '' };
  if (!keywords.add(label)) {
    showCaption({ ta: '', en: 'Too many words: tap Speak or Clear' }, '');
    return;
  }
  speak({ ta: info.ta, en: info.en }, voicePref());
}

// ---- Keyword chips -> sentence -> speech ----------------------------------
const capBox = document.querySelector('.captions');
const chipsEl = document.getElementById('kw-chips');
const btnUndo = document.getElementById('btn-undo');
const btnClear = document.getElementById('btn-clear');
const btnSpeak = document.getElementById('btn-speak');
const voiceLang = document.getElementById('voice-lang');
const voicePref = () => voiceLang.value;

const keywords = createKeywordBuffer(renderChips);
let lastCount = 0;
function renderChips(words) {
  chipsEl.replaceChildren(
    ...words.map((w, i) => {
      const info = signInfo[w] || {};
      const li = document.createElement('li');
      li.className = 'kw-chip' + (i === words.length - 1 && words.length > lastCount ? ' new' : '');
      const ta = Object.assign(document.createElement('span'), { className: 'ta', lang: 'ta', textContent: info.ta || w });
      const en = Object.assign(document.createElement('span'), { className: 'en', textContent: w });
      li.append(ta, en);
      return li;
    }),
  );
  lastCount = words.length;
  document.getElementById('kw-empty').hidden = words.length > 0;
  btnUndo.disabled = btnClear.disabled = btnSpeak.disabled = words.length === 0;
}

function showCaption({ ta, en }, source) {
  document.getElementById('cap-ta').textContent = ta || '—';
  document.getElementById('cap-en').textContent = en || '—';
  document.getElementById('cap-source').textContent = source;
  capBox.classList.remove('flash');
  void capBox.offsetWidth; // restart the flash animation
  capBox.classList.add('flash');
}

const SOURCE_LABEL = {
  gemini: 'Gemini',
  groq: 'Groq (backup)',
  sarvam: 'Sarvam (backup)',
  'phrase-table': 'offline phrase table',
  words: 'signed words only (no sentence available)',
};

/** Speak button: build the sentence, show it, say it. Captions always appear, even if audio fails. */
async function speakKeywords() {
  const words = keywords.words;
  if (!words.length) return;
  btnSpeak.disabled = true;
  btnSpeak.classList.add('busy');
  btnSpeak.textContent = '… யோசிக்கிறது';
  try {
    const sentence = await getSentence(words);
    const where = `${words.join(' · ')} → ${SOURCE_LABEL[sentence.source] || sentence.source}${sentence.cached ? ' (cached)' : ''}`;
    showCaption(sentence, where);
    const spoken = await speakSentence(sentence, voicePref());
    const how = spoken.via === 'device' ? `device ${spoken.lang} voice` : spoken.via === 'sarvam' ? `Sarvam ${spoken.lang} voice` : 'no voice available — read the caption';
    document.getElementById('cap-source').textContent = `${where} · ${how}`;
    keywords.clear(); // ready for the next sentence
  } finally {
    btnSpeak.classList.remove('busy');
    btnSpeak.textContent = '🔊 பேசு · Speak';
    btnSpeak.disabled = keywords.words.length === 0;
  }
}

// Dev-only testing hook (stripped from production builds): in the browser console,
// signsetu.sign('ME') acts exactly as if ME had been held for 0.7 s.
if (import.meta.env.DEV) window.signsetu = { sign: onConfirmed, keywords };

btnUndo.addEventListener('click', () => keywords.undo());
btnClear.addEventListener('click', () => keywords.clear());
btnSpeak.addEventListener('click', speakKeywords);
voiceLang.addEventListener('change', () => localStorage.setItem('signsetu.voice', voiceLang.value));
voiceLang.value = localStorage.getItem('signsetu.voice') || 'ta';

let lastHudUpdate = 0;
function updateHud(count) {
  const now = performance.now();
  if (count !== lastHandCount || now - lastHudUpdate > 250) {
    fpsEl.textContent = `${fps.fps} FPS`;
    handCountEl.textContent = `${count} ${count === 1 ? 'hand' : 'hands'}`;
    lastHandCount = count;
    lastHudUpdate = now;
  }
}

btnCamera.addEventListener('click', openCamera);
btnSwitch.addEventListener('click', async () => {
  facing = facing === 'user' ? 'environment' : 'user';
  lastVideoTime = -1;
  await handsReady;
  openCamera();
});

// ---- Online / offline ------------------------------------------------------
function updateOnline() {
  setStatus('online', navigator.onLine ? 'ok' : 'bad', navigator.onLine ? 'online' : 'offline');
}
window.addEventListener('online', updateOnline);
window.addEventListener('offline', updateOnline);
updateOnline();

// ---- LLM connections (through our /api proxy; keys never reach the phone) ----
async function checkHealth() {
  setStatus('llm', 'todo', 'checking…');
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const health = await res.json();
    const { state, detail } = llmStateFromHealth(health);
    setStatus('llm', state, detail);
    console.table(health);
  } catch (err) {
    setStatus('llm', 'warn', `/api unreachable (${err.message}) — offline phrase table only`);
  }
}

// ---- Voices (Chrome loads them asynchronously) -----------------------------
function checkVoices() {
  if (!('speechSynthesis' in window)) {
    setStatus('voice', 'bad', 'This browser has no speech synthesis');
    return;
  }
  const update = () => {
    const voices = speechSynthesis.getVoices();
    if (voices.length) {
      const { state, detail } = voiceStateFromVoices(voices);
      setStatus('voice', state, detail);
    }
  };
  update();
  speechSynthesis.addEventListener('voiceschanged', update);
  // Some browsers never fire voiceschanged when they have no voices at all.
  setTimeout(() => {
    if (!speechSynthesis.getVoices().length) setStatus('voice', 'bad', 'No voices found on this device');
  }, 3000);
}

document.getElementById('btn-recheck').addEventListener('click', checkHealth);

checkVoices();
checkHealth();
