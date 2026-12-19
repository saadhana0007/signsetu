// Status bar: Camera · Hands · Model · LLM · Voice ta-IN · Online
// Each chip is "ok" (green), "warn" (amber: a fallback is in use),
// "bad" (red) or "todo" (grey: arrives in a later phase).

const ICON = { ok: '✓', warn: '!', bad: '✗', todo: '…' };

export const status = {
  camera: { label: 'Camera', state: 'todo', detail: 'tap Start camera' },
  hands: { label: 'Hands', state: 'todo', detail: 'loading model…' },
  model: { label: 'Model', state: 'todo', detail: 'Phase 3' },
  llm: { label: 'LLM', state: 'todo', detail: 'checking…' },
  voice: { label: 'Voice ta-IN', state: 'todo', detail: 'checking…' },
  online: { label: 'Online', state: 'todo', detail: 'checking…' },
};

export function setStatus(key, state, detail) {
  Object.assign(status[key], { state, detail });
  render();
}

export function render() {
  const chips = document.getElementById('status-chips');
  const detail = document.getElementById('status-detail');
  if (!chips) return;
  chips.innerHTML = Object.values(status)
    .map(
      (s) =>
        `<li class="chip ${s.state}" title="${escapeHtml(s.detail)}">${escapeHtml(s.label)} ${ICON[s.state]}</li>`,
    )
    .join('');
  detail.innerHTML = Object.values(status)
    .map((s) => `<div><b>${escapeHtml(s.label)}:</b> ${escapeHtml(s.detail)}</div>`)
    .join('');
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** LLM chip from /api/health: Gemini is primary; Groq/Sarvam are fallbacks. */
export function llmStateFromHealth(health) {
  if (health?.gemini?.ok) return { state: 'ok', detail: `Gemini (${health.gemini.ms} ms)` };
  for (const name of ['groq', 'sarvam']) {
    if (health?.[name]?.ok) return { state: 'warn', detail: `fallback: ${name} (${health[name].ms} ms)` };
  }
  return { state: 'warn', detail: 'no LLM reachable — using offline phrase table' };
}

/** Voice chip: green with a Tamil voice, amber with only English-India, red with neither. */
export function voiceStateFromVoices(voices) {
  const ta = voices.find((v) => v.lang?.toLowerCase().startsWith('ta'));
  if (ta) return { state: 'ok', detail: `Tamil voice: ${ta.name}` };
  const en = voices.find((v) => v.lang?.toLowerCase() === 'en-in');
  if (en) return { state: 'warn', detail: `No Tamil voice on this device: sentences use Sarvam Tamil voice (online) and captions. English: ${en.name}` };
  if (voices.length) return { state: 'warn', detail: 'No Tamil or Indian-English voice on this device: sentences use Sarvam voice (online) and captions' };
  return { state: 'bad', detail: 'No Tamil or Indian-English voice on this device' };
}
