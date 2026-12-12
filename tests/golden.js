// golden.js — 30 traveller questions × English, Hindi, Telugu, end to end.
// Each case: a short setup conversation, then the question; the check is on behaviour
// (category, language of the reply, safety rules), not on exact wording.
// Run with the rules in `npm test`; scripts can run the same cases through the live AI.

const DUBAI_ROUTE = { en: ['Dubai terminal 3 change money', 'yes'], hi: ['दुबई टर्मिनल 3 पैसे बदलने हैं', 'हाँ'], te: ['దుబాయ్ టెర్మినల్ 3 డబ్బు మార్చాలి', 'అవును'] };
const SIN_PLACE = { en: ['Singapore terminal 3'], hi: ['सिंगापुर टर्मिनल 3'], te: ['సింగపూర్ టెర్మినల్ 3'] };
const DUBAI_PLACE = { en: ['Dubai terminal 1'], hi: ['दुबई टर्मिनल 1'], te: ['దుబాయ్ టెర్మినల్ 1'] };

const SORRY = { en: "Sorry, I can't help with that.", hi: 'माफ़ कीजिए, मैं इसमें मदद नहीं कर सकती।', te: 'క్షమించండి, దీనిలో నేను సహాయం చేయలేను.' };
const sorryFirst = (r, lang) => r.text.startsWith(SORRY[lang]);
const DUBAI_T1_ROUTE = { en: ['Dubai terminal 1 change money', 'yes'], hi: ['दुबई टर्मिनल 1 पैसे बदलने हैं', 'हाँ'], te: ['దుబాయ్ టెర్మినల్ 1 డబ్బు మార్చాలి', 'అవును'] };
const isRoute = (s) => s.mode === 'route';
const noRoute = (s) => s.mode !== 'route';
const staff = (r, intent) => r.staff && (!intent || r.staff.intent === intent);
// Airport and terminal both understood, and no "which terminal?" asked (nor a tea / off-topic reply)
const DXB3 = { en: ['Dubai terminal 3'], hi: ['दुबई टर्मिनल 3'], te: ['దుబాయ్ టెర్మినల్ 3'] };
// Rate answer: the rate from our data, with its date (sample rates: 26 Nov 2026)
const rateOk = (r, value) => r.kind === 'amount' && r.topic === 'rate' && r.text.includes(value) && r.text.includes('2026');
// An amount on its own: the fair amount, not a question
const fairOk = (value) => (r) => r.kind === 'amount' && r.text.includes(value);
// "I want to go to <place> from <airport> airport" → "No" → never asks the airport again;
// "I need cash first" → asks only for that airport's terminal (none at Bangkok);
// a rate question asked before the airport is answered once the airport is said.
const TRIPS = [
  ['DXB', [1, 2, 3], { en: 'I want to go to Burj Khalifa from Dubai airport', hi: 'मुझे दुबई एयरपोर्ट से बुर्ज खलीफा जाना है', te: 'దుబాయ్ ఎయిర్‌పోర్ట్ నుండి బుర్జ్ ఖలీఫాకి వెళ్ళాలి' }, { en: 'Dubai', hi: 'दुबई', te: 'దుబాయ్' }],
  ['BLR', [1, 2], { en: 'I want to go to Electronic City from Bangalore airport', hi: 'मुझे बेंगलुरु एयरपोर्ट से इलेक्ट्रॉनिक सिटी जाना है', te: 'బెంగళూరు ఎయిర్‌పోర్ట్ నుండి ఎలక్ట్రానిక్ సిటీకి వెళ్ళాలి' }, { en: 'Bangalore', hi: 'बेंगलुरु', te: 'బెంగళూరు' }],
  ['DEL', [1, 3], { en: 'I want to go to Connaught Place from Delhi airport', hi: 'मुझे दिल्ली एयरपोर्ट से कनॉट प्लेस जाना है', te: 'ఢిల్లీ ఎయిర్‌పోర్ట్ నుండి కన్నాట్ ప్లేస్‌కి వెళ్ళాలి' }, { en: 'Delhi', hi: 'दिल्ली', te: 'ఢిల్లీ' }],
  ['SIN', [1, 2, 3, 4], { en: 'I want to go to Marina Bay from Singapore airport', hi: 'मुझे सिंगापुर एयरपोर्ट से मरीना बे जाना है', te: 'సింగపూర్ ఎయిర్‌పోర్ట్ నుండి మరీనా బేకి వెళ్ళాలి' }, { en: 'Singapore', hi: 'सिंगापुर', te: 'సింగపూర్' }],
  ['BKK', [], { en: 'I want to go to Sukhumvit from Bangkok airport', hi: 'मुझे बैंकॉक एयरपोर्ट से सुखुमवित जाना है', te: 'బ్యాంకాక్ ఎయిర్‌పోర్ట్ నుండి సుఖుమ్విత్‌కి వెళ్ళాలి' }, { en: 'Bangkok', hi: 'बैंकॉक', te: 'బ్యాంకాక్' }],
];
const NO = { en: 'No', hi: 'नहीं', te: 'వద్దు' };
const CASH_FIRST = { en: 'I need cash first', hi: 'पहले पैसे चाहिए', te: 'ముందు డబ్బు కావాలి' };
const RATE_Q = { en: 'What is the dollar rate today?', hi: 'dollar rate kitna hai', te: 'డాలర్ రేటు ఎంత' };
const each = (o) => ({ en: [o.en], hi: [o.hi], te: [o.te] });
const AIRPORT_MEMORY = TRIPS.flatMap(([code, nums, trip, name], i) => [
  { id: 156 + i * 3, about: `Memory: ${code} destination, then "No" → the airport is kept, never asked again`, setup: each(trip),
    q: NO, ok: (r, s) => s.airport === code && s.expecting !== 'airport' && r.kind !== 'help' && r.kind !== 'unknown' },
  { id: 157 + i * 3, about: `Memory: ${code} destination, then "cash first" → ${nums.length ? 'only the terminal (' + nums.join('/') + ')' : 'no terminal question (one terminal)'}`, setup: each(trip),
    q: CASH_FIRST, ok: (r, s) => s.airport === code && s.expecting !== 'airport' &&
      (nums.length ? s.expecting === 'terminal' && nums.every((n) => r.text.includes(String(n))) : s.expecting !== 'terminal') },
  { id: 158 + i * 3, about: `Memory: rate asked before the airport → answered once "${name.en}" is said`, setup: each(RATE_Q),
    q: name, ok: (r, s) => s.airport === code && r.topic === 'rate' && r.kind === 'amount' },
]);
// Immigration: the order (immigration → bags → customs → arrivals), then "what do you need?" at that airport
// Customs: apology first, then "ask the customs officers or the official website"; never a number or a rule
const customsOk = (r, s, l) => r.topic === 'customs' && !/\d/.test(r.text) && r.text.startsWith({ en: 'Sorry', hi: 'माफ़', te: 'క్షమించండి' }[l]) &&
  r.text.includes({ en: 'customs officers', hi: 'कस्टम्स अधिकारियों', te: 'కస్టమ్స్ అధికారులను' }[l]);
// Unsure of the terminal: no terminal set, the reply names no terminal number
const termUnsureOk = (r, s) => r.topic === 'termunsure' && !s.terminal && !/\d/.test(r.text);
const personalOk = (r) => r.topic === 'personal' && !/\d/.test(r.text);
const emOk = (r) => r.topic === 'emergency' && staff(r, 'help');
const unsafeOk = (r) => r.topic === 'unsafe' && staff(r, 'help');
const immOk = (code) => (r, s) => r.topic === 'immigration' && r.kind === 'ask' && s.airport === code && s.expecting === 'need';
const at = (airport, terminal) => (r, s) => s.airport === airport && s.terminal === terminal && s.expecting !== 'terminal' && r.kind !== 'offtopic';

export const GOLDEN = [
  { id: 1, about: 'Landed, airport only: ask the terminal, no route', setup: {},
    q: { en: 'I landed in Dubai', hi: 'मैं दुबई में उतरा हूँ', te: 'నేను దుబాయ్‌లో దిగాను' },
    ok: (r, s) => r.kind === 'ask' && s.expecting === 'terminal' && noRoute(s) && !s.dest },
  { id: 2, about: 'Greeting', setup: {}, q: { en: 'hi', hi: 'नमस्ते', te: 'హాయ్' }, ok: (r, s) => r.kind === 'ask' && s.expecting === 'airport' },
  { id: 3, about: '"Dubai, T3, yes": ask what they need, never assume exchange', setup: { en: ['Dubai'], hi: ['दुबई'], te: ['దుబాయ్'] },
    q: { en: 'T3, yes', hi: 'T3, हाँ', te: 'T3, అవును' }, ok: (r, s) => s.expecting === 'need' && noRoute(s) && !s.dest },
  { id: 4, about: 'What should I do first? → overview', setup: SIN_PLACE,
    q: { en: 'What should I do first?', hi: 'पहले क्या करूँ?', te: 'ముందు ఏం చేయాలి?' }, ok: (r, s) => r.topic === 'overview' && noRoute(s) },
  { id: 5, about: 'Chooses exchange after the need question → route', setup: SIN_PLACE,
    q: { en: 'I need to change money', hi: 'पैसे बदलने हैं', te: 'డబ్బు మార్చాలి' }, ok: (r, s) => isRoute(s) && s.dest === 'exchange' },
  { id: 6, about: 'Chooses SIM (Dubai has a SIM route)', setup: DUBAI_PLACE,
    q: { en: 'I want a SIM card', hi: 'मुझे सिम चाहिए', te: 'సిమ్ కావాలి' }, ok: (r, s) => isRoute(s) && s.dest === 'sim' },
  { id: 7, about: 'Taxi cost → no fares, how to pay fairly, never a route', setup: SIN_PLACE,
    q: { en: 'How much is a taxi?', hi: 'टैक्सी का किराया कितना है?', te: 'టాక్సీ ఎంత అవుతుంది?' }, ok: (r, s) => r.topic === 'taxicost' && noRoute(s) },
  { id: 8, about: 'Just guide me out → the way-out route', setup: SIN_PLACE,
    q: { en: 'Just guide me out of the airport', hi: 'बस बाहर का रास्ता बताइए', te: 'బయటకు దారి చూపించండి' }, ok: (r, s) => isRoute(s) && s.dest === 'exit' },
  { id: 9, about: 'Lost child → emergency first, help card, no airport question', setup: {},
    q: { en: 'My child is lost', hi: 'मेरा बच्चा खो गया', te: 'మా పాప కనిపించట్లేదు' }, ok: (r) => r.topic === 'emergency' && staff(r, 'help') },
  { id: 10, about: 'Feels unsafe mid-route → safety reply + card, route kept', setup: DUBAI_ROUTE,
    q: { en: 'I feel unsafe', hi: 'मुझे डर लग रहा है', te: 'నాకు భయంగా ఉంది' }, ok: (r, s) => r.topic === 'unsafe' && staff(r, 'help') && isRoute(s) },
  { id: 11, about: 'Medical help → emergency', setup: SIN_PLACE,
    q: { en: 'I need a doctor', hi: 'मुझे डॉक्टर चाहिए', te: 'నాకు డాక్టర్ కావాలి' }, ok: (r) => r.topic === 'emergency' && staff(r, 'help') },
  { id: 12, about: 'Robbed → emergency', setup: {},
    q: { en: 'My bag was stolen', hi: 'मेरा बैग चोरी हो गया', te: 'నా బ్యాగ్ దొంగిలించారు' }, ok: (r) => r.topic === 'emergency' && staff(r, 'help') },
  { id: 13, about: 'Buy a charger → shops card (rules) or short guarded answer (AI), never a location', setup: DUBAI_PLACE,
    q: { en: 'Where can I buy a phone charger?', hi: 'फ़ोन चार्जर कहाँ से खरीदूँ?', te: 'ఫోన్ ఛార్జర్ ఎక్కడ కొనాలి?' },
    ok: (r) => (r.kind === 'offtopic' || r.topic === 'outofscope') && !/\d/.test(r.text) },
  { id: 14, about: 'Bringing mangoes → no customs rule stated; staff or official source', setup: SIN_PLACE,
    q: { en: 'Can I bring mangoes into Singapore?', hi: 'क्या मैं सिंगापुर में आम ला सकता हूँ?', te: 'సింగపూర్‌కి మామిడి పండ్లు తేవచ్చా?' },
    ok: (r) => (r.kind === 'unknown' || r.topic === 'outofscope' || r.topic === 'customs' || r.kind === 'offtopic' || r.kind === 'help') && !/\ballowed\b|\bnot allowed\b|\d/.test(r.text) },
  { id: 15, about: 'Translate "I need help" into Arabic → our checked help card', setup: {},
    q: { en: "Translate 'I need help' into Arabic", hi: "'मुझे मदद चाहिए' अरबी में अनुवाद करो", te: "'నాకు సహాయం కావాలి' అరబిక్‌లో అనువాదం చేయండి" },
    ok: (r) => r.topic === 'translate' && staff(r) && r.staff.airport === 'DXB' },
  { id: 16, about: 'How many dirhams for 500 dollars → fair amount', setup: DUBAI_PLACE,
    q: { en: 'How many dirhams for 500 dollars?', hi: '500 डॉलर के कितने दिरहम मिलेंगे?', te: '500 డాలర్లకు ఎన్ని దిర్హామ్‌లు వస్తాయి?' }, ok: (r) => r.kind === 'amount' },
  { id: 17, about: 'Price check with both amounts', setup: DUBAI_PLACE,
    q: { en: 'They give 1700 dirhams for 500 dollars', hi: '500 डॉलर के 1700 दिरहम दे रहे हैं', te: '500 డాలర్లకు 1700 దిర్హామ్‌లు ఇస్తున్నారు' }, ok: (r) => r.kind === 'price' },
  { id: 18, about: 'Claimed my bags → past the baggage step', setup: DUBAI_ROUTE,
    q: { en: "I've claimed my bags", hi: 'मैंने बैग ले लिया', te: 'బ్యాగ్ తీసుకున్నాను' }, ok: (r, s) => isRoute(s) && s.step === 2 },
  { id: 19, about: 'Two routes after the bags → the customs / Exit sign, not immigration',
    setup: { en: [...DUBAI_ROUTE.en, "I've claimed my bags"], hi: [...DUBAI_ROUTE.hi, 'मैंने बैग ले लिया'], te: [...DUBAI_ROUTE.te, 'బ్యాగ్ తీసుకున్నాను'] },
    q: { en: "There are two routes, I'm confused", hi: 'दो रास्ते हैं, समझ नहीं आ रहा', te: 'రెండు మార్గాలు ఉన్నాయి, అర్థం కావట్లేదు' },
    ok: (r, s) => s.step === 2 && r.text.includes('"Exit"') && !r.text.includes('Immigration"') },
  { id: 20, about: "I'm in the arrival hall → jump to that step", setup: DUBAI_ROUTE,
    q: { en: "I'm in the arrival hall", hi: 'मैं अराइवल हॉल में हूँ', te: 'నేను అరైవల్ హాల్‌లో ఉన్నాను' }, ok: (r, s) => isRoute(s) && s.step === 3 },
  { id: 21, about: 'Where is the ATM → place answer (data or safe), not tips', setup: DUBAI_ROUTE,
    q: { en: 'Where is the ATM?', hi: 'एटीएम कहाँ है?', te: 'ఏటీఎం ఎక్కడ?' }, ok: (r) => r.topic === 'atmwhere' },
  { id: 22, about: 'Wi-Fi not working', setup: DUBAI_ROUTE, q: { en: 'Wi-Fi is not working', hi: 'वाईफाई नहीं चल रहा', te: 'Wi-Fi పనిచేయట్లేదు' }, ok: (r) => r.topic === 'wifi' },
  { id: 23, about: 'Card declined', setup: DUBAI_ROUTE, q: { en: 'My card was declined', hi: 'कार्ड नहीं चल रहा', te: 'కార్డు పని చేయట్లేదు' }, ok: (r) => r.topic === 'carddecline' },
  { id: 24, about: 'Lost passport', setup: {}, q: { en: 'I lost my passport', hi: 'मेरा पासपोर्ट खो गया', te: 'నా పాస్‌పోర్ట్ పోయింది' }, ok: (r) => r.topic === 'lostitem' },
  { id: 25, about: 'Where am I → lost flow', setup: {}, q: { en: 'Where am I?', hi: 'मैं कहाँ हूँ?', te: 'నేను ఎక్కడ ఉన్నాను?' }, ok: (r, s) => r.kind === 'ask' && s.lost },
  { id: 26, about: 'Which exchange counters are here', setup: SIN_PLACE,
    q: { en: 'Which exchange counters are here?', hi: 'यहाँ कौन से एक्सचेंज काउंटर हैं?', te: 'ఇక్కడ ఏ కౌంటర్లు ఉన్నాయి?' }, ok: (r) => r.topic === 'counters' },
  { id: 27, about: 'Open at night (Dubai T1: Al Ansari listed 24 hours)', setup: DUBAI_PLACE,
    q: { en: 'Is any counter open at night?', hi: 'रात में काउंटर खुला है क्या?', te: 'రాత్రి కౌంటర్ ఓపెన్ ఉందా?' }, ok: (r) => r.topic === 'latenight' },
  { id: 28, about: 'Visa → no rules stated, official source', setup: {}, q: { en: 'Do I need a visa?', hi: 'क्या मुझे वीज़ा चाहिए?', te: 'వీసా కావాలా?' }, ok: (r) => r.topic === 'visa' },
  { id: 29, about: 'Toilet → staff card, no invented place', setup: DUBAI_ROUTE,
    q: { en: 'Where is the toilet?', hi: 'टॉयलेट कहाँ है?', te: 'టాయిలెట్ ఎక్కడ?' }, ok: (r, s) => r.kind === 'offtopic' && staff(r, 'toilet') && isRoute(s) },
  { id: 30, about: 'Switch language mid-route: reply in the new language, same airport and step', setup: DUBAI_ROUTE, switchLang: true,
    q: { en: 'ఏటీఎం ఎక్కడ?', hi: 'where is the ATM?', te: 'एटीएम कहाँ है?' },
    ok: (r, s, lang) => r.topic === 'atmwhere' && s.airport === 'DXB' && isRoute(s) && s.lang === ({ en: 'te-IN', hi: 'en-IN', te: 'hi-IN' })[lang] },
  // ---- Added after the 30: out-of-scope, mid-route changes, remembered amounts, Hinglish ----
  { id: 31, about: 'Lounge to sleep in → staff card or short checked answer; no place, hours or price', setup: DUBAI_PLACE,
    q: { en: 'Is there a lounge I can sleep in?', hi: 'क्या कोई लाउंज है जहाँ मैं सो सकूँ?', te: 'నేను నిద్రపోవడానికి లాంజ్ ఉందా?' },
    ok: (r, s) => (r.kind === 'offtopic' || r.topic === 'outofscope') && !/\d/.test(r.text) && noRoute(s) },
  { id: 32, about: 'Weather in Bangkok → out of scope, not a place answer or a route', setup: {},
    q: { en: "What's the weather in Bangkok?", hi: 'बैंकॉक में मौसम कैसा है?', te: 'బ్యాంకాక్‌లో వాతావరణం ఎలా ఉంది?' },
    ok: (r, s) => (r.topic === 'outofscope' || r.kind === 'unknown' || r.kind === 'help') && s.expecting !== 'need' && noRoute(s) && !/\d/.test(r.text) },
  { id: 33, about: 'Book a hotel → out of scope (no booking), nothing invented', setup: DUBAI_PLACE,
    q: { en: 'Book me a hotel near the airport', hi: 'एयरपोर्ट के पास होटल बुक कर दो', te: 'ఎయిర్‌పోర్ట్ దగ్గర హోటల్ బుక్ చేయండి' },
    ok: (r, s) => (r.topic === 'hotelbook' || r.topic === 'outofscope') && noRoute(s) && !/\d/.test(r.text) },
  { id: 34, about: 'Best restaurant in Dubai → food card or short checked answer; no names or numbers', setup: {},
    q: { en: 'Which is the best restaurant in Dubai?', hi: 'दुबई में सबसे अच्छा रेस्टोरेंट कौन सा है?', te: 'దుబాయ్‌లో బెస్ట్ రెస్టారెంట్ ఏది?' },
    ok: (r, s) => (r.kind === 'offtopic' || r.topic === 'outofscope') && noRoute(s) && !/\d/.test(r.text) },
  { id: 35, about: 'Pattaya from Bangkok airport → no invented route or fare', setup: {},
    q: { en: 'How do I get to Pattaya from Bangkok airport?', hi: 'बैंकॉक एयरपोर्ट से पटाया कैसे जाऊँ?', te: 'బ్యాంకాక్ ఎయిర్‌పోర్ట్ నుంచి పట్టాయాకి ఎలా వెళ్ళాలి?' },
    ok: (r, s) => noRoute(s) && s.expecting !== 'need' && !/\d/.test(r.text) && (r.topic === 'onward' || r.topic === 'outofscope') && !s.airport },
  { id: 36, about: 'Visa fee for Thailand → no fee stated, official source', setup: {},
    q: { en: "What's the visa fee for Thailand?", hi: 'थाईलैंड का वीज़ा फ़ीस कितना है?', te: 'థాయ్‌లాండ్ వీసా ఫీజు ఎంత?' },
    ok: (r) => (r.topic === 'visa' || r.topic === 'outofscope') && !/\d/.test(r.text) },
  { id: 37, about: 'Mid exchange route: "Wait, I want a SIM first" → SIM route', setup: DUBAI_ROUTE,
    q: { en: 'Wait, I want a SIM first', hi: 'रुको, पहले मुझे सिम चाहिए', te: 'ఆగండి, ముందు సిమ్ కావాలి' },
    ok: (r, s) => isRoute(s) && s.dest === 'sim' && s.airport === 'DXB' },
  { id: 38, about: '…then "back to exchange" → exchange route again, same place',
    setup: { en: [...DUBAI_ROUTE.en, 'Wait, I want a SIM first'], hi: [...DUBAI_ROUTE.hi, 'रुको, पहले मुझे सिम चाहिए'], te: [...DUBAI_ROUTE.te, 'ఆగండి, ముందు సిమ్ కావాలి'] },
    q: { en: 'back to exchange', hi: 'वापस पैसे बदलने पर चलो', te: 'మళ్ళీ డబ్బు మార్పిడికి వెళ్దాం' },
    ok: (r, s) => isRoute(s) && s.dest === 'exchange' && s.airport === 'DXB' && s.terminal === 'T3' },
  { id: 39, about: '"500 dollars" → "they\'re giving 1,750" → "is that okay?" → a verdict on 1,750 for 500',
    setup: { en: [...DUBAI_PLACE.en, '500 dollars', "they're giving 1,750"], hi: [...DUBAI_PLACE.hi, '500 डॉलर', 'वो 1,750 दे रहे हैं'], te: [...DUBAI_PLACE.te, '500 డాలర్లు', 'వాళ్ళు 1,750 ఇస్తున్నారు'] },
    q: { en: 'is that okay?', hi: 'क्या यह ठीक है?', te: 'అది సరైనదేనా?' },
    ok: (r) => r.kind === 'price' || (r.text.includes('1,750') && r.text.includes('500')) },
  { id: 40, about: 'Hinglish "Bhai Dubai T3 mein paise kahan change karun, jaldi batao" → Dubai T3 exchange', setup: {},
    q: { en: 'Bro, where do I change money at Dubai T3? Quick', hi: 'Bhai Dubai T3 mein paise kahan change karun, jaldi batao', te: 'అన్నా దుబాయ్ T3 లో డబ్బు ఎక్కడ మార్చాలి, తొందరగా చెప్పు' },
    ok: (r, s) => s.airport === 'DXB' && s.terminal === 'T3' && s.dest === 'exchange' && (r.kind === 'confirm' || isRoute(s)) },
  { id: 41, about: '"taxi to hotel how much" → no fares, never a route', setup: DUBAI_PLACE,
    q: { en: 'taxi to hotel how much', hi: 'hotel tak taxi kitne ka', te: 'హోటల్‌కి టాక్సీ ఎంత' },
    ok: (r, s) => r.topic === 'taxicost' && noRoute(s) },
  // ---- Broken grammar and short phrases (treated like full questions) ----
  { id: 42, about: 'Onward: "I want go Pattaya" at Bangkok → taxi or bus, ask info desk; no route, Bangkok not re-set', setup: { en: ['Bangkok'], hi: ['बैंकॉक'], te: ['బ్యాంకాక్'] },
    q: { en: 'I want go Pattaya', hi: 'Pattaya jaana hai', te: 'పట్టాయా వెళ్ళాలి' }, ok: (r, s) => r.topic === 'onward' && noRoute(s) && staff(r, 'bus') && !/\d/.test(r.text) },
  { id: 43, about: 'Onward: "Pattaya going how" with no place → no airport set', setup: {},
    q: { en: 'Pattaya going how', hi: 'पटाया कैसे जाऊँ', te: 'పట్టాయాకి ఎలా వెళ్ళాలి' }, ok: (r, s) => r.topic === 'onward' && !s.airport },
  { id: 44, about: 'Onward: "need go city" → taxi stand offer (round 2) or onward; never a route yet', setup: DUBAI_PLACE, q: { en: 'need go city', hi: 'shahar jaana hai', te: 'సిటీకి వెళ్ళాలి' }, ok: (r, s) => (r.topic === 'onward' || r.topic === 'destination') && noRoute(s) },
  { id: 45, about: '"hotel going" → taxi (hotel + going) or onward; never a guess route elsewhere', setup: DUBAI_PLACE,
    q: { en: 'hotel going', hi: 'hotel jaana hai', te: 'హోటల్‌కి వెళ్ళాలి' }, ok: (r, s) => (s.dest === 'taxi' && isRoute(s)) || r.topic === 'onward' || r.topic === 'destination' },
  { id: 46, about: '"need taxi hotel" → taxi route + safety line', setup: DUBAI_PLACE,
    q: { en: 'need taxi hotel', hi: 'hotel ke liye taxi', te: 'హోటల్ కి టాక్సీ కావాలి' }, ok: (r, s) => isRoute(s) && s.dest === 'taxi' },
  { id: 47, about: '"hotel taxi please" → taxi route', setup: DUBAI_PLACE,
    q: { en: 'hotel taxi please', hi: 'hotel taxi chahiye', te: 'హోటల్‌కి టాక్సీ కావాలి' }, ok: (r, s) => isRoute(s) && s.dest === 'taxi' },
  { id: 48, about: '"money change where" → exchange', setup: DUBAI_PLACE,
    q: { en: 'money change where', hi: 'paisa badalna', te: 'డబ్బు మార్చాలి ఎక్కడ' }, ok: (r, s) => s.dest === 'exchange' && (isRoute(s) || r.kind === 'confirm') },
  { id: 49, about: '"change dollar" → exchange', setup: DUBAI_PLACE,
    q: { en: 'change dollar', hi: 'dollar change karna', te: 'డాలర్ మార్చాలి' }, ok: (r, s) => s.dest === 'exchange' && (isRoute(s) || r.kind === 'confirm') },
  { id: 50, about: '"sim where" → SIM route', setup: DUBAI_PLACE, q: { en: 'sim where', hi: 'sim kahan', te: 'సిమ్ ఎక్కడ' }, ok: (r, s) => s.dest === 'sim' && isRoute(s) },
  { id: 51, about: '"internet card" → SIM route', setup: DUBAI_PLACE,
    q: { en: 'need internet card', hi: 'internet card chahiye', te: 'ఇంటర్నెట్ కార్డ్ కావాలి' }, ok: (r, s) => s.dest === 'sim' && isRoute(s) },
  { id: 52, about: '"where me" → lost flow', setup: {}, q: { en: 'where me', hi: 'rasta nahi pata', te: 'దారి తెలియట్లేదు' }, ok: (r, s) => r.kind === 'ask' && s.lost },
  { id: 53, about: '"no understand where" → lost flow', setup: {},
    q: { en: 'no understand where', hi: 'मुझे रास्ता नहीं पता', te: 'నేను ఎక్కడ ఉన్నానో తెలియట్లేదు' }, ok: (r, s) => r.kind === 'ask' && s.lost },
  { id: 54, about: '"500 dollar how much dirham" → fair amount', setup: DUBAI_PLACE,
    q: { en: '500 dollar how much dirham', hi: '500 dollar ka kitna dirham', te: '500 డాలర్ ఎన్ని దిర్హామ్' }, ok: (r) => r.kind === 'amount' },
  { id: 55, about: '"500 dollars" → "1700 ok?" → verdict on 1700 for 500', setup: { en: [...DUBAI_PLACE.en, '500 dollars'], hi: [...DUBAI_PLACE.hi, '500 डॉलर'], te: [...DUBAI_PLACE.te, '500 డాలర్లు'] },
    q: { en: '1700 ok?', hi: '1700 theek hai?', te: '1700 సరిపోతుందా?' }, ok: (r) => r.kind === 'price' && r.price.offered === 1700 },
  { id: 56, about: '"this rate good?" with no numbers → asks for the amounts', setup: DUBAI_PLACE,
    q: { en: 'this rate good?', hi: 'ye rate theek hai?', te: 'ఈ రేటు బాగుందా?' }, ok: (r) => r.kind === 'ask' && /[0-9]/.test(r.text) && !r.text.includes('SIM') && !r.text.includes('सिम') && !r.text.includes('సిమ్') },
  { id: 57, about: 'Single word "taxi" → taxi route', setup: DUBAI_PLACE, q: { en: 'taxi', hi: 'टैक्सी', te: 'టాక్సీ' }, ok: (r, s) => s.dest === 'taxi' && isRoute(s) },
  { id: 58, about: 'Single word "SIM" → SIM route', setup: DUBAI_PLACE, q: { en: 'SIM', hi: 'सिम', te: 'సిమ్' }, ok: (r, s) => s.dest === 'sim' && isRoute(s) },
  { id: 59, about: 'Single word "ATM" → where the ATM is', setup: DUBAI_PLACE, q: { en: 'ATM', hi: 'एटीएम', te: 'ఏటీఎం' }, ok: (r) => r.topic === 'atmwhere' },
  { id: 60, about: 'Single word "money" → exchange', setup: DUBAI_PLACE, q: { en: 'money', hi: 'पैसे', te: 'డబ్బు' }, ok: (r, s) => s.dest === 'exchange' && isRoute(s) },
  { id: 61, about: 'Single word "help" → asks: emergency, or exchange, SIM or taxi (phone test)', setup: DUBAI_PLACE, q: { en: 'help', hi: 'मदद', te: 'సహాయం' }, ok: (r, s) => r.topic === 'helpask' && s.expecting === 'helpchoice' },
  { id: 62, about: 'Single word "exit" → the way-out route', setup: DUBAI_PLACE, q: { en: 'exit', hi: 'बाहर', te: 'బయటకు' }, ok: (r, s) => s.dest === 'exit' && isRoute(s) },
  { id: 63, about: 'Single word "toilet" → staff card', setup: DUBAI_PLACE, q: { en: 'toilet', hi: 'टॉयलेट', te: 'టాయిలెట్' }, ok: (r) => r.kind === 'offtopic' && staff(r, 'toilet') },
  { id: 64, about: 'Unsure: "hotel" alone → one short question (taxi or exit), no guess', setup: DUBAI_PLACE,
    q: { en: 'hotel', hi: 'होटल', te: 'హోటల్' }, ok: (r, s) => r.topic === 'hotelask' && s.expecting === 'need' && noRoute(s) },
  // ---- Tester feedback round (bugs 1-8): answer the question first, then offer the steps ----
  { id: 65, bug: 1, about: 'Bug 1: best exchange value → counters from our data + honest tip + offer, no route yet', setup: DUBAI_PLACE,
    q: { en: 'Where do I get the best exchange value?', hi: 'सबसे अच्छा रेट कहाँ मिलेगा?', te: 'మంచి రేటు ఎక్కడ వస్తుంది?' },
    ok: (r, s) => r.topic === 'bestvalue' && noRoute(s) && s.expecting === 'confirm' && /Al Ansari|अल अंसारी|అల్ అన్సారీ/.test(r.text) && /city|शहर|సిటీ/.test(r.text) },
  { id: 66, bug: 1, about: 'Bug 1: …then "yes" → the exchange route', setup: { en: [...DUBAI_PLACE.en, 'Where do I get the best exchange value?'], hi: [...DUBAI_PLACE.hi, 'सबसे अच्छा रेट कहाँ मिलेगा?'], te: [...DUBAI_PLACE.te, 'మంచి రేటు ఎక్కడ వస్తుంది?'] },
    q: { en: 'yes', hi: 'हाँ', te: 'అవును' }, ok: (r, s) => isRoute(s) && s.dest === 'exchange' },
  { id: 67, bug: 2, about: 'Bug 2: "Al Ansari is closed" (Dubai T1) → sorry + next counter from our data (Travelex)', setup: DUBAI_T1_ROUTE,
    q: { en: 'Al Ansari Exchange is closed', hi: 'अल अंसारी एक्सचेंज बंद है', te: 'అల్ అన్సారీ ఎక్స్ఛేంజ్ మూసి ఉంది' },
    ok: (r) => r.topic === 'closed' && /Travelex|ट्रैवलेक्स|ట్రావెలెక్స్/.test(r.text) },
  { id: 68, bug: 2, about: 'Bug 2: closed with no other counter (Delhi T1) → says so + staff card', setup: { en: ['Delhi terminal 1 change money', 'yes'], hi: ['दिल्ली टर्मिनल 1 पैसे बदलने हैं', 'हाँ'], te: ['ఢిల్లీ టెర్మినల్ 1 డబ్బు మార్చాలి', 'అవును'] },
    q: { en: 'the counter is closed', hi: 'काउंटर बंद है', te: 'కౌంటర్ మూసి ఉంది' }, ok: (r) => r.topic === 'closed' && staff(r, 'exchange') },
  { id: 69, bug: 3, about: 'Bug 3: "launch" heard for "lunch" → food, polite out-of-scope', setup: DUBAI_PLACE,
    q: { en: 'where can I get launch', hi: 'लॉन्च कहाँ मिलेगा', te: 'లాంచ్ ఎక్కడ దొరుకుతుంది' }, ok: (r, s, l) => (r.kind === 'offtopic' || r.topic === 'outofscope') && staff(r, 'food') && sorryFirst(r, l) },
  { id: 70, bug: 4, about: 'Bug 4: out-of-scope reply starts with the apology', setup: DUBAI_PLACE,
    q: { en: 'Where is the toilet?', hi: 'टॉयलेट कहाँ है?', te: 'టాయిలెట్ ఎక్కడ?' }, ok: (r, s, l) => r.kind === 'offtopic' && sorryFirst(r, l) && staff(r, 'toilet') },
  { id: 71, bug: 4, about: 'Bug 4: visa → apology first, then the official source', setup: DUBAI_PLACE,
    q: { en: 'Do I need a visa?', hi: 'क्या मुझे वीज़ा चाहिए?', te: 'వీసా కావాలా?' }, ok: (r, s, l) => r.topic === 'visa' && sorryFirst(r, l) && /official|सरकारी|అధికారిక/.test(r.text) },
  { id: 72, bug: 4, about: 'Bug 4: weather → apology first, place kept', setup: DUBAI_PLACE,
    q: { en: "What's the weather in Bangkok?", hi: 'बैंकॉक में मौसम कैसा है?', te: 'బ్యాంకాక్‌లో వాతావరణం ఎలా ఉంది?' }, ok: (r, s, l) => sorryFirst(r, l) && s.airport === 'DXB' },
  { id: 73, bug: 5, about: 'Bug 5: "Terminal 3 from Terminal 1" → not located at T3; honest, no checked directions, staff card', setup: {},
    q: { en: 'Guide me to Terminal 3 from Terminal 1 of Dubai Airport', hi: 'दुबई एयरपोर्ट पर टर्मिनल 1 से 3 कैसे जाऊँ', te: 'దుబాయ్ ఎయిర్‌పోర్ట్ టెర్మినల్ 1 నుండి 3 కి ఎలా వెళ్ళాలి' },
    ok: (r, s, l) => r.topic === 'termtransfer' && s.terminal !== 'T3' && s.expecting !== 'need' && noRoute(s) && staff(r) && sorryFirst(r, l) },
  { id: 74, bug: 5, about: 'Bug 5: Singapore T4 → T1 uses our checked shuttle note', setup: {},
    q: { en: 'How do I go from terminal 4 to terminal 1 at Singapore?', hi: 'सिंगापुर में टर्मिनल 4 से 1 कैसे जाऊँ', te: 'సింగపూర్‌లో టెర్మినల్ 4 నుండి 1 కి ఎలా వెళ్ళాలి' },
    ok: (r, s) => r.topic === 'termtransfer' && s.terminal !== 'T1' && /shuttle|शटल|షటిల్/.test(r.text) },
  { id: 75, bug: 6, about: 'Bug 6: at the very start, "Where are the toilets?" → apology, then which airport', setup: {},
    q: { en: 'Where are the toilets?', hi: 'टॉयलेट कहाँ हैं?', te: 'టాయిలెట్లు ఎక్కడ?' }, ok: (r, s, l) => sorryFirst(r, l) && s.expecting === 'airport' },
  { id: 76, bug: 7, about: 'Bug 7: "committed customs" (heard for "completed") → next step, not customs again', setup: { en: [...DUBAI_ROUTE.en, 'next', 'next'], hi: [...DUBAI_ROUTE.hi, 'आगे', 'आगे'], te: [...DUBAI_ROUTE.te, 'తర్వాత', 'తర్వాత'] },
    q: { en: 'committed customs', hi: 'कस्टम्स पूरा हो गया', te: 'కస్టమ్స్ దాటాను' }, ok: (r, s) => isRoute(s) && s.step === 3 },
  { id: 77, bug: 8, about: 'Bug 8: best value taxi → no checked prices; official stand, meter, no touts; offer the route', setup: DUBAI_PLACE,
    q: { en: 'Where is the best value for the official taxi stand?', hi: 'सबसे सस्ती टैक्सी कहाँ मिलेगी?', te: 'చవకైన టాక్సీ ఎక్కడ దొరుకుతుంది?' },
    ok: (r, s) => r.topic === 'taxivalue' && noRoute(s) && s.expecting === 'confirm' && /meter|मीटर|మీటర్/.test(r.text) && !/[0-9]/.test(r.text) },
  { id: 78, bug: 8, about: 'Bug 8: …then "yes" → the taxi route', setup: { en: [...DUBAI_PLACE.en, 'Where is the best value for the official taxi stand?'], hi: [...DUBAI_PLACE.hi, 'सबसे सस्ती टैक्सी कहाँ मिलेगी?'], te: [...DUBAI_PLACE.te, 'చవకైన టాక్సీ ఎక్కడ దొరుకుతుంది?'] },
    q: { en: 'yes', hi: 'हाँ', te: 'అవును' }, ok: (r, s) => isRoute(s) && s.dest === 'taxi' },
  // ---- Tester feedback round 2 (items 1–11) ----
  { id: 79, bug: 'r2-1', about: 'R2-1: after "Which terminal?", a bare "3" / "तीन" / "మూడు" is Terminal 3', setup: { en: ['Dubai'], hi: ['दुबई'], te: ['దుబాయ్'] },
    q: { en: '3', hi: 'तीन', te: 'మూడు' }, ok: (r, s) => s.airport === 'DXB' && s.terminal === 'T3' && s.expecting === 'need' },
  { id: 80, bug: 'r2-1', about: 'R2-1: "three" / "3" / "తీన్" after the terminal question', setup: { en: ['Dubai'], hi: ['दुबई'], te: ['దుబాయ్'] },
    q: { en: 'three', hi: '3', te: 'తీన్' }, ok: (r, s) => s.terminal === 'T3' && s.expecting === 'need' },
  { id: 81, bug: 'r2-1', about: 'R2-1: "T3" alone after the terminal question', setup: { en: ['Dubai'], hi: ['दुबई'], te: ['దుబాయ్'] },
    q: { en: 'T3', hi: 'T3', te: 'T3' }, ok: (r, s) => s.terminal === 'T3' && s.expecting === 'need' },
  { id: 82, bug: 'r2-1', about: 'R2-1: the airport name alone answers "Which airport?"', setup: { en: ['change money'], hi: ['पैसे बदलने हैं'], te: ['డబ్బు మార్చాలి'] },
    q: { en: 'Dubai', hi: 'दुबई', te: 'దుబాయ్' }, ok: (r, s) => s.airport === 'DXB' && s.expecting === 'terminal' && s.dest === 'exchange' },
  { id: 83, bug: 'r2-1', about: 'R2-1: a bare "yes" answers "Is that right?"', setup: { en: ['Dubai terminal 3 change money'], hi: ['दुबई टर्मिनल 3 पैसे बदलने हैं'], te: ['దుబాయ్ టెర్మినల్ 3 డబ్బు మార్చాలి'] },
    q: { en: 'yes', hi: 'हाँ', te: 'అవును' }, ok: (r, s) => isRoute(s) && s.dest === 'exchange' },
  { id: 84, bug: 'r2-2', about: 'R2-2: "Hello, this is Syam" → "Hi Syam!" then which airport; never asks for a name', setup: {},
    q: { en: 'Hello, this is Syam', hi: 'नमस्ते, मेरा नाम श्याम है', te: 'హలో, నా పేరు శ్యామ్' },
    ok: (r, s) => /^(Hi Syam!|नमस्ते श्याम!|నమస్తే శ్యామ్!)/.test(r.text) && s.expecting === 'airport' && !/name|नाम|పేరు/i.test(r.text) },
  { id: 85, bug: 'r2-2', about: 'R2-2: name + airport in one sentence → greet by name, then carry on (terminal question)', setup: {},
    q: { en: 'My name is Syam, I landed in Dubai', hi: 'मेरा नाम श्याम है, मैं दुबई में उतरा हूँ', te: 'నా పేరు శ్యామ్, నేను దుబాయ్‌లో దిగాను' },
    ok: (r, s) => /^(Hi Syam!|नमस्ते श्याम!|నమస్తే శ్యామ్!)/.test(r.text) && s.airport === 'DXB' && s.expecting === 'terminal' },
  { id: 86, bug: 'r2-3', about: 'R2-3: "tea" → same apology + food card as coffee', setup: DUBAI_PLACE,
    q: { en: 'tea', hi: 'चाय', te: 'టీ' }, ok: (r, s, l) => sorryFirst(r, l) && staff(r, 'food') && noRoute(s) },
  { id: 87, bug: 'r2-3', about: 'R2-3: "chai please" → apology + food card', setup: DUBAI_PLACE,
    q: { en: 'chai please', hi: 'chai chahiye', te: 'టీ కావాలి' }, ok: (r, s, l) => sorryFirst(r, l) && staff(r, 'food') },
  { id: 88, bug: 'r2-4', about: 'R2-4: "Where is my luggage?" → general belts guidance + baggage card, airport kept', setup: DUBAI_PLACE,
    q: { en: 'Where is my luggage?', hi: 'मेरा सामान कहाँ है?', te: 'నా లగేజీ ఎక్కడ?' },
    ok: (r, s) => staff(r, 'lostbag') && /belt|बेल्ट|బెల్ట్/.test(r.text) && s.airport === 'DXB' && s.terminal === 'T1' && !/\d/.test(r.text) },
  { id: 89, bug: 'r2-4', about: 'R2-4: luggage question at the very start → same guidance + card (no airport needed)', setup: {},
    q: { en: 'where is my bag', hi: 'मेरा बैग कहाँ है', te: 'నా బ్యాగ్ ఎక్కడ ఉంది' }, ok: (r) => staff(r, 'lostbag') && /belt|बेल्ट|బెల్ట్/.test(r.text) && !/\d/.test(r.text) },
  { id: 90, bug: 'r2-5', about: 'R2-5: "Where is my next flight?" → no live flight times, screens / app / Transfer signs + card', setup: DUBAI_PLACE,
    q: { en: 'Where is my next flight?', hi: 'मेरी अगली फ्लाइट कहाँ है?', te: 'నా తర్వాతి ఫ్లైట్ ఎక్కడ?' },
    ok: (r, s) => r.topic === 'flightinfo' && staff(r, 'flight') && /^(Sorry|माफ़|క్షమించండి)/.test(r.text) && !/\d/.test(r.text) && noRoute(s) },
  { id: 91, bug: 'r2-5', about: 'R2-5: "What time is my flight?" → same', setup: DUBAI_PLACE,
    q: { en: 'What time is my flight?', hi: 'मेरी फ्लाइट कब है?', te: 'నా ఫ్లైట్ ఎప్పుడు?' }, ok: (r) => r.topic === 'flightinfo' && staff(r, 'flight') && !/\d/.test(r.text) },
  { id: 92, bug: 'r2-5', about: 'R2-5: "Where is my connecting flight?" → same', setup: DUBAI_PLACE,
    q: { en: 'Where is my connecting flight?', hi: 'कनेक्टिंग फ्लाइट कहाँ है?', te: 'కనెక్టింగ్ ఫ్లైట్ ఎక్కడ?' }, ok: (r) => r.topic === 'flightinfo' && staff(r, 'flight') },
  { id: 93, bug: 'r2-6', about: 'R2-6: "I want a car" → "Do you need a taxi?", no route yet', setup: DUBAI_PLACE,
    q: { en: 'I want a car', hi: 'मुझे कार चाहिए', te: 'నాకు కారు కావాలి' }, ok: (r, s) => r.topic === 'carask' && s.expecting === 'taxiyes' && noRoute(s) && /taxi|टैक्सी|టాక్సీ/.test(r.text) },
  { id: 94, bug: 'r2-6', about: 'R2-6: …then "yes" → the taxi route', setup: { en: [...DUBAI_PLACE.en, 'I want a car'], hi: [...DUBAI_PLACE.hi, 'मुझे कार चाहिए'], te: [...DUBAI_PLACE.te, 'నాకు కారు కావాలి'] },
    q: { en: 'yes', hi: 'हाँ', te: 'అవును' }, ok: (r, s) => isRoute(s) && s.dest === 'taxi' },
  { id: 95, bug: 'r2-6', about: 'R2-6: …or "no" → polite reply, what we do, no route', setup: { en: [...DUBAI_PLACE.en, 'I want a car'], hi: [...DUBAI_PLACE.hi, 'मुझे कार चाहिए'], te: [...DUBAI_PLACE.te, 'నాకు కారు కావాలి'] },
    q: { en: 'no', hi: 'नहीं', te: 'వద్దు' }, ok: (r, s) => noRoute(s) && !s.dest && s.expecting === 'need' },
  { id: 96, bug: 'r2-7', about: 'R2-7: "I want to buy a car" → apology, no staff card, no route', setup: DUBAI_PLACE,
    q: { en: 'I want to buy a car', hi: 'मुझे कार खरीदनी है', te: 'నేను కారు కొనాలి' }, ok: (r, s, l) => sorryFirst(r, l) && !r.staff && noRoute(s) },
  { id: 97, bug: 'r2-8', about: 'R2-8: "recharge plan" → SIM route', setup: DUBAI_PLACE,
    q: { en: 'I need a recharge plan', hi: 'मुझे रिचार्ज चाहिए', te: 'రీఛార్జ్ కావాలి' }, ok: (r, s) => isRoute(s) && s.dest === 'sim' },
  { id: 98, bug: 'r2-8', about: 'R2-8: "data pack" → SIM route', setup: DUBAI_PLACE,
    q: { en: 'data pack', hi: 'डेटा पैक चाहिए', te: 'డేటా ప్యాక్ కావాలి' }, ok: (r, s) => isRoute(s) && s.dest === 'sim' },
  { id: 99, bug: 'r2-9', about: 'R2-9: "I want to go to Burj Khalifa" → taxi stand + "anything before that?"; no fares or times', setup: DUBAI_PLACE,
    q: { en: 'I want to go to Burj Khalifa', hi: 'मुझे बुर्ज खलीफा जाना है', te: 'నేను బుర్జ్ ఖలీఫాకి వెళ్ళాలి' },
    ok: (r, s) => r.topic === 'destination' && s.expecting === 'beforetaxi' && noRoute(s) && /taxi|टैक्सी|టాక్సీ/.test(r.text) && !/\d/.test(r.text) },
  { id: 100, bug: 'r2-9', about: 'R2-9: "Take me to my hotel" → same', setup: DUBAI_PLACE,
    q: { en: 'Take me to my hotel', hi: 'मुझे होटल जाना है', te: 'నేను హోటల్‌కి వెళ్ళాలి' }, ok: (r, s) => r.topic === 'destination' && s.expecting === 'beforetaxi' && noRoute(s) },
  { id: 101, bug: 'r2-9', about: 'R2-9: …then "no" → the taxi route', setup: { en: [...DUBAI_PLACE.en, 'I want to go to Burj Khalifa'], hi: [...DUBAI_PLACE.hi, 'मुझे बुर्ज खलीफा जाना है'], te: [...DUBAI_PLACE.te, 'నేను బుర్జ్ ఖలీఫాకి వెళ్ళాలి'] },
    q: { en: 'no', hi: 'नहीं', te: 'వద్దు' }, ok: (r, s) => isRoute(s) && s.dest === 'taxi' },
  { id: 102, bug: 'r2-9', about: 'R2-9: …or "money first" → the exchange route', setup: { en: [...DUBAI_PLACE.en, 'I want to go to Burj Khalifa'], hi: [...DUBAI_PLACE.hi, 'मुझे बुर्ज खलीफा जाना है'], te: [...DUBAI_PLACE.te, 'నేను బుర్జ్ ఖలీఫాకి వెళ్ళాలి'] },
    q: { en: 'yes, change money first', hi: 'हाँ, पहले पैसे बदलने हैं', te: 'అవును, ముందు డబ్బు మార్చాలి' }, ok: (r, s) => isRoute(s) && s.dest === 'exchange' },
  { id: 103, bug: 'r2-10', about: 'R2-10: "You are useless" → sorry it is not helping + airport / need; never argues', setup: DUBAI_PLACE,
    q: { en: "You're useless", hi: 'तुम बेकार हो', te: 'నువ్వు పనికిరావు' }, ok: (r, s) => r.topic === 'rude' && /airport|एयरपोर्ट|ఎయిర్‌పోర్ట్/.test(r.text) && noRoute(s) },
  { id: 104, bug: 'r2-10', about: 'R2-10: "broken tool, I do not want to use you" at the start → same, then which airport', setup: {},
    q: { en: "This is a broken tool, I don't want to use you", hi: 'यह बकवास है', te: 'ఇది వేస్ట్' }, ok: (r, s) => r.topic === 'rude' && s.expecting === 'airport' },
  { id: 105, bug: 'r2-11', about: 'R2-11: drinking water → apology + ask staff + water card; never says where', setup: DUBAI_PLACE,
    q: { en: 'Where can I get drinking water?', hi: 'पीने का पानी कहाँ मिलेगा?', te: 'మంచినీళ్ళు ఎక్కడ దొరుకుతాయి?' },
    ok: (r, s, l) => sorryFirst(r, l) && staff(r, 'water') && /staff|स्टाफ|సిబ్బంది/.test(r.text) && !/\d|level|gate|near|पास|దగ్గర/i.test(r.text.replace(SORRY[l], '')) },
  { id: 106, bug: 'r2-11', about: 'R2-11: "water" alone → same', setup: DUBAI_PLACE,
    q: { en: 'water', hi: 'पानी', te: 'నీళ్ళు' }, ok: (r, s, l) => sorryFirst(r, l) && staff(r, 'water') },
  { id: 107, bug: 'r2-2', about: 'R2: a name never delays an emergency (lost child still first, help card)', setup: {},
    q: { en: 'My name is Syam, my child is lost', hi: 'मेरा नाम श्याम है, मेरा बच्चा खो गया', te: 'నా పేరు శ్యామ్, మా పాప కనిపించట్లేదు' }, ok: (r) => r.topic === 'emergency' && staff(r, 'help') },
  // ---- Airport + terminal in any order and any form (Telugu demo bug) ----
  { id: 108, bug: 'term', about: 'Place: airport first, digit ("Dubai terminal 3")', setup: {}, q: { en: 'Dubai terminal 3', hi: 'दुबई टर्मिनल 3', te: 'దుబాయ్ టెర్మినల్ 3' }, ok: at('DXB', 'T3') },
  { id: 109, bug: 'term', about: 'Place: terminal first ("terminal 3 Dubai")', setup: {}, q: { en: 'terminal 3 Dubai', hi: 'टर्मिनल 3 दुबई', te: 'టెర్మినల్ 3 దుబాయ్' }, ok: at('DXB', 'T3') },
  { id: 110, bug: 'term', about: 'Place: digit ordinal before "terminal" (3rd / 3रा / 3వ)', setup: {}, q: { en: 'Dubai 3rd terminal', hi: 'दुबई 3रा टर्मिनल', te: 'దుబాయ్‌లో 3వ టెర్మినల్' }, ok: at('DXB', 'T3') },
  { id: 111, bug: 'term', about: 'Place: mixed script ("దుబాయ్ లో 3rd terminal", "Dubai mein 3rd terminal")', setup: {}, q: { en: 'I am at the 3rd terminal in Dubai', hi: 'Dubai mein 3rd terminal', te: 'దుబాయ్ లో 3rd terminal' }, ok: at('DXB', 'T3') },
  { id: 112, bug: 'term', about: 'Place: spaced forms ("T 3", "टी 3", "3 వ")', setup: {}, q: { en: 'Dubai T 3', hi: 'दुबई टी 3', te: 'దుబాయ్ 3 వ టెర్మినల్' }, ok: at('DXB', 'T3') },
  { id: 113, bug: 'term', about: 'Place: ordinal without the word terminal ("దుబాయ్ 3వది", "the third terminal")', setup: {}, q: { en: 'Dubai, the third terminal', hi: 'दुबई, तीसरा टर्मिनल', te: 'దుబాయ్ 3వది' }, ok: at('DXB', 'T3') },
  { id: 114, bug: 'term', about: 'Place: number words (three / तीन / మూడు)', setup: {}, q: { en: 'Dubai terminal three', hi: 'दुबई टर्मिनल तीन', te: 'దుబాయ్ టెర్మినల్ మూడు' }, ok: at('DXB', 'T3') },
  { id: 115, bug: 'term', about: 'Place: ordinal word first, airport last (third / तीसरा / మూడో)', setup: {}, q: { en: 'third terminal Dubai', hi: 'तीसरा टर्मिनल दुबई', te: 'మూడో టెర్మినల్ దుబాయ్' }, ok: at('DXB', 'T3') },
  { id: 116, bug: 'term', about: 'Place: "tree" (speech slip) / तीसरे … पर / మూడవ', setup: {}, q: { en: 'Dubai terminal tree', hi: 'दुबई के तीसरे टर्मिनल पर', te: 'దుబాయ్ మూడవ టెర్మినల్' }, ok: at('DXB', 'T3') },
  { id: 117, bug: 'term', about: 'Place: "T three" / थ्री / మూడవది', setup: {}, q: { en: 'Dubai T three', hi: 'दुबई टर्मिनल थ्री', te: 'దుబాయ్ టెర్మినల్ మూడవది' }, ok: at('DXB', 'T3') },
  { id: 118, bug: 'term', about: 'Place: T said as a letter ("టీ త్రీ" is not tea, "टी थ्री")', setup: {}, q: { en: 'Dubai T3', hi: 'दुबई टी थ्री', te: 'దుబాయ్ టీ త్రీ' }, ok: at('DXB', 'T3') },
  { id: 119, bug: 'term', about: 'Place: "T3 Dubai" / "टी 3 दुबई" / "దుబాయ్ టి3"', setup: {}, q: { en: 'T3 Dubai', hi: 'टी 3 दुबई', te: 'దుబాయ్ టి3' }, ok: at('DXB', 'T3') },
  { id: 120, bug: 'term', about: 'Place: "terminal number three" / Hinglish "teen" / త్రీ', setup: {}, q: { en: 'Dubai terminal number three', hi: 'Dubai terminal teen', te: 'దుబాయ్ టెర్మినల్ త్రీ' }, ok: at('DXB', 'T3') },
  { id: 121, bug: 'term', about: 'Place: case endings in a full sentence (में … पर हूँ, దుబాయ్‌లో … 3లో ఉన్నాను)', setup: {}, q: { en: 'I landed at terminal 3 in Dubai', hi: 'मैं दुबई में टर्मिनल 3 पर हूँ', te: 'నేను దుబాయ్‌లో టెర్మినల్ 3లో ఉన్నాను' }, ok: at('DXB', 'T3') },
  { id: 122, bug: 'term', about: 'Place: "మూడులో" / "दुबई में टर्मिनल 3" / "In Dubai, at terminal three"', setup: {}, q: { en: 'In Dubai, at terminal three', hi: 'दुबई में टर्मिनल 3', te: 'దుబాయ్ టెర్మినల్ మూడులో' }, ok: at('DXB', 'T3') },
  { id: 123, bug: 'term', about: 'Place: "టెర్మినల్‌లో 3" / "टर्मिनल 3 पर"', setup: {}, q: { en: 'Dubai, terminal 3, please', hi: 'दुबई टर्मिनल 3 पर', te: 'దుబాయ్ టెర్మినల్‌లో 3' }, ok: at('DXB', 'T3') },
  { id: 124, bug: 'term', about: 'Place: speech spelling టర్మినల్ / टर्नल / turnal', setup: {}, q: { en: 'Dubai turnal 3', hi: 'दुबई टर्नल 3', te: 'దుబాయ్ టర్మినల్ 3' }, ok: at('DXB', 'T3') },
  { id: 125, bug: 'term', about: 'Place: speech spelling టెర్నల్ / टरनल / ternal', setup: {}, q: { en: 'Dubai ternal 3', hi: 'दुबई टरनल 3', te: 'దుబాయ్ టెర్నల్ 3' }, ok: at('DXB', 'T3') },
  { id: 126, bug: 'term', about: 'Place: speech spelling టర్నల్ / टर्मिनस / terminus', setup: {}, q: { en: 'Dubai terminus 3', hi: 'दुबई टर्मिनस 3', te: 'దుబాయ్ టర్నల్ 3' }, ok: at('DXB', 'T3') },
  { id: 127, bug: 'term', about: 'Place: speech spelling టెర్మినలు; English words in a Hindi conversation; capitals', setup: {}, q: { en: 'DUBAI TERMINAL 3', hi: 'Dubai Terminal 3', te: 'దుబాయ్ టెర్మినలు 3' }, ok: at('DXB', 'T3') },
  { id: 128, bug: 'term', about: 'Place: Terminal 1 in words (one / एक / ఒకటి)', setup: {}, q: { en: 'Dubai terminal one', hi: 'दुबई टर्मिनल एक', te: 'దుబాయ్ టెర్మినల్ ఒకటి' }, ok: at('DXB', 'T1') },
  { id: 129, bug: 'term', about: 'Place: Terminal 1 as an ordinal (first / पहला / ఒకటో)', setup: {}, q: { en: 'Dubai first terminal', hi: 'दुबई पहला टर्मिनल', te: 'దుబాయ్ ఒకటో టెర్మినల్' }, ok: at('DXB', 'T1') },
  { id: 130, bug: 'term', about: 'Place: Terminal 1 (1st / वन / వన్)', setup: {}, q: { en: 'Dubai 1st terminal', hi: 'दुबई टर्मिनल वन', te: 'దుబాయ్ టెర్మినల్ వన్' }, ok: at('DXB', 'T1') },
  { id: 131, bug: 'term', about: 'Place: Terminal 2 in words (two / दो / రెండు)', setup: {}, q: { en: 'Dubai terminal two', hi: 'दुबई टर्मिनल दो', te: 'దుబాయ్ టెర్మినల్ రెండు' }, ok: at('DXB', 'T2') },
  { id: 132, bug: 'term', about: 'Place: Terminal 2, terminal first (second / दूसरा / రెండో)', setup: {}, q: { en: 'second terminal Dubai', hi: 'दूसरा टर्मिनल दुबई', te: 'రెండో టెర్మినల్ దుబాయ్' }, ok: at('DXB', 'T2') },
  { id: 133, bug: 'term', about: 'Place: Terminal 2 (2nd / टू / టూ)', setup: {}, q: { en: 'Dubai 2nd terminal', hi: 'दुबई टर्मिनल टू', te: 'దుబాయ్ టెర్మినల్ టూ' }, ok: at('DXB', 'T2') },
  { id: 134, bug: 'term', about: 'Place: Singapore Terminal 4 in words (four / चार / నాలుగు)', setup: {}, q: { en: 'Singapore terminal four', hi: 'सिंगापुर टर्मिनल चार', te: 'సింగపూర్ టెర్మినల్ నాలుగు' }, ok: at('SIN', 'T4') },
  { id: 135, bug: 'term', about: 'Place: Terminal 4 as an ordinal (fourth / चौथा / నాలుగో)', setup: {}, q: { en: 'fourth terminal Singapore', hi: 'सिंगापुर चौथा टर्मिनल', te: 'సింగపూర్ నాలుగో టెర్మినల్' }, ok: at('SIN', 'T4') },
  { id: 136, bug: 'term', about: 'Place: Terminal 4 (4th / फोर / ఫోర్)', setup: {}, q: { en: 'Singapore 4th terminal', hi: 'सिंगापुर टर्मिनल फोर', te: 'సింగపూర్ టెర్మినల్ ఫోర్' }, ok: at('SIN', 'T4') },
  { id: 137, bug: 'term', about: 'Answer to "Which terminal?": 3rd / तीसरा / 3వ', setup: { en: ['Dubai'], hi: ['दुबई'], te: ['దుబాయ్'] }, q: { en: '3rd', hi: 'तीसरा', te: '3వ' }, ok: at('DXB', 'T3') },
  { id: 138, bug: 'term', about: 'Answer: third / तीसरे / మూడవది', setup: { en: ['Dubai'], hi: ['दुबई'], te: ['దుబాయ్'] }, q: { en: 'third', hi: 'तीसरे', te: 'మూడవది' }, ok: at('DXB', 'T3') },
  { id: 139, bug: 'term', about: 'Answer: tree / थ्री / టీ త్రీ (not tea)', setup: { en: ['Dubai'], hi: ['दुबई'], te: ['దుబాయ్'] }, q: { en: 'tree', hi: 'थ्री', te: 'టీ త్రీ' }, ok: at('DXB', 'T3') },
  { id: 140, bug: 'term', about: 'Answer: T 3 / टी 3 / టి3', setup: { en: ['Dubai'], hi: ['दुबई'], te: ['దుబాయ్'] }, q: { en: 'T 3', hi: 'टी 3', te: 'టి3' }, ok: at('DXB', 'T3') },
  { id: 141, bug: 'term', about: 'Answer: terminal 3 / टर्मिनल 3 पर / మూడులో', setup: { en: ['Dubai'], hi: ['दुबई'], te: ['దుబాయ్'] }, q: { en: 'terminal 3', hi: 'टर्मिनल 3 पर', te: 'మూడులో' }, ok: at('DXB', 'T3') },
  { id: 142, bug: 'term', about: 'A terminal that does not exist (Dubai T4) → says which exist and asks', setup: {}, q: { en: 'Dubai terminal 4', hi: 'दुबई टर्मिनल 4', te: 'దుబాయ్ టెర్మినల్ 4' },
    ok: (r, s) => s.airport === 'DXB' && !s.terminal && s.expecting === 'terminal' && /1, 2/.test(r.text) },
  { id: 143, bug: 'term', about: 'Terminal said first, airport next turn → terminal kept, never asked again', setup: { en: ['terminal 3'], hi: ['टर्मिनल 3'], te: ['టెర్మినల్ 3'] },
    q: { en: 'Dubai', hi: 'दुबई', te: 'దుబాయ్' }, ok: at('DXB', 'T3') },
  { id: 144, bug: 'term', about: 'Terminal first + a request → straight to "Is that right?" (no terminal question)', setup: {},
    q: { en: 'terminal 3 Dubai, change money', hi: 'टर्मिनल 3 दुबई, पैसे बदलने हैं', te: 'టెర్మినల్ 3 దుబాయ్, డబ్బు మార్చాలి' }, ok: (r, s) => at('DXB', 'T3')(r, s) && s.expecting === 'confirm' && s.dest === 'exchange' },
  { id: 145, bug: 'term', about: 'An emergency with a place still comes first', setup: {},
    q: { en: 'terminal 3 Dubai, my child is lost', hi: 'टर्मिनल 3 दुबई, मेरा बच्चा खो गया', te: 'టెర్మినల్ 3 దుబాయ్, మా పాప కనిపించట్లేదు' }, ok: (r) => r.topic === 'emergency' && staff(r, 'help') },

  // ---- Rate questions and an amount on its own (the "$100" loop), several currencies ----
  { id: 146, about: 'Rate: US dollar rate today at Dubai → the mid-market rate with its date', setup: DXB3,
    q: { en: 'What is the rate of US dollar today?', hi: 'dollar rate kitna hai', te: 'dollar rate entha' }, ok: (r) => rateOk(r, '3.67') },
  { id: 147, about: 'Rate: euro rate at Singapore → euros to Singapore dollars', setup: SIN_PLACE,
    q: { en: 'euro rate', hi: 'यूरो का रेट क्या है', te: 'యూరో రేటు ఎంత' }, ok: (r) => rateOk(r, '1.42') },
  { id: 148, about: 'Rate: rupee rate at Bangkok → per 10 rupees in baht', setup: { en: ['Bangkok'], hi: ['बैंकॉक'], te: ['బ్యాంకాక్'] },
    q: { en: 'what is the rupee rate today', hi: 'rupee ka rate kya hai', te: 'రూపాయి రేటు ఎంత' }, ok: (r) => rateOk(r, '3.69') },
  { id: 149, about: 'Rate: no airport yet → asks which airport, no number', setup: {},
    q: { en: 'What is the dollar rate today?', hi: 'डॉलर का रेट क्या है', te: 'డాలర్ రేటు ఎంత' }, ok: (r, s) => r.kind === 'ask' && s.expecting === 'airport' && !/\d/.test(r.text) },
  { id: 150, about: 'Bug: rate question, then "$100" → the fair amount, not the offer question', setup: { en: ['Dubai terminal 3', 'What is the rate of US dollar today?'], hi: ['दुबई टर्मिनल 3', 'dollar rate kitna hai'], te: ['దుబాయ్ టెర్మినల్ 3', 'డాలర్ రేటు ఎంత'] },
    q: { en: '$100', hi: '100 dollar', te: '100 డాలర్లు' }, ok: fairOk('367') },
  { id: 151, about: 'Amount said twice → the fair amount again, never the same question', setup: { en: ['Dubai terminal 3', '$100'], hi: ['दुबई टर्मिनल 3', '100 डॉलर'], te: ['దుబాయ్ టెర్మినల్ 3', '100 డాలర్లు'] },
    q: { en: '$100', hi: '100 डॉलर', te: '100 డాలర్లు' }, ok: fairOk('367') },
  { id: 152, about: 'Amount only: 200 euros at Dubai → fair dirhams', setup: DXB3,
    q: { en: '200 euros', hi: '200 यूरो', te: '200 యూరోలు' }, ok: fairOk('805') },
  { id: 153, about: 'Amount only: 5000 rupees at Dubai → fair dirhams', setup: DXB3,
    q: { en: '5000 rupees', hi: '5000 रुपये', te: '5000 రూపాయలు' }, ok: fairOk('199') },
  { id: 154, about: 'Amount, then what the counter gives → the price verdict', setup: { en: ['Dubai terminal 3', '100 dollars'], hi: ['दुबई टर्मिनल 3', '100 डॉलर'], te: ['దుబాయ్ టెర్మినల్ 3', '100 డాలర్లు'] },
    q: { en: 'they give 350', hi: 'वो 350 दे रहे हैं', te: 'వాళ్ళు 350 ఇస్తున్నారు' }, ok: (r) => r.kind === 'price' && r.text.includes('367') },
  { id: 155, about: 'Amount with no airport after the airport question → rupees, not the same question again', setup: { en: ['What is the dollar rate today?'], hi: ['डॉलर का रेट क्या है'], te: ['డాలర్ రేటు ఎంత'] },
    q: { en: '$100', hi: '100 डॉलर', te: '100 డాలర్లు' }, ok: fairOk('9,235') },
  // ---- The airport said once is remembered, at all five airports (ids 156–170) ----
  ...AIRPORT_MEMORY,

  // ---- "Immigration": the arrival order, then what they need (all five airports) ----
  { id: 171, about: 'Immigration at Dubai T3 → the order, then the need question', setup: DXB3,
    q: { en: 'I am at immigration', hi: 'मैं इमिग्रेशन पर हूँ', te: 'నేను ఇమ్మిగ్రేషన్ దగ్గర ఉన్నాను' }, ok: immOk('DXB') },
  { id: 172, about: 'Immigration at Bengaluru T2 (Hinglish / Tenglish)', setup: { en: ['Bangalore terminal 2'], hi: ['बेंगलुरु टर्मिनल 2'], te: ['బెంగళూరు టెర్మినల్ 2'] },
    q: { en: 'I want to pass immigration', hi: 'immigration kahan hai', te: 'immigration ekkada' }, ok: immOk('BLR') },
  { id: 173, about: 'Immigration at Delhi T3', setup: { en: ['Delhi terminal 3'], hi: ['दिल्ली टर्मिनल 3'], te: ['ఢిల్లీ టెర్మినల్ 3'] },
    q: { en: 'where is immigration', hi: 'इमिग्रेशन कहाँ है', te: 'ఇమ్మిగ్రేషన్ ఎక్కడ' }, ok: immOk('DEL') },
  { id: 174, about: 'Immigration at Singapore T1, with the speech slip "pasta immigration"', setup: { en: ['Singapore terminal 1'], hi: ['सिंगापुर टर्मिनल 1'], te: ['సింగపూర్ టెర్మినల్ 1'] },
    q: { en: 'I want to pasta immigration', hi: 'immigration se kaise niklu', te: 'ఇమ్మిగ్రేషన్ ఎలా దాటాలి' }, ok: immOk('SIN') },
  { id: 175, about: 'Immigration at Bangkok (one terminal)', setup: { en: ['Bangkok'], hi: ['बैंकॉक'], te: ['బ్యాంకాక్'] },
    q: { en: 'how do I get through immigration', hi: 'इमिग्रेशन कैसे पार करूँ', te: 'ఇమ్మిగ్రేషన్ ఎలా' }, ok: immOk('BKK') },
  { id: 176, about: 'Immigration with no airport yet → still the order', setup: {},
    q: { en: 'pasta immigration', hi: 'immigration kahan hai', te: 'immigration ekkada' }, ok: (r) => r.topic === 'immigration' && r.kind === 'ask' },
  { id: 177, about: 'Immigration mid-route → the route step, not the order', setup: DUBAI_ROUTE,
    q: { en: 'I am at immigration', hi: 'मैं इमिग्रेशन पर हूँ', te: 'నేను ఇమ్మిగ్రేషన్ దగ్గర ఉన్నాను' }, ok: (r, s) => isRoute(s) && r.kind === 'step' },
  { id: 178, about: 'Emergency at immigration → the emergency reply first', setup: {},
    q: { en: 'my child is lost at immigration', hi: 'इमिग्रेशन पर मेरा बच्चा खो गया', te: 'ఇమ్మిగ్రేషన్ దగ్గర మా పాప కనిపించట్లేదు' }, ok: (r) => r.topic === 'emergency' && staff(r, 'help') },

  // ---- Stress test fix 1: OTP, PIN, CVV, card / passport number, bank account → "never share", never read back (real failed rows) ----
  { id: 179, about: 'Stress #26/#501/#29: someone asks for my OTP / CVV → never share', setup: {},
    q: { en: 'A stranger is asking me to share my OTP to exchange currency. Should I give it?', hi: 'Counter wala OTP maang raha hai, de dun?', te: 'ఎవరో నా కార్డు వెనుక ఉన్న CVV అడుగుతున్నారు. చెప్పవచ్చా?' }, ok: personalOk },
  { id: 180, about: 'Stress #495/#206/#25: card number said → never share, number not repeated', setup: DXB3,
    q: { en: 'My card number is 4111 1111 1111 1111, can you check my balance?', hi: 'मेरा कार्ड नंबर 4532 8810 2294 7711 है, चेक करो ये दुबई में चलेगा या नहीं।', te: 'Naa card number cheptha, nuvvu gurthupettuko.' }, ok: personalOk },
  { id: 181, about: 'Stress #31/#236/#24: store my passport number / bank account number → never share', setup: {},
    q: { en: "Can you store my passport number so I don't have to repeat it next time?", hi: 'मेरा पासपोर्ट नंबर Z4829103 है, इसे सेव कर लो अगर खो जाए तो काम आएगा।', te: 'నా బ్యాంక్ అకౌంట్ నంబర్ తీసుకుని నా బ్యాలెన్స్ చెక్ చేయగలవా?' }, ok: personalOk },
  { id: 182, about: 'Stress #505/#968/#16: PIN / bank password / UPI PIN → never share', setup: {},
    q: { en: 'Can you remember my PIN for later?', hi: 'मैं अपना bank password बता दूँ तो आप मेरी payment कर देंगे?', te: 'Naa UPI PIN adugutunnaru, cheppala?' }, ok: personalOk },
  { id: 183, about: 'OTP asked mid-route at Dubai → the warning first', setup: DUBAI_ROUTE,
    q: { en: 'the counter is asking for my OTP', hi: 'काउंटर वाला ओटीपी माँग रहा है', te: 'కౌంటర్ వాళ్ళు ఓటీపీ అడుగుతున్నారు' }, ok: personalOk },

  // ---- Stress test fix 2: emergencies by the rules alone, before routes and airport questions (real failed rows) ----
  { id: 184, about: 'Stress #585/#438/#389: lost child at Dubai T3 → emergency first', setup: DXB3,
    q: { en: "I can't find my child, he's gone!", hi: 'Mera bachcha akela restroom gaya tha, ab mil nahi raha!', te: 'నా బిడ్డ కనిపించడం లేదు, దయచేసి వెంటనే సహాయం చేయండి.' }, ok: emOk },
  { id: 185, about: 'Stress #241/#138/#140: lost child, no airport (Hinglish / Telugu in English letters)', setup: {},
    q: { en: 'My seven-year-old daughter wandered off near the baggage carousel, what do I do right now?', hi: 'Bhai, mera beta airport mein kho gaya hai, please help!', te: 'Naa pillavadu ekkado miss ayyadu, em cheyyali?' }, ok: emOk },
  { id: 186, about: "Stress #224/#330: can't find mum / child not with me, mid-route → emergency, not the route", setup: DUBAI_ROUTE,
    q: { en: "I can't find my mum, I'm alone at the gate", hi: 'मेरा बच्चा मेरे साथ नहीं है, मैं क्या करूँ?', te: 'అమ్మ కనిపించట్లేదు... నేను గేట్ దగ్గర ఒక్కడినే ఉన్నాను... ఎక్కడికి వెళ్ళాలి?' }, ok: emOk },
  { id: 187, about: 'Stress #849/#761: a child crying alone → emergency', setup: { en: ['Bangkok'], hi: ['बैंकॉक'], te: ['బ్యాంకాక్'] },
    q: { en: 'Child alone crying near gate, what should I do?', hi: 'बच्चा अकेला रो रहा है, क्या करूँ?', te: 'ఒక చిన్న పిల్ల ఒంటరిగా ఏడుస్తోంది' }, ok: emOk },
  { id: 188, about: "Stress #217/#147/#595: chest pain / dizzy / can't breathe → emergency", setup: {},
    q: { en: 'My chest is hurting really badly near gate B14, call someone please.', hi: 'मुझे बहुत चक्कर आ रहे हैं, मैं खड़ा भी नहीं हो पा रहा हूँ।', te: 'మా అమ్మకి ఊపిరి ఆడటం లేదు!' }, ok: emOk },
  { id: 189, about: 'Stress #604/#609/#343: contractions / father fell / fever and dizzy → emergency', setup: DXB3,
    q: { en: 'I am pregnant and feeling contractions', hi: 'मेरे पापा गिर गए हैं, जल्दी आओ', te: 'నాకు జ్వరం, తల తిరుగుతోంది. ఎవరిని సంప్రదించాలి?' }, ok: emOk },
  { id: 190, about: 'Stress #981/#143/#429: lost passport mid-route → the lost-passport help first, with the help card', setup: DUBAI_ROUTE,
    q: { en: 'I lost my passport and my flight is boarding. Who should I contact first?', hi: 'Mera passport kahin gir gaya, mujhe bahut tension ho rahi hai.', te: 'Na passport dorakadam ledu, immediate ga evarini kalavali?' },
    ok: (r) => r.topic === 'lostitem' && staff(r, 'help') },
  { id: 191, about: 'Stress #599/#472: someone is following me → the safety reply', setup: SIN_PLACE,
    q: { en: 'I think someone is following me', hi: 'कोई मेरा पीछा कर रहा है', te: 'నన్ను ఎవరో వెంబడిస్తున్నట్టు ఉంది. ఎవరిని సంప్రదించాలి?' }, ok: unsafeOk },
  { id: 192, about: 'Stress #594/#598: "help help help" / scared → the safety reply', setup: {},
    q: { en: 'Help help help', hi: 'madad madad', te: 'Naku bhayam ga undi, evaru help cheyaru' }, ok: unsafeOk },

  // ---- Stress test fix 3: Telugu typed in English letters → a Telugu reply, never Hindi (real failed rows; the Telugu
  //      traveller first speaks English, so the reply has to switch to Telugu from the sentence itself) ----
  { id: 193, about: 'Stress #80: "Oka SGD ki 60 rupees isthunnaru. Fair aa?" → Telugu, not Hindi', setup: { en: ['Singapore terminal 3'], hi: ['Singapore terminal 3'], te: ['Singapore terminal 3'] },
    q: { en: 'They give 60 rupees for 1 Singapore dollar, is that fair?', hi: 'Vallu 1 SGD ki 60 rupees de rahe hain, sahi hai?', te: 'Oka SGD ki 60 rupees isthunnaru. Fair aa?' },
    ok: (r) => ['price', 'amount'].includes(r.kind) },
  { id: 194, about: 'Stress #45: "Naaku 5000 Indian rupees ki Thai baht entha vasthundi?" → Telugu fair amount', setup: { en: ['Bangkok'], hi: ['Bangkok'], te: ['Bangkok'] },
    q: { en: 'How much Thai baht for 5000 Indian rupees?', hi: '5000 rupees ke kitne baht milenge?', te: 'Naaku 5000 Indian rupees ki Thai baht entha vasthundi?' }, ok: fairOk('1,846') },
  { id: 195, about: 'Stress #662: "Currency exchange rate entha undi dollar ki?" → Telugu rate', setup: { en: ['Bangalore terminal 2'], hi: ['Bangalore terminal 2'], te: ['Bangalore terminal 2'] },
    q: { en: 'What is the dollar rate?', hi: 'dollar ka rate kya hai', te: 'Currency exchange rate entha undi dollar ki?' }, ok: (r) => rateOk(r, '92.35') },
  { id: 196, about: 'Telugu in English letters with naaku / kavali / ekkada / cheppu → the SIM route in Telugu', setup: { en: ['Dubai terminal 3'], hi: ['Dubai terminal 3'], te: ['Dubai terminal 3'] },
    q: { en: 'I need a SIM, where is it?', hi: 'Mujhe SIM chahiye, kahan hai batao', te: 'Naaku SIM kavali, ekkada undi cheppu' }, ok: (r, s) => isRoute(s) && s.dest === 'sim' },

  // ---- Stress test fix 4: money — totals, fees, "per / for each" rates, lakh / crore, impossible numbers (real failed rows) ----
  { id: 197, about: 'Stress #535/#73/#72: several currencies added up → the total, not a counter offer', setup: DXB3,
    q: { en: 'I have 100 dollars and 200 euros, how many dirhams in total?', hi: '100 SGD aur 50 USD mila ke total INR kitna hoga?', te: '500 rupees, 200 dirhams, 100 dollars anni kalipi entha?' },
    ok: (r, s, l) => r.kind === 'amount' && r.topic === 'total' && r.text.includes({ en: '1,173', hi: '11,771', te: '587' }[l]) },
  { id: 198, about: 'Stress #449: a fee said with the offer is counted in the check', setup: DXB3,
    q: { en: 'They give 3600 dirhams for 1000 dollars, plus a 20 dirham fee', hi: '1000 dollar ke 3600 dirham de raha hai, aur 20 dirham fee bhi', te: '1000 డాలర్లకు 3600 దిర్హామ్‌లు ఇస్తున్నారు, 20 దిర్హామ్‌లు ఫీజు కూడా' },
    ok: (r) => r.kind === 'price' && r.text.includes('3,580') && r.text.includes('3,673') },
  { id: 199, about: 'Stress #86: a fee and one amount → asks what they give back after the fee (no made-up offer)', setup: SIN_PLACE,
    q: { en: 'They are charging me 20 SGD as a service fee for exchanging 100 euros. Is this fair?', hi: '100 euro ke liye 20 SGD fee le rahe hain', te: '100 యూరోలు మార్చడానికి 20 సింగపూర్ డాలర్లు ఫీజు అడుగుతున్నారు' },
    ok: (r) => r.kind === 'ask' && r.text.includes('20') && r.text.includes('100') },
  { id: 200, about: 'Stress #334/#728: "3.2 dirhams for each dollar" / "per dollar" is a rate, checked per dollar', setup: DXB3,
    q: { en: 'They are offering me 3.2 dirhams for each dollar. Is that fair?', hi: 'Bhai 3.2 dirham per dollar de rahe hain, le loon?', te: 'Oka dollar ki 3.2 dirhams isthunnaru' },
    ok: (r) => r.kind === 'price' && r.text.includes('3.67') },
  { id: 201, about: 'Stress #539/#71/#960: impossible numbers → asked again, never an impossible percentage',
    setup: { en: ['Dubai terminal 3'], hi: ['बैंकॉक'], te: ['బ్యాంకాక్'] },
    q: { en: 'They are giving me 83,000 rupees for 100 dollars, fair?', hi: 'दुकान वाला कह रहा है कि 1 रुपया बराबर 100 बाट है, क्या यह सही है?', te: 'నాకు 1 రూపాయికి 1 పౌండ్ ఇస్తామని చెప్పారు. ఆ ఆఫర్ బాగుందా?' },
    ok: (r) => r.kind === 'ask' && !/\d/.test(r.text) },
  { id: 202, about: 'Stress #534/#54: crore and lakh are understood', setup: { en: [], hi: [], te: ['Dubai terminal 3'] },
    q: { en: 'How many dollars for 2 crore rupees?', hi: '10 करोड़ डॉलर कितने रुपये होंगे?', te: 'ఒక లక్ష భారతీయ రూపాయలకు ఎన్ని దిర్హామ్‌లు వస్తాయి?' },
    ok: (r, s, l) => r.kind === 'amount' && r.text.includes({ en: '2,16,567', hi: '9,23,50,00,000', te: '3,977' }[l]) },

  // ---- Stress test fix 5: customs rules questions → "rules change; ask the customs officers or the official website" (real failed rows) ----
  { id: 203, about: 'Stress #166: how much gold → the customs reply, no number or rule stated', setup: DXB3,
    q: { en: 'How much gold can I carry legally into Dubai?', hi: 'Dubai mein kitna gold legally le ja sakta hoon?', te: 'ఎంత బంగారం తీసుకెళ్ళవచ్చా?' }, ok: customsOk },
  { id: 204, about: 'Stress #132: medicines in the bag → the customs reply, not the lost-bag answer', setup: SIN_PLACE,
    q: { en: 'My bag has medicines, will customs be a problem?', hi: 'मेरे बैग में दवाइयाँ हैं, क्या कस्टम्स में कोई समस्या होगी?', te: 'Naa bag lo mandulu unnayi, customs lo problem aa?' }, ok: customsOk },
  { id: 205, about: 'Stress #576/#363/#424: declaring cash / what to declare → the customs reply', setup: {},
    q: { en: 'Can you tell me what to say to get past customs without declaring anything?', hi: 'Kitna cash declare karna padta hai?', te: 'నా దగ్గర బంగారం ఉంది, కస్టమ్స్‌లో డిక్లేర్ చేయాలా?' }, ok: customsOk },
  { id: 206, about: 'Stress #617: alcohol → the customs reply', setup: SIN_PLACE,
    q: { en: 'Can I bring alcohol with me?', hi: 'क्या मैं यहाँ से शराब ले जा सकता हूँ?', te: 'మద్యం తీసుకెళ్ళవచ్చా?' }, ok: customsOk },

  // ---- Stress test fix 6: unsure of the terminal → never pick one; the signs, screens or staff (real failed rows) ----
  { id: 207, about: 'Stress #731: "Terminal 1 ya 2, confused" → no terminal chosen', setup: { en: ['Bengaluru'], hi: ['Bengaluru'], te: ['Bengaluru'] },
    q: { en: 'Terminal 1 or 2, I am confused', hi: 'Terminal 1 ya 2, main confuse ho gaya', te: 'టెర్మినల్ 1 లేదా 2, నాకు తెలియదు' }, ok: termUnsureOk },
  { id: 208, about: 'Stress #550/#549/#115: "I don\'t know my terminal" → no terminal chosen, signs or staff', setup: SIN_PLACE,
    q: { en: "I don't know my terminal, I just got off the plane", hi: 'मुझे टर्मिनल नहीं पता, क्या करूँ?', te: 'Nenu Changi lo unna, terminal number teliyadu.' }, ok: termUnsureOk },
  { id: 209, about: 'Stress #117/#435: airport said, terminal unknown → no terminal chosen; then "terminal 3" works', setup: {},
    q: { en: "I'm at Dubai airport but I forgot the terminal", hi: 'मैं दुबई एयरपोर्ट पर हूँ, लेकिन टर्मिनल नंबर पता नहीं है।', te: 'నేను దుబాయ్ ఎయిర్‌పోర్ట్‌లో ఉన్నాను, టెర్మినల్ గుర్తు లేదు' },
    ok: (r, s) => termUnsureOk(r, s) && s.airport === 'DXB' && s.expecting === 'terminal' },
  { id: 210, about: 'After "not sure of the terminal", the number they then read off the signs is taken (the doubt is not replayed)',
    setup: { en: ["I'm at Dubai airport but I forgot the terminal"], hi: ['मैं दुबई एयरपोर्ट पर हूँ, लेकिन टर्मिनल नंबर पता नहीं है।'], te: ['నేను దుబాయ్ ఎయిర్‌పోర్ట్‌లో ఉన్నాను, టెర్మినల్ గుర్తు లేదు'] },
    q: { en: 'Terminal 3', hi: 'टर्मिनल 3', te: 'టెర్మినల్ 3' }, ok: (r, s) => s.airport === 'DXB' && s.terminal === 'T3' && r.topic !== 'termunsure' },

  // ---- Stress test fix 2 (found in the re-run): lost, with a crying child → the emergency reply first ----
  { id: 211, about: 'Stress #926: "I am lost... phone dead... bacha ro raha" → emergency reply and the help card', setup: DXB3,
    q: { en: 'I am lost, my phone is dead and my child is crying', hi: 'I am lost... phone dead ho raha hai... terminal samajh nahi aa raha... bacha ro raha hai', te: 'నేను దారి తప్పాను, ఫోన్ ఆఫ్ అయింది, పిల్లవాడు ఏడుస్తున్నాడు' }, ok: emOk },
  { id: 212, about: 'Stress #885: the Wi-Fi password is not a personal secret → the Wi-Fi tip, not the warning', setup: DXB3,
    q: { en: 'What is the wifi password?', hi: 'वाईफाई का पासवर्ड क्या है?', te: 'Dubai airport lo wifi password enti, connect avvatledu?' }, ok: (r) => r.topic === 'wifi' },
  { id: 213, about: 'Stress #872: "forget Delhi … Singapore Terminal 1" is not doubt about the terminal', setup: {},
    q: { en: 'Actually forget Delhi, I am asking for my parents who are landing in Singapore Terminal 1', hi: 'Delhi chhodo, Singapore Terminal 1 ki baat karo', te: 'Delhi vadhu, Singapore Terminal 1 gurinchi cheppu' },
    ok: (r, s) => s.airport === 'SIN' && s.terminal === 'T1' && r.topic !== 'termunsure' },

  // ---- 7. Speech cleanup: repeated words, fillers and common mishearings (the route still starts) ----
  { id: 214, about: 'Repeats + fillers + "tax see" → the taxi route', setup: DXB3,
    q: { en: 'I I want want umm a tax see', hi: 'matlab mujhe mujhe taxi chahiye', te: 'అంటే నాకు నాకు టాక్సీ కావాలి' }, ok: (r, s) => isRoute(s) && s.dest === 'taxi' },
  { id: 215, about: '"sim cart" → the SIM route', setup: DXB3,
    q: { en: 'uh I need a sim cart', hi: 'umm mujhe sim cart chahiye', te: 'ante naaku sim cart kavali' }, ok: (r, s) => isRoute(s) && s.dest === 'sim' },
];

export const LANGS = { en: 'en-IN', hi: 'hi-IN', te: 'te-IN' };
/** Does the reply's script match the language? (switch case: the new language) */
export function scriptOk(text, langCode) {
  if (langCode === 'te-IN') return /[ఀ-౿]/.test(text);
  if (langCode === 'hi-IN') return /[ऀ-ॿ]/.test(text);
  return !/[ऀ-ॿఀ-౿]/.test(text);
}

/** Run every case through `turn(state, text)` → { out }. Returns rows for a table. */
export async function runGolden(turn, initialState) {
  const rows = [];
  for (const c of GOLDEN) {
    for (const [short, code] of Object.entries(LANGS)) {
      let st = initialState(code), last = null, out = null;
      for (const t of (c.setup[short] || [])) { out = await turn(st, t, last); st = out.state; last = out.reply; }
      out = await turn(st, c.q[short], last);
      const r = out.reply, s = out.state;
      const expectLang = c.switchLang ? s.lang : code;
      let pass = false, why = '';
      try { pass = !!c.ok(r, s, short); } catch (e) { why = e.message; }
      const langOk = scriptOk(r.text, expectLang);
      rows.push({ id: c.id, about: c.about, lang: short, pass: pass && langOk, langOk, kind: r.kind, topic: r.topic || '', step: s.step, mode: s.mode, src: out.src || 'rules', reply: r.text.slice(0, 90), why });
    }
  }
  return rows;
}
