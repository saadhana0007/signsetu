import { describe, it, expect } from 'vitest';
import { transcribe } from '../api/stt.js';

const env = { SARVAM_API_KEY: 'k', SARVAM_STT_MODEL: 'saarika:v2.5' };
const audio = new Uint8Array([1, 2, 3, 4]);

describe('/api/stt', () => {
  it('sends the audio, model and the language (never auto-detect)', async () => {
    let sent;
    const fetchImpl = async (url, init) => {
      sent = init.body;
      return { ok: true, json: async () => ({ transcript: ' தண்ணீர் ', language_code: 'ta-IN' }) };
    };
    const r = await transcribe(audio, { lang: 'ta-IN', contentType: 'audio/webm;codecs=opus' }, { env, fetchImpl });
    expect(r).toEqual({ status: 200, body: { text: 'தண்ணீர்', lang: 'ta-IN', source: 'sarvam' } });
    expect(sent.get('language_code')).toBe('ta-IN');
    expect(sent.get('model')).toBe('saarika:v2.5');
    expect(sent.get('file').name).toBe('speech.webm');
  });

  it('validates language, body and size', async () => {
    expect((await transcribe(audio, { lang: 'unknown' }, { env })).status).toBe(400);
    expect((await transcribe(new Uint8Array(), { lang: 'ta-IN' }, { env })).status).toBe(400);
    expect((await transcribe(new Uint8Array(5 * 1024 * 1024), { lang: 'ta-IN' }, { env })).status).toBe(413);
  });

  it('says clearly when the key or model is missing', async () => {
    expect((await transcribe(audio, { lang: 'ta-IN' }, { env: {} })).body.error).toMatch(/SARVAM_API_KEY/);
    expect((await transcribe(audio, { lang: 'ta-IN' }, { env: { SARVAM_API_KEY: 'k' } })).body.error).toMatch(/SARVAM_STT_MODEL/);
  });

  it('reports Sarvam errors', async () => {
    const fetchImpl = async () => ({ ok: false, status: 429, json: async () => ({ error: { message: 'rate limited' } }) });
    const r = await transcribe(audio, { lang: 'en-IN' }, { env, fetchImpl });
    expect(r.status).toBe(502);
    expect(r.body.error).toMatch(/429/);
  });
});
