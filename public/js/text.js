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
const TELUGU_LATIN = new Set(['narku', 'qawwali', 'kawali', 'kaavali', 'undi', 'kavali', 'ekkada', 'ledu', 'cheppandi', 'enti', 'nenu', 'naaku', 'naku', 'emi', 'emiti', 'avunu', 'kaadu',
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
// English (or Hindi) spoken while the mic listens in Telugu or Hindi arrives written in that script:
// "నాట్ ష్యూర్ విచ్ టెర్మినల్", "कस्टम्स रूल्स फॉर मैंगोज़", "పెహలేమే క్యా చాహియే". Common words, back in English (or Hinglish) letters.
const SCRIPT_EN = {
  // Telugu letters
  'నాట్': 'not', 'ష్యూర్': 'sure', 'షూర్': 'sure', 'సోర్': 'sure', 'షో': 'sure', 'షోర్': 'sure', 'విచ్': 'which', 'టెర్మినల్': 'terminal', 'టర్మినల్': 'terminal', 'టర్నల్': 'terminal', 'టర్న్': 'terminal', 'యామ్': 'am', 'ఆమ్': 'am',
  'ఐ': 'i', 'వాంట్': 'want', 'టు': 'to', 'పాస్': 'pass', 'ఫర్': 'for', 'ఫార్': 'for', 'రూల్స్': 'rules', 'రూల్': 'rule', 'కస్టమ్స్': 'customs', 'కస్టమ్': 'customs',
  'మ్యాంగోస్': 'mangoes', 'మ్యాంగో': 'mango', 'మాంగోస్': 'mangoes', 'టాక్సీ': 'taxi', 'టాక్సి': 'taxi', 'ట్యాక్సీ': 'taxi', 'సిమ్': 'sim', 'కార్డ్': 'card',
  'ఎక్స్ఛేంజ్': 'exchange', 'ఎక్స్చేంజ్': 'exchange', 'ఎక్స్చేంజి': 'exchange', 'మనీ': 'money', 'కరెన్సీ': 'currency', 'రేట్': 'rate', 'డాలర్': 'dollar', 'డాలర్స్': 'dollars',
  'ఎయిర్పోర్ట్': 'airport', 'ఏర్పోర్ట్': 'airport', 'ఎయిర్పోర్టు': 'airport', 'హెల్ప్': 'help', 'ఎమర్జెన్సీ': 'emergency', 'ఇమిగ్రేషన్': 'immigration', 'ఇమ్మిగ్రేషన్': 'immigration',
  'లాస్ట్': 'lost', 'పోలీస్': 'police', 'పాస్పోర్ట్': 'passport', 'ఓటీపీ': 'otp', 'ఓటిపి': 'otp', 'స్టాఫ్': 'staff', 'స్టాండ్': 'stand', 'నంబర్': 'number', 'నెంబర్': 'number',
  'దుబాయ్': 'dubai', 'లండన్': 'london', 'హీత్రో': 'heathrow', 'హీత్రూ': 'heathrow', 'ఢిల్లీ': 'delhi', 'సింగపూర్': 'singapore', 'బ్యాంకాక్': 'bangkok', 'చాంగి': 'changi',
  'వేర్': 'where', 'మై': 'my', 'నీడ్': 'need', 'ప్లీజ్': 'please', 'కెన్': 'can', 'హౌ': 'how', 'వాట్': 'what', 'డోంట్': 'dont', 'చేంజ్': 'change', 'ద': 'the',
  // Devanagari letters
  'नॉट': 'not', 'श्योर': 'sure', 'शुअर': 'sure', 'विच': 'which', 'टर्मिनल': 'terminal', 'आई': 'i', 'वांट': 'want', 'वॉन्ट': 'want', 'टु': 'to', 'पास': 'pass',
  'फॉर': 'for', 'फ़ॉर': 'for', 'रूल्स': 'rules', 'रूल': 'rule', 'कस्टम्स': 'customs', 'कस्टम': 'customs', 'मैंगोज़': 'mangoes', 'मैंगोज': 'mangoes', 'मैंगो': 'mango',
  'टैक्सी': 'taxi', 'सिम': 'sim', 'कार्ड': 'card', 'एक्सचेंज': 'exchange', 'मनी': 'money', 'करेंसी': 'currency', 'रेट': 'rate', 'डॉलर': 'dollar', 'डॉलर्स': 'dollars',
  'एयरपोर्ट': 'airport', 'हेल्प': 'help', 'इमरजेंसी': 'emergency', 'इमिग्रेशन': 'immigration', 'लॉस्ट': 'lost', 'पुलिस': 'police', 'पासपोर्ट': 'passport',
  'ओटीपी': 'otp', 'स्टाफ': 'staff', 'स्टाफ़': 'staff', 'स्टैंड': 'stand', 'नंबर': 'number', 'दुबई': 'dubai', 'लंदन': 'london', 'लन्दन': 'london', 'हीथ्रो': 'heathrow', 'दिल्ली': 'delhi',
  'सिंगापुर': 'singapore', 'बैंकॉक': 'bangkok', 'व्हेयर': 'where', 'इज़': 'is', 'इज': 'is', 'माय': 'my', 'नीड': 'need', 'प्लीज़': 'please', 'प्लीज': 'please',
  'कैन': 'can', 'हाउ': 'how', 'व्हाट': 'what', 'डोंट': 'dont', 'चेंज': 'change', 'द': 'the',
};
// Hindi spoken while the mic listens in Telugu: "పెహలేమే క్యా చాహియే" → Hinglish
const TE_HINDI = {
  'క్యా': 'kya', 'చాహియే': 'chahiye', 'చాహియె': 'chahiye', 'ముఝే': 'mujhe', 'ముజే': 'mujhe', 'హై': 'hai', 'హే': 'hai', 'మేరా': 'mera', 'మేరీ': 'meri', 'కహా': 'kahan',
  'కహాఁ': 'kahan', 'కహాం': 'kahan', 'పెహలే': 'pehle', 'పహలే': 'pehle', 'పెహలేమే': 'pehle mein', 'కైసే': 'kaise', 'కిత్నా': 'kitna', 'కిత్నే': 'kitne', 'నహీ': 'nahi',
  'నహీం': 'nahi', 'ఔర్': 'aur', 'హూ': 'hoon', 'హూఁ': 'hoon', 'జానా': 'jaana', 'బతావో': 'batao', 'చాహీయే': 'chahiye',
};
// Little English words: one of them must be there before a whole sentence counts as English
const EN_GLUE = new Set(['not', 'sure', 'which', 'i', 'want', 'to', 'for', 'where', 'is', 'my', 'need', 'please', 'the', 'can', 'how', 'what', 'dont']);
const clean = (w) => w.normalize('NFC').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/[^\p{L}\p{M}\p{N}]/gu, '');
const SCRIPT_KEYS = new Map(Object.entries(SCRIPT_EN).map(([k, v]) => [clean(k), v]));
const TE_HI_KEYS = new Map(Object.entries(TE_HINDI).map(([k, v]) => [clean(k), v]));

// ---- Which language was spoken, whatever letters the mic used ----
// Telugu and Devanagari sit in parallel Unicode blocks (Telugu = Devanagari + 0x300), so one table reads both.
const CONS = { 0x915: 'k', 0x916: 'kh', 0x917: 'g', 0x918: 'gh', 0x919: 'n', 0x91a: 'ch', 0x91b: 'chh', 0x91c: 'j', 0x91d: 'jh', 0x91e: 'n',
  0x91f: 't', 0x920: 'th', 0x921: 'd', 0x922: 'dh', 0x923: 'n', 0x924: 't', 0x925: 'th', 0x926: 'd', 0x927: 'dh', 0x928: 'n', 0x929: 'n',
  0x92a: 'p', 0x92b: 'ph', 0x92c: 'b', 0x92d: 'bh', 0x92e: 'm', 0x92f: 'y', 0x930: 'r', 0x931: 'r', 0x932: 'l', 0x933: 'l', 0x934: 'l',
  0x935: 'v', 0x936: 'sh', 0x937: 'sh', 0x938: 's', 0x939: 'h', 0x958: 'k', 0x959: 'kh', 0x95a: 'g', 0x95b: 'z', 0x95c: 'r', 0x95d: 'rh', 0x95e: 'f', 0x95f: 'y' };
const VOW = { 0x905: 'a', 0x906: 'aa', 0x907: 'i', 0x908: 'ii', 0x909: 'u', 0x90a: 'uu', 0x90b: 'ri', 0x90d: 'e', 0x90e: 'e', 0x90f: 'e', 0x910: 'ai',
  0x911: 'o', 0x912: 'o', 0x913: 'o', 0x914: 'au' };
const SIGN = { 0x93e: 'aa', 0x93f: 'i', 0x940: 'ii', 0x941: 'u', 0x942: 'uu', 0x943: 'ri', 0x945: 'e', 0x946: 'e', 0x947: 'e', 0x948: 'ai',
  0x949: 'o', 0x94a: 'o', 0x94b: 'o', 0x94c: 'au' };
/** One Telugu or Devanagari word in rough English letters: "క్యా" → "kyaa", "नाकु" → "naaku". Latin words come back as they are. */
export function romanise(word) {
  let out = '', pending = false, telugu = false;
  for (const ch of String(word).normalize('NFC')) {
    let c = ch.codePointAt(0);
    if (c >= 0xc00 && c <= 0xc7f) { c -= 0x300; telugu = true; } else if (!(c >= 0x900 && c <= 0x97f)) { if (pending) out += 'a'; pending = false; out += ch.toLowerCase(); continue; }
    if (CONS[c]) { if (pending) out += 'a'; out += CONS[c]; pending = true; }
    else if (SIGN[c]) { out += SIGN[c]; pending = false; }
    else if (c === 0x94d) pending = false;                       // virama: no vowel
    else if (c === 0x93c) { /* nukta */ }
    else { if (pending) out += 'a'; pending = false; if (VOW[c]) out += VOW[c]; else if (c === 0x901 || c === 0x902) out += 'n'; else if (c === 0x903) out += 'h'; }
  }
  if (pending && telugu) out += 'a';                             // Hindi drops the last "a" (बदल = badal); Telugu says it (ఎక్కడ = ekkada)
  return out;
}
/** Spelling-proof form for comparing: long vowels shortened, w=v, q=k, z=j. */
const sound = (w) => w.toLowerCase().replace(/[^a-z]/g, '').replace(/aa+/g, 'a').replace(/ee+|ii+/g, 'i').replace(/oo+|uu+/g, 'u').replace(/w/g, 'v').replace(/q/g, 'k').replace(/z/g, 'j');
// Words only Hindi uses (short words both languages share, like "ki", "ko", "se", are left out)
const HINDI_SOUNDS = new Set([...HINGLISH].filter((w) => !['ke', 'ka', 'ki', 'ko', 'se', 'ho', 'hu', 'band', 'koi', 'aage'].includes(w))
  .concat(['yaha', 'yahaan', 'vaha', 'badal', 'badalna', 'badalne', 'badle', 'sakte', 'sakta', 'sakti', 'kaise', 'kidhar', 'jana', 'jaana', 'chahie', 'chaahie',
    'hoga', 'hogi', 'kar', 'karna', 'milta', 'milti', 'lena', 'dena', 'kahin', 'accha', 'acha', 'bataiye', 'bataye', 'batayiye', 'kab', 'kaun', 'kyun', 'kyon',
    'kitni', 'paisa', 'rupaye', 'rupaya', 'hamein', 'humein', 'hame', 'hume', 'mai', 'mein', 'nahin', 'chahta', 'chahti', 'karta', 'karti', 'raha', 'rahi', 'gaya',
    'khona', 'kho', 'gaye', 'ruko', 'chalo', 'vapas', 'lagta', 'lagti', 'bacha', 'bachcha', 'madad', 'kripya', 'dijiye', 'kijiye', 'chaahiye', 'chahiye'])
  .map(sound).filter((w) => w.length > 1));
// Words only Telugu uses
const TELUGU_SOUNDS = new Set([...TELUGU_LATIN].filter((w) => !['em', 'naa', 'ante', 'kani', 'oka', 'mundu', 'leka', 'ela'].includes(w))
  .concat(['ekkada', 'ikkada', 'undi', 'unnayi', 'ledu', 'kavali', 'kaavaali', 'naaku', 'nenu', 'meeku', 'mee', 'cheppandi', 'marchukovali', 'marchali',
    'dabbu', 'dabbulu', 'rupayalu', 'vellali', 'vellalante', 'enti', 'emiti', 'evaru', 'ekkadiki', 'ikkade', 'avunu', 'kaadu', 'sare', 'cheyandi', 'thappipoyadu',
    'tappipoyindi', 'poyindi', 'kanipinchadam', 'kanipinchatledu', 'dorakaledu', 'baagaledu', 'bhayam', 'bayam', 'chesukovacha', 'marchukovacha', 'teeskovacha',
    'tisukovacha', 'istara', 'teesukuntara', 'tisukuntara', 'pillalu', 'pillavadu', 'bidda', 'ammayi', 'abbayi'])
  .map(sound).filter((w) => w.length > 2));

/** How many words of each language a sentence has, read from the sound of each word in any script. */
function languageVotes(text) {
  const words = String(text || '').split(/\s+/).map(clean).filter((w) => w && !/^\d+$/.test(w));
  let hi = 0, te = 0;
  for (const w of words) {
    const s = sound(romanise(w));
    if (TELUGU_SOUNDS.has(s)) te += 1;
    else if (HINDI_SOUNDS.has(s)) hi += 1;
  }
  return { hi, te, words };
}

/**
 * A Telugu- or Devanagari-script sentence that is mostly English (or Hindi in Telugu letters):
 * { lang: 'en-IN' | 'hi-IN', text } in Latin letters, else null. "నాకు టాక్సీ కావాలి" stays Telugu (null).
 */
export function spokenInOtherScript(text) {
  const t = String(text || '');
  if (!/[\u0c00-\u0c7f\u0900-\u097f]/.test(t)) return null;
  const words = t.split(/\s+/).map(clean).filter((w) => w && !/^\d+$/.test(w));
  if (words.length < 2) return null;
  const en = words.filter((w) => SCRIPT_KEYS.get(w)).length;
  const latin = () => t.split(/\s+/).map((w) => { const c = clean(w); return SCRIPT_KEYS.get(c) || TE_HI_KEYS.get(c) || (/[\u0c00-\u0c7f\u0900-\u097f]/.test(c) ? sound(romanise(c)) : w); }).join(' ');
  const v = languageVotes(t);
  const telugu = /[\u0c00-\u0c7f]/.test(t), deva = /[\u0900-\u097f]/.test(t);
  // Hindi in Telugu letters ("క్యా యహా రూపీ బదల్ సక్తే హై"): two Hindi words and more Hindi than Telugu
  if (telugu && !deva && v.hi >= 2 && v.hi > v.te) return { lang: 'hi-IN', text: latin() };
  // Telugu in Devanagari letters ("नाकु टैक्सी कावालि")
  if (deva && !telugu && v.te >= 2 && v.te > v.hi) return { lang: 'te-IN', text: latin() };
  if (en >= 2 && en / words.length > 0.5 && words.some((w) => EN_GLUE.has(SCRIPT_KEYS.get(w)))) return { lang: 'en-IN', text: latin() };
  return null;
}

export function detectLang(text, current) {
  const other = spokenInOtherScript(text);
  if (other) return other.lang;
  const t = String(text || '');
  const hasTe = /[ఀ-౿]/.test(t), hasHi = /[ऀ-ॿ]/.test(t);
  if (hasTe || hasHi) {
    const v = languageVotes(t);
    if (v.hi > v.te) return v.hi >= 2 || current === 'hi-IN' ? 'hi-IN' : (hasTe ? 'te-IN' : 'hi-IN');   // one Hindi word only: unsure, keep
    if (v.te > v.hi) return v.te >= 2 || current === 'te-IN' ? 'te-IN' : (hasHi ? 'hi-IN' : 'te-IN');
    if (v.words.length <= 1 && (current === 'hi-IN' || current === 'te-IN')) return current;   // one word, e.g. a place name: unsure, keep
    return hasTe ? 'te-IN' : 'hi-IN';
  }
  const words = t.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter(Boolean).map((w) => w.replace(/'/g, ''));
  if (!words.length) return current;
  // Telugu in English letters shares little words with Hinglish ("ki", "ke"): the side with more of its own words wins, a tie goes to Telugu
  const hi = words.filter((w) => HINGLISH.has(w)).length, te = words.filter((w) => TELUGU_LATIN.has(w)).length;
  if (te && te >= hi) return 'te-IN';
  if (hi) return current === 'te-IN' ? 'hi-IN' : (current === 'en-IN' ? 'hi-IN' : current);
  if (words.some((w) => ENGLISH.has(w))) return 'en-IN';
  return current;                          // a bare name ("Dubai", "T3"): keep the language
}
