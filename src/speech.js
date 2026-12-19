// Text to speech. Tamil first:
//   1. the device's own voice for the chosen language (free, offline)
//   2. Sarvam Bulbul through /api/tts (online; for phones without a Tamil voice)
//   3. the other language on the device, so something is always said
// Captions are always shown, whatever happens to the audio.

const hasSpeech = typeof window !== 'undefined' && 'speechSynthesis' in window;
let voices = [];
function refreshVoices() {
  voices = hasSpeech ? speechSynthesis.getVoices() : [];
}
if (hasSpeech) {
  refreshVoices();
  speechSynthesis.addEventListener('voiceschanged', refreshVoices);
}

export function findVoice(list, lang) {
  // Android sometimes reports "ta_IN" instead of "ta-IN".
  const norm = (l) => String(l || '').toLowerCase().replace('_', '-');
  const want = norm(lang);
  return (
    list.find((v) => norm(v.lang) === want) ||
    list.find((v) => norm(v.lang).split('-')[0] === want.split('-')[0]) ||
    null
  );
}

export const hasDeviceVoice = (lang) => Boolean(findVoice(voices, lang));

/** For single words: choose the device voice. Tamil if possible (or English if preferred). */
export function chooseSpeech({ ta, en }, list, prefer = 'ta') {
  const order = prefer === 'en' ? [['en-IN', en], ['ta-IN', ta]] : [['ta-IN', ta], ['en-IN', en]];
  for (const [lang, text] of order) {
    if (!text) continue;
    const voice = findVoice(list, lang);
    if (voice) return { text, lang, voice };
  }
  return en ? { text: en, lang: 'en-IN', voice: null } : null;
}

let currentAudio = null;
function stopAll() {
  if (hasSpeech) speechSynthesis.cancel(); // never queue up old words
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }
}

function speakDevice(text, lang, voice) {
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  if (voice) u.voice = voice;
  u.rate = 0.95;
  speechSynthesis.speak(u);
}

/** Speak a single word on the device (quick feedback while signing). */
export function speak({ ta, en }, prefer = 'ta') {
  if (!hasSpeech) return null;
  const choice = chooseSpeech({ ta, en }, voices, prefer);
  if (!choice) return null;
  stopAll();
  speakDevice(choice.text, choice.lang, choice.voice);
  return choice.lang;
}

// Sarvam audio is cached per sentence, so a repeated demo sentence costs no credits.
const ttsCache = new Map();
async function speakSarvam(text, lang) {
  const key = `${lang}|${text}`;
  try {
    let url = ttsCache.get(key);
    if (!url) {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, lang }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return false;
      url = URL.createObjectURL(await res.blob());
      ttsCache.set(key, url);
    }
    stopAll();
    currentAudio = new Audio(url);
    await currentAudio.play();
    return true;
  } catch {
    return false;
  }
}

/**
 * Speak a sentence. Returns { lang, via: 'device' | 'sarvam' | null }.
 * prefer: 'ta' (default, Tamil first) or 'en'.
 */
export async function speakSentence({ ta, en }, prefer = 'ta') {
  stopAll();
  const order = prefer === 'en' ? [['en-IN', en], ['ta-IN', ta]] : [['ta-IN', ta], ['en-IN', en]];
  for (const [lang, text] of order) {
    if (!text) continue;
    const voice = findVoice(voices, lang);
    if (voice && hasSpeech) {
      speakDevice(text, lang, voice);
      return { lang, via: 'device' };
    }
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (online && (await speakSarvam(text, lang))) return { lang, via: 'sarvam' };
  }
  return { lang: null, via: null };
}
