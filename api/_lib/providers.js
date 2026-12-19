// LLM provider clients. Server-side only: keys come from env vars, never the browser.
// Files under api/_lib are helpers; Vercel does not turn them into endpoints.
import { GoogleGenAI } from '@google/genai';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const SARVAM_URL = 'https://api.sarvam.ai/v1/chat/completions';

/** Read config from env each call, so key changes need no code change. */
export function getConfig(env = process.env) {
  return {
    timeoutMs: Number(env.LLM_TIMEOUT_MS) || 2500,
    gemini: { key: env.GEMINI_API_KEY, model: env.GEMINI_MODEL },
    groq: { key: env.GROQ_API_KEY, model: env.GROQ_MODEL },
    sarvam: { key: env.SARVAM_API_KEY, model: env.SARVAM_CHAT_MODEL },
  };
}

/** Reject if the promise takes longer than ms. */
export function withTimeout(promise, ms, label = 'request') {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Throw a clear error when a key or model ID is missing from env. */
function requireConfig(name, cfg) {
  const prefix = name.toUpperCase();
  if (!cfg.key) throw new Error(`missing ${prefix}_API_KEY`);
  if (!cfg.model) throw new Error(`missing ${prefix === 'SARVAM' ? 'SARVAM_CHAT_MODEL' : prefix + '_MODEL'}`);
}

/** Make an HTTP error message short and free of anything secret. */
async function httpError(res) {
  let detail = '';
  try {
    const body = await res.json();
    detail = body?.error?.message || body?.message || '';
  } catch {
    /* body was not JSON */
  }
  return new Error(`HTTP ${res.status}${detail ? ': ' + String(detail).slice(0, 160) : ''}`);
}

// ---- Gemini (Google AI Studio) -------------------------------------------
export async function callGemini({ system, user, maxTokens = 100, json = false, temperature = 0.2 }, cfg, timeoutMs) {
  requireConfig('gemini', cfg);
  const ai = new GoogleGenAI({ apiKey: cfg.key });
  const controller = new AbortController();
  const req = ai.models.generateContent({
    model: cfg.model,
    contents: user,
    config: {
      systemInstruction: system,
      temperature,
      maxOutputTokens: maxTokens,
      abortSignal: controller.signal,
      ...(json ? { responseMimeType: 'application/json' } : {}),
    },
  });
  try {
    const res = await withTimeout(req, timeoutMs, 'gemini');
    return res.text ?? '';
  } catch (err) {
    controller.abort();
    // The SDK puts the whole JSON error in the message; keep it short.
    throw new Error(String(err.message || err).slice(0, 200));
  }
}

// ---- OpenAI-compatible chat (Groq and Sarvam share this shape) ------------
async function callChat(url, headers, { system, user, maxTokens = 100, json = false, temperature = 0.2 }, model, timeoutMs, label, extra = {}) {
  const controller = new AbortController();
  const req = fetch(url, {
    method: 'POST',
    signal: controller.signal,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({
      model,
      temperature,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      ...(json ? { response_format: { type: 'json_object' } } : {}),
      ...extra,
    }),
  }).then(async (res) => {
    if (!res.ok) throw await httpError(res);
    const body = await res.json();
    return body?.choices?.[0]?.message?.content ?? '';
  });
  try {
    return await withTimeout(req, timeoutMs, label);
  } catch (err) {
    controller.abort();
    throw err;
  }
}

export function callGroq(prompt, cfg, timeoutMs) {
  requireConfig('groq', cfg);
  // gpt-oss models "think" before answering and that thinking counts toward
  // max_tokens: keep thinking low and leave room for it (measured: 0.4-0.7 s).
  const reasoning = /gpt-oss/.test(cfg.model);
  return callChat(
    GROQ_URL,
    { Authorization: `Bearer ${cfg.key}` },
    reasoning ? { ...prompt, maxTokens: (prompt.maxTokens ?? 100) + 500 } : prompt,
    cfg.model,
    timeoutMs,
    'groq',
    reasoning ? { reasoning_effort: 'low' } : {},
  );
}

export async function callSarvam(prompt, cfg, timeoutMs) {
  requireConfig('sarvam', cfg);
  // Sarvam's JSON mode support varies by model, so we ask for JSON in the prompt only.
  // reasoning_effort: null turns its thinking off (measured: ~0.2 s instead of ~1.8 s).
  const text = await callChat(
    SARVAM_URL,
    { 'api-subscription-key': cfg.key },
    { ...prompt, json: false },
    cfg.model,
    timeoutMs,
    'sarvam',
    { reasoning_effort: null },
  );
  return text.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
}

export const PROVIDERS = {
  gemini: callGemini,
  groq: callGroq,
  sarvam: callSarvam,
};
