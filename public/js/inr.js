// inr.js — "Accepts INR?": does an exchange counter take Indian rupees?
// The answer comes only from data/inr.json (checked data). Never guessed, never from the AI:
// a counter that isn't in the file, or is marked unconfirmed, is ❔ "Not confirmed yet".

const STATUSES = ['yes', 'one_way', 'no'];
const LOCAL_MONEY = ['BLR', 'DEL'];          // rupees are the local money there

// Our grouped Bangkok cards: one INR line per company inside them
const COMPANIES = {
  'bkk-basement': ['superrich', 'happyrich', 'valueplus'],
  'bkk-kiosks': ['kasikorn', 'scb'],
};
const COMPANY_NAMES = {
  superrich: { en: 'SuperRich', hi: 'सुपररिच', te: 'సూపర్‌రిచ్' },
  happyrich: { en: 'Happy Rich', hi: 'हैप्पी रिच', te: 'హ్యాపీ రిచ్' },
  valueplus: { en: 'Value Plus', hi: 'वैल्यू प्लस', te: 'వాల్యూ ప్లస్' },
  kasikorn: { en: 'Kasikorn', hi: 'कासिकोर्न', te: 'కాసికార్న్' },
  scb: { en: 'SCB', hi: 'SCB', te: 'SCB' },
};

const short = (lang) => String(lang || 'en').slice(0, 2);
const pick = (o, lang) => (o && typeof o === 'object' ? (o[short(lang)] || o.en) : o) || '';
// "Travelex (Changi)" → "travelex"; "SuperRich Thailand (...)" → "superrichthailand"
const norm = (s) => String(s || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]/g, '');

function findEntry(inr, airport, name) {
  const a = inr && inr.airports && inr.airports[airport];
  if (!a) return null;
  const n = norm(name);
  if (!n) return null;
  return a.counters.find((c) => { const f = norm(c.name); return f === n || f.startsWith(n) || n.startsWith(f); }) || null;
}

/** The INR lines for one of our counters: [{ name|null, status, detail|null, source|null, checked|null }]. */
export function inrLines(inr, airport, counter) {
  if (!inr || !inr.airports || !inr.airports[airport] || !counter) return [];
  const names = COMPANIES[counter.id] ? COMPANIES[counter.id].map((k) => COMPANY_NAMES[k]) : [counter.name];
  const grouped = !!COMPANIES[counter.id];
  return names.map((nm) => {
    const e = findEntry(inr, airport, pick(nm, 'en'));
    const status = e && STATUSES.includes(e.inr) ? e.inr : 'unconfirmed';
    return { name: grouped ? nm : null, status, detail: e && e.detail ? e.detail : null, source: e ? e.source || null : null, checked: e ? e.checked || null : null };
  });
}

/** The short label for a card line: "❔ Not confirmed yet" (the words before the advice in the file's label). */
export function inrShortLabel(inr, status, lang) {
  const l = inrLabel(inr, status, lang);
  return { icon: l.icon, text: l.text.split(/[:：]/)[0].trim() };
}

/** The label (icon + words) for a status, in the chosen language. */
export function inrLabel(inr, status, lang) {
  const l = inr && inr.labels && (inr.labels[status] || inr.labels.unconfirmed);
  return l ? { icon: l.icon, text: pick(l, lang) } : { icon: '❔', text: '' };
}

const WORDS = {
  en: {
    local: 'Rupees are the local money here, so you don\'t need to change them. You can pay in rupees.',
    takes: (place, list) => `${place ? 'At ' + place + ', these' : 'These'} take rupees: ${list}.`,
    others: (list) => `Not confirmed yet: ${list}. Ask at the counter, and carry US dollars or a card as backup.`,
    none: (place) => `No counter ${place ? 'at ' + place + ' ' : ''}is confirmed to take rupees yet.`,
  },
  hi: {
    local: 'यहाँ रुपया ही लोकल करेंसी है, इसलिए बदलने की ज़रूरत नहीं। आप रुपये में भुगतान कर सकते हैं।',
    takes: (place, list) => `${place ? place + ' में ये' : 'ये'} रुपये लेते हैं: ${list}।`,
    others: (list) => `अभी पक्का नहीं: ${list}। काउंटर पर पूछें, और बैकअप के लिए US डॉलर या कार्ड रखें।`,
    none: (place) => `${place ? place + ' में ' : ''}अभी किसी काउंटर के रुपये लेने की पुष्टि नहीं है।`,
  },
  te: {
    local: 'ఇక్కడ రూపాయే స్థానిక కరెన్సీ, కాబట్టి మార్చాల్సిన అవసరం లేదు. రూపాయల్లోనే చెల్లించవచ్చు.',
    takes: (place, list) => `${place ? place + 'లో ఇవి' : 'ఇవి'} రూపాయలు తీసుకుంటాయి: ${list}.`,
    others: (list) => `ఇంకా నిర్ధారించలేదు: ${list}. కౌంటర్ వద్ద అడగండి, బ్యాకప్‌గా US డాలర్లు లేదా కార్డ్ ఉంచుకోండి.`,
    none: (place) => `${place ? place + 'లో ' : ''}ఏ కౌంటర్ కూడా రూపాయలు తీసుకుంటుందని ఇంకా నిర్ధారించలేదు.`,
  },
};

/**
 * "Can I change rupees here?" — the answer for this airport (and terminal, if known), from the file only.
 * Counters that take rupees first; if none is confirmed, the no-confirmed tip.
 */
export function inrAnswer(inr, data, airport, terminal, lang, place) {
  const W = WORDS[short(lang)] || WORDS.en;
  if (LOCAL_MONEY.includes(airport)) return W.local;
  const ap = data && data.airports && data.airports[airport];
  const fileAp = inr && inr.airports && inr.airports[airport];
  if (!ap || !fileAp) return W.none(place) + ' ' + pick(inr && inr.no_confirmed_tip, lang);
  const counters = ap.counters.filter((c) => !terminal || c.terminal === terminal);
  const yes = [], unsure = [];
  const seen = new Set();
  for (const c of (counters.length ? counters : ap.counters)) {
    for (const ln of inrLines(inr, airport, c)) {
      const name = pick(ln.name || c.name, lang);
      if (seen.has(name)) continue;
      seen.add(name);
      if (ln.status === 'yes' || ln.status === 'one_way') {
        const extra = ln.status === 'one_way' ? inrLabel(inr, 'one_way', lang).text : pick(ln.detail, lang);
        yes.push(extra ? `${name}, ${extra.charAt(0).toLowerCase() + extra.slice(1)}` : name);
      } else if (ln.status === 'unconfirmed') unsure.push(name);
    }
  }
  const parts = [];
  if (yes.length) {
    parts.push(W.takes(place, yes.join('; ')));
    if (unsure.length) parts.push(W.others(unsure.join(', ')));
    if (fileAp.show_no_confirmed_tip) parts.push(pick(inr.no_confirmed_tip, lang));
  } else {
    parts.push(W.none(place), pick(inr.no_confirmed_tip, lang));
  }
  if (fileAp.note) parts.push(pick(fileAp.note, lang));
  return parts.join(' ');
}
