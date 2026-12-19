import { describe, it, expect } from 'vitest';
import { synthesize, validTts } from '../api/tts.js';

const env = { SARVAM_API_KEY: 'k', SARVAM_TTS_MODEL: 'bulbul:v3' };
const okFetch = (seen) => async (url, init) => {
  seen?.push({ url, body: JSON.parse(init.body), headers: init.headers });
  return { ok: true, status: 200, json: async () => ({ audios: [Buffer.from('RIFFfakewav').toString('base64')] }) };
};

describe('/api/tts', () => {
  it('validates text and language', () => {
    expect(validTts({ text: 'வணக்கம்', lang: 'ta-IN' })).toBe(true);
    expect(validTts({ text: '', lang: 'ta-IN' })).toBe(false);
    expect(validTts({ text: 'hi', lang: 'fr-FR' })).toBe(false);
    expect(validTts({ text: 'x'.repeat(301), lang: 'en-IN' })).toBe(false);
  });

  it('returns WAV audio and reads the model from env', async () => {
    const seen = [];
    const r = await synthesize({ text: 'எனக்கு தண்ணீர் வேண்டும்.', lang: 'ta-IN' }, { env, fetchImpl: okFetch(seen) });
    expect(r.status).toBe(200);
    expect(Buffer.from(r.audio).toString().startsWith('RIFF')).toBe(true);
    expect(seen[0].body).toMatchObject({ model: 'bulbul:v3', target_language_code: 'ta-IN' });
  });

  it('says clearly when the key or model is missing', async () => {
    expect((await synthesize({ text: 'hi', lang: 'en-IN' }, { env: {} })).error).toMatch(/SARVAM_API_KEY/);
    expect((await synthesize({ text: 'hi', lang: 'en-IN' }, { env: { SARVAM_API_KEY: 'k' } })).error).toMatch(/SARVAM_TTS_MODEL/);
  });

  it('reports Sarvam errors without leaking the key', async () => {
    const secret = 'sk-secret-123456';
    const bad = async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'invalid key' } }) });
    const r = await synthesize({ text: 'hi', lang: 'en-IN' }, { env: { ...env, SARVAM_API_KEY: secret }, fetchImpl: bad });
    expect(r.status).toBe(502);
    expect(r.error).not.toContain(secret);
    expect(r.error).toMatch(/401/);
  });
});
