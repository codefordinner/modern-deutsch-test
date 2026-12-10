/**
 * Helpers for the "describe the picture" dictation (Web Speech API).
 *
 * Firefox does not implement the Speech Recognition API at all, so the trainer
 * detects support and explains the reason instead of failing silently.
 *
 * Speech engines transcribe words only, so a spoken "Punkt" / "Komma" arrives
 * as literal text. `addDictationPunctuation` turns those words back into real
 * punctuation and capitalises after sentence ends, so the answer the AI checks
 * looks like the learner actually dictated it.
 */

/** Minimal structural type for the Web Speech API (not available in Firefox). */
export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  results: ArrayLike<ArrayLike<{ transcript: string; isFinal?: boolean }>>;
  onresult: ((event: SpeechRecognitionLike) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onstart: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const getSpeechRecognition = (): (new () => SpeechRecognitionLike) | null => {
  const speechWindow = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition || null;
};

/** Spoken German punctuation words and the character they represent. */
const PUNCTUATION_WORDS = new Map<string, string>([
  ['komma', ','],
  ['punkt', '.'],
  ['doppelpunkt', ':'],
  ['fragezeichen', '?'],
  ['fragzeichen', '?'],
  ['ausrufezeichen', '!'],
  ['ausrufungszeichen', '!'],
  ['rufezeichen', '!'],
  ['semikolon', ';'],
  ['strichpunkt', ';'],
  ['bindestrich', '-'],
  ['gedankenstrich', '–'],
]);

const SENTENCE_END = new Set(['.', '!', '?']);
const PRECEDING_WORDS = new Set([
  'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer',
  'im', 'in', 'am', 'an', 'auf', 'aus', 'bei', 'mit', 'nach', 'von', 'vor', 'zu', 'zum', 'zur',
]);

/**
 * Rewrites a raw speech transcript: spoken punctuation words become real
 * punctuation and words after sentence ends are capitalised. `capitalizeFirst`
 * controls whether the very first word is capitalised (a fresh answer or one
 * ending in a sentence mark) or left as-is (continuing an already typed
 * sentence).
 */
export function addDictationPunctuation(text: string, capitalizeFirst = true): string {
  let out = '';
  let capitalizeNext = capitalizeFirst;

  for (const raw of text.split(/\s+/)) {
    // Keep punctuation emitted by the engine and handle punctuation words glued
    // to neighbouring words (e.g. "HundPunkt" on some mobile recognizers).
    if (/^[,.;:!?]+$/u.test(raw)) {
      out = `${out.replace(/\s+$/, '')}${raw} `;
      if (/[.!?]/u.test(raw)) capitalizeNext = true;
      continue;
    }
    const token = raw;
    const prefixMarks = token.match(/^[,.;:!?]+/u)?.[0] ?? '';
    const suffixMarks = token.match(/[,.;:!?]+$/u)?.[0] ?? '';
    let cleaned = token.replace(/^[,.;:!?]+|[,.;:!?]+$/gu, '');
    if (prefixMarks) out = `${out.replace(/\s+$/, '')}${prefixMarks} `;
    const previousWord = out.trim().split(/\s+/).at(-1)?.toLowerCase().replace(/[,.;:!?]+$/u, '') ?? '';
    const ambiguousNoun = ['punkt', 'komma'].includes(cleaned.toLowerCase())
      && (PRECEDING_WORDS.has(previousWord) || (out.trim() !== '' && cleaned[0] === cleaned[0].toUpperCase()));
    const exactPunctuation = (!ambiguousNoun || !PRECEDING_WORDS.has(previousWord))
      ? PUNCTUATION_WORDS.get(cleaned.replace(/'/g, ''))
      : undefined;
    if (exactPunctuation) {
      out = `${out.replace(/\s+$/, '')}${exactPunctuation} `;
      if (SENTENCE_END.has(exactPunctuation)) capitalizeNext = true;
      continue;
    }
    // Mobile recognizers may join a spoken marker as `HundPunkt`. Requiring
    // the marker's capital letter avoids splitting compounds such as `Zeitpunkt`.
    const glued = [...PUNCTUATION_WORDS.keys()].sort((a, b) => b.length - a.length)
      .find((word) => {
        const marker = word.charAt(0).toUpperCase() + word.slice(1);
        return cleaned.endsWith(marker) && cleaned.length > marker.length;
      });
    if (glued) {
      const marker = glued.charAt(0).toUpperCase() + glued.slice(1);
      cleaned = cleaned.slice(0, -marker.length);
      out += `${cleaned} `;
      const punctuation = PUNCTUATION_WORDS.get(glued)!;
      out = `${out.replace(/\s+$/, '')}${punctuation} `;
      if (SENTENCE_END.has(punctuation)) capitalizeNext = true;
      cleaned = '';
    }
    if (suffixMarks) out = `${out.replace(/\s+$/, '')}${suffixMarks} `;
    if (suffixMarks && /[.!?]/u.test(suffixMarks)) capitalizeNext = true;
    // Strip other recognition artifacts while preserving the punctuation above.
    cleaned = cleaned.replace(/[^\p{L}\p{N}'-]/gu, '');
    if (!cleaned) continue;

    const punctuation = (!ambiguousNoun || !PRECEDING_WORDS.has(previousWord))
      ? PUNCTUATION_WORDS.get(cleaned.replace(/'/g, ''))
      : undefined;
    if (punctuation) {
      out = `${out.replace(/\s+$/, '')}${punctuation} `;
      if (SENTENCE_END.has(punctuation)) capitalizeNext = true;
      continue;
    }

    const word = capitalizeNext ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : cleaned;
    out += `${word} `;
    capitalizeNext = false;
  }

  return out.trim();
}
