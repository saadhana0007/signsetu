// POST /api/stt?lang=ta-IN   body: the recorded audio (audio/webm, audio/wav, ...)
// -> {"text": "தண்ணீர்", "lang": "ta-IN", "source": "sarvam"}
// Sarvam speech-to-text, used when the browser has no built-in speech recognition.
// The language is always sent: on auto-detect, a single Tamil word was heard as Telugu/Hindi.
import { withTimeout } from './_lib/providers.js';

const SARVAM_STT_URL = 'https://api.sarvam.ai/speech-to-text';
const LANGS = new Set(['ta-IN', 'en-IN']);
const MAX_BYTES = 4 * 1024 * 1024; // about 2 minutes of opus; Vercel's body limit is 4.5 MB
const STT_TIMEOUT_MS = 10000;

/** Returns { status, body }. fetchImpl is swappable for tests. */
export async function transcribe(audio, { lang, contentType = 'audio/webm' }, { env = process.env, fetchImpl = fetch } = {}) {
  if (!LANGS.has(lang)) return { status: 400, body: { error: 'Add ?lang=ta-IN or ?lang=en-IN.' } };
  if (!audio || !audio.byteLength) return { status: 400, body: { error: 'Send the recorded audio as the request body.' } };
  if (audio.byteLength > MAX_BYTES) return { status: 413, body: { error: 'Recording too long: keep it under about a minute.' } };
  if (!env.SARVAM_API_KEY) return { status: 503, body: { error: 'missing SARVAM_API_KEY' } };
  if (!env.SARVAM_STT_MODEL) return { status: 503, body: { error: 'missing SARVAM_STT_MODEL' } };

  const type = contentType.split(';')[0].trim() || 'audio/webm';
  const ext = { 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg' }[type] || 'webm';
  const form = new FormData();
  form.append('file', new Blob([audio], { type }), `speech.${ext}`);
  form.append('model', env.SARVAM_STT_MODEL);
  form.append('language_code', lang);

  const controller = new AbortController();
  try {
    const res = await withTimeout(
      fetchImpl(SARVAM_STT_URL, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'api-subscription-key': env.SARVAM_API_KEY },
        body: form,
      }),
      STT_TIMEOUT_MS,
      'sarvam stt',
    );
    const out = await res.json().catch(() => ({}));
    if (!res.ok) return { status: 502, body: { error: `Sarvam STT HTTP ${res.status}: ${String(out?.error?.message || '').slice(0, 160)}` } };
    return { status: 200, body: { text: String(out.transcript || '').trim(), lang, source: 'sarvam' } };
  } catch (err) {
    controller.abort();
    return { status: 504, body: { error: String(err.message || err) } };
  }
}

export async function POST(request) {
  const url = new URL(request.url);
  const audio = new Uint8Array(await request.arrayBuffer());
  const { status, body } = await transcribe(audio, {
    lang: url.searchParams.get('lang'),
    contentType: request.headers.get('content-type') || 'audio/webm',
  });
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}
