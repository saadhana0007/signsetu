// Keyword buffer: confirmed signs collect here (ME · WATER · WANT) until the
// user taps Speak. Undo removes the last one; Clear empties it.

export const MAX_KEYWORDS = 12; // same limit as /api/sentence

export function createKeywordBuffer(onChange = () => {}) {
  let words = [];
  const emit = () => onChange([...words]);
  return {
    get words() {
      return [...words];
    },
    add(word) {
      if (words.length >= MAX_KEYWORDS) return false;
      words.push(word);
      emit();
      return true;
    },
    undo() {
      const removed = words.pop();
      emit();
      return removed;
    },
    clear() {
      words = [];
      emit();
    },
  };
}
