// SignSetu app bootstrap. Phase 1: camera + hand landmarks.
import './style.css';
import { render, setStatus, llmStateFromHealth, voiceStateFromVoices } from './status.js';
import { startCamera, hasMultipleCameras, cameraErrorMessage } from './camera.js';
import { createHands, detectHands, drawHands } from './hands.js';
import { createFpsMeter } from './fps.js';

render();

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
  }
  requestAnimationFrame(loop);
}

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

// ---- Test the /api/sentence endpoint ---------------------------------------
async function testSentence() {
  const capTa = document.getElementById('cap-ta');
  const capEn = document.getElementById('cap-en');
  const capSource = document.getElementById('cap-source');
  capSource.textContent = 'asking /api/sentence…';
  try {
    const res = await fetch('/api/sentence', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keywords: ['ME', 'WATER', 'WANT'] }),
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`);
    capTa.textContent = out.ta;
    capEn.textContent = out.en;
    capSource.textContent = `source: ${out.source}`;
  } catch (err) {
    capSource.textContent = `error: ${err.message}`;
  }
}

document.getElementById('btn-test-sentence').addEventListener('click', testSentence);
document.getElementById('btn-recheck').addEventListener('click', checkHealth);

checkVoices();
checkHealth();
