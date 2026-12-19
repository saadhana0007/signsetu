// POST /api/tts  body: {"text": "எனக்கு தண்ணீர் வேண்டும்.", "lang": "ta-IN"}
// -> audio/wav. Sarvam Bulbul text-to-speech, used when the phone has no Tamil voice.
// The key stays on the server; the browser only ever sees the audio.
import { withTimeout } from './_lib/providers.js';

const SARVAM_TTS_URL = 'https://api.sarvam.ai/text-to-speech';
const LANGS = new Set(['ta-IN', 'en-IN']);
const TTS_TIMEOUT_MS = 8000;

export function validTts(body) {
  return (
    body &&
    typeof body.text === 'string' &&
    body.text.trim().length > 0 &&
    body.text.length <= 300 &&
    LANGS.has(body.lang)
  );
}

/** Returns { status, audio?: Uint8Array, error? }. fetchImpl is swappable for tests. */
export async function synthesize(body, { env = process.env, fetchImpl = fetch } = {}) {
  if (!validTts(body)) return { status: 400, error: 'Send {"text": "...", "lang": "ta-IN" | "en-IN"} (max 300 characters).' };
  if (!env.SARVAM_API_KEY) return { status: 503, error: 'missing SARVAM_API_KEY' };
  if (!env.SARVAM_TTS_MODEL) return { status: 503, error: 'missing SARVAM_TTS_MODEL' };

  const controller = new AbortController();
  try {
    const res = await withTimeout(
      fetchImpl(SARVAM_TTS_URL, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'api-subscription-key': env.SARVAM_API_KEY },
        body: JSON.stringify({
          text: body.text.trim(),
          target_language_code: body.lang,
          model: env.SARVAM_TTS_MODEL,
          ...(env.SARVAM_TTS_SPEAKER ? { speaker: env.SARVAM_TTS_SPEAKER } : {}),
        }),
      }),
      TTS_TIMEOUT_MS,
      'sarvam tts',
    );
    const out = await res.json().catch(() => ({}));
    if (!res.ok) return { status: 502, error: `Sarvam TTS HTTP ${res.status}: ${String(out?.error?.message || '').slice(0, 160)}` };
    const b64 = out?.audios?.[0];
    if (!b64) return { status: 502, error: 'Sarvam TTS returned no audio' };
    return { status: 200, audio: Uint8Array.from(Buffer.from(b64, 'base64')) };
  } catch (err) {
    controller.abort();
    return { status: 504, error: String(err.message || err) };
  }
}

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Body must be JSON.' }, { status: 400 });
  }
  const result = await synthesize(body);
  if (result.status !== 200) return Response.json({ error: result.error }, { status: result.status });
  return new Response(result.audio, { headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' } });
}
