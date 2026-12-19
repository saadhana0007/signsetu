// SignSetu app bootstrap (Phase 0: connections + status bar only).
import './style.css';
import { render, setStatus, llmStateFromHealth, voiceStateFromVoices } from './status.js';

render();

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
