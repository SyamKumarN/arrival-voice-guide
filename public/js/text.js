// text.js — shared helpers to clean up what the speech engine heard.
// Works the same in the browser and in Node (plain ES module, no DOM).

const DEVANAGARI_DIGITS = '०१२३४५६७८९';
const TELUGU_DIGITS = '౦౧౨౩౪౫౬౭౮౯';

/** Turn Hindi and Telugu digits into 0-9. */
export function asciiDigits(s) {
  let out = '';
  for (const ch of s) {
    const d = DEVANAGARI_DIGITS.indexOf(ch);
    const t = TELUGU_DIGITS.indexOf(ch);
    out += d >= 0 ? String(d) : t >= 0 ? String(t) : ch;
  }
  return out;
}

/**
 * Normalise a sentence and split it into tokens.
 *  - lower case, Indian-script digits -> 0-9
 *  - "1,700" -> "1700", but "3.67" keeps its decimal point
 *  - "t3" -> "t 3", "500usd" -> "500 usd", "$500" -> "$ 500"
 *  - punctuation and the Hindi full stop (।) become spaces
 *  - zero-width joiners (common in Telugu, e.g. "హాల్‌లో") are removed
 */
export function normalise(raw) {
  let s = String(raw || '').normalize('NFC').toLowerCase();
  s = asciiDigits(s);
  s = s.replace(/[​-‍﻿]/g, '');
  s = s.replace(/[’‘`]/g, "'");
  s = s.replace(/(\d),(?=\d{2,3}\b)/g, '$1');      // thousand / lakh separators
  s = s.replace(/([$₹€£])/g, ' $1 ');
  s = s.replace(/[।॥|]/g, ' ');
  s = s.replace(/[^\p{L}\p{M}\p{N}\s.$₹€£']/gu, ' ');
  s = s.replace(/(?<!\d)\.|\.(?!\d)/g, ' ');        // dots that are not decimals
  s = s.replace(/'/g, '');                            // can't -> cant
  s = s.replace(/(\d)([\p{L}])/gu, '$1 $2');
  s = s.replace(/([\p{L}\p{M}])(\d)/gu, '$1 $2');
  s = s.replace(/\s+/g, ' ').trim();
  const tokens = s ? s.split(' ') : [];
  return { norm: s, tokens };
}

const LATIN = /^[a-z0-9 .$]+$/;

/**
 * True if the sentence contains any of the phrases.
 * Latin single words must match a whole token (so "ok" doesn't match "book").
 * Latin phrases must match whole words. Hindi/Telugu phrases match anywhere,
 * because those languages attach endings to words ("दुबई", "దుబాయ్‌లో").
 */
export function hasAny(parsed, phrases) {
  return phrases.some((p) => matches(parsed, p));
}

export function matches({ norm, tokens }, phrase) {
  if (LATIN.test(phrase)) {
    if (!phrase.includes(' ')) return tokens.includes(phrase);
    return (' ' + norm + ' ').includes(' ' + phrase + ' ');
  }
  // Hindi / Telugu: a single word matches at the start of a word, so endings still
  // match ("మోసాలు" → "మోస") but "हाँ" (yes) doesn't match inside "कहाँ" (where).
  if (!phrase.includes(' ')) return tokens.some((t) => t.startsWith(phrase));
  return norm.includes(phrase);
}

/** Short language code from a speech locale: "hi-IN" -> "hi". */
export function short(lang) {
  return String(lang || 'en').slice(0, 2);
}

/** Pick the right language from a {en, hi, te} object, falling back to English. */
export function pick(obj, lang) {
  if (!obj) return '';
  if (typeof obj === 'string') return obj;
  return obj[short(lang)] || obj.en || '';
}

// Words that show a Latin-letter sentence is Hinglish (keep Hindi) or Telugu in Latin letters (keep Telugu)
const HINGLISH = new Set(['hai', 'hain', 'kya', 'kahan', 'kaha', 'nahi', 'nahin', 'mujhe', 'mera', 'meri', 'mere', 'chahiye', 'karna', 'karne', 'karo',
  'batao', 'bolo', 'dikh', 'raha', 'rahe', 'rahi', 'kitne', 'kitna', 'paise', 'ke', 'ka', 'ki', 'ko', 'se', 'mein', 'aur', 'hoon', 'hu', 'haan',
  'theek', 'sahi', 'aage', 'peeche', 'phir', 'dobara', 'kuch', 'chalega', 'milega', 'milenge', 'milegi', 'liye', 'wala', 'wale', 'band', 'koi',
  'yahan', 'wahan', 'abhi', 'pehle', 'baad', 'gaya', 'gayi', 'ho', 'karun', 'badlu', 'poochna', 'diye', 'baje', 'khula', 'saath', 'bahar']);
const TELUGU_LATIN = new Set(['undi', 'kavali', 'ekkada', 'ledu', 'cheppandi', 'enti', 'nenu', 'naaku', 'naku', 'emi', 'emiti', 'avunu', 'kaadu',
  'ikkada', 'akkada', 'vachanu', 'vellali', 'cheyali', 'dabbu', 'unnanu', 'ela', 'entha',
  // Stress test: more Telugu typed in English letters
  'cheppu', 'cheppandi', 'cheppana', 'cheppala', 'cheptha', 'chepthunnanu', 'isthunnaru', 'istunnaru', 'isthunnadu', 'istunnadu', 'istaru', 'isthanu', 'istam',
  'vasthundi', 'vastundi', 'vasthayi', 'vastayi', 'enta', 'unnayi', 'unna', 'unnaru', 'unnadi', 'oka', 'okka', 'naa', 'meeru', 'nuvvu', 'cheyyali', 'cheyandi',
  'cheyyandi', 'chesthe', 'cheste', 'chestunna', 'emi', 'em', 'evaru', 'evarini', 'kalavali', 'adugutunnaru', 'adigaru', 'marchali', 'marchite', 'marchukovali',
  'tiskovacha', 'teesukovacha', 'konochha', 'ivvala', 'ivvali', 'antunnaru', 'antunnadu', 'ayyindi', 'ayyadu', 'poyindi', 'vellindi', 'vachindi', 'raledu',
  'dorakatledu', 'kanipinchatledu', 'gurthupettuko', 'emaina', 'sarena', 'nijamena', 'baagundi', 'mundu', 'taruvata', 'tarvata', 'daggara', 'nunchi', 'nundi',
  'kosam', 'ante', 'kani', 'inka', 'ippudu', 'rupayalu', 'rupayalanu', 'dabbulu', 'sariga', 'sarigga', 'ekkado', 'cheyocha', 'cheyyocha', 'velthe', 'teesukunte',
  'ayyaka', 'leka', 'vellala', 'tisukovala', 'teesukovala', 'ekkuva', 'takkuva', 'paduthundi', 'paduthunda', 'velladaniki']);
const ENGLISH = new Set(['the', 'is', 'are', 'am', 'i', 'im', 'my', 'where', 'what', 'how', 'can', 'does', 'please', 'want', 'need', 'have', 'there',
  'it', 'its', 'this', 'an', 'of', 'for', 'and', 'with', 'at', 'in', 'on', 'you', 'any', 'should', 'will', 'which', 'help', 'just']);

/**
 * The language a sentence is in, so the reply can follow it: Telugu or Devanagari script decide it;
 * Latin letters stay in Hindi/Telugu when they look like Hinglish / Telugu-in-Latin, else become English.
 */
export function detectLang(text, current) {
  const t = String(text || '');
  if (/[ఀ-౿]/.test(t)) return 'te-IN';
  if (/[ऀ-ॿ]/.test(t)) return 'hi-IN';
  const words = t.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter(Boolean).map((w) => w.replace(/'/g, ''));
  if (!words.length) return current;
  // Telugu in English letters shares little words with Hinglish ("ki", "ke"): the side with more of its own words wins, a tie goes to Telugu
  const hi = words.filter((w) => HINGLISH.has(w)).length, te = words.filter((w) => TELUGU_LATIN.has(w)).length;
  if (te && te >= hi) return 'te-IN';
  if (hi) return current === 'te-IN' ? 'hi-IN' : (current === 'en-IN' ? 'hi-IN' : current);
  if (words.some((w) => ENGLISH.has(w))) return 'en-IN';
  return current;                          // a bare name ("Dubai", "T3"): keep the language
}
