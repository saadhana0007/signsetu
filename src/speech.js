// Text to speech with the browser's built-in voices (ta-IN first, then en-IN).
// The Sarvam TTS fallback for phones without a Tamil voice comes in Phase 4.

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

/** Choose what to say: Tamil if this device has a Tamil voice, otherwise English. */
export function chooseSpeech({ ta, en }, list) {
  const taVoice = ta ? findVoice(list, 'ta-IN') : null;
  if (taVoice) return { text: ta, lang: 'ta-IN', voice: taVoice };
  const enVoice = findVoice(list, 'en-IN') || findVoice(list, 'en-US');
  return en ? { text: en, lang: 'en-IN', voice: enVoice } : null;
}

/** Speak a word or sentence. Returns which language was used, or null. */
export function speak({ ta, en }) {
  if (!hasSpeech) return null;
  const choice = chooseSpeech({ ta, en }, voices);
  if (!choice) return null;
  speechSynthesis.cancel(); // never queue up old words
  const u = new SpeechSynthesisUtterance(choice.text);
  u.lang = choice.lang;
  if (choice.voice) u.voice = choice.voice;
  u.rate = 0.95;
  speechSynthesis.speak(u);
  return choice.lang;
}
