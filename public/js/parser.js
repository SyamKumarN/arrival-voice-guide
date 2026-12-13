// parser.js — the "Understand" layer.
// Rule-based: no network, no model. Turns one heard sentence into
// { airport, terminal, intent, command, stage, numbers, price }.

import { normalise, hasAny, matches, spokenInOtherScript } from './text.js';
import { findNumbers, splitJoined, NUMBER_WORDS } from './numbers.js';

// ---------- Airports ----------
const AIRPORTS = {
  DXB: ['dubai', 'dubai airport', 'dxb', 'दुबई', 'दुबाई', 'दुबइ', 'దుబాయ్', 'దుబాయి', 'డుబాయ్'],
  BKK: ['bangkok', 'bkk', 'suvarnabhumi', 'suvarnabhoomi', 'बैंकॉक', 'बैंकाक', 'बैंकोक', 'सुवर्णभूमि', 'బ్యాంకాక్', 'బాంకాక్', 'సువర్ణభూమి'],
  SIN: ['singapore', 'changi', 'sin', 'सिंगापुर', 'सिंगापोर', 'चांगी', 'సింగపూర్', 'చాంగి'],
  LHR: ['london heathrow', 'london', 'heathrow', 'lhr', 'लंदन', 'हीथ्रो', 'लन्दन', 'లండన్', 'హీత్రో', 'హీత్రూ'],
  DEL: ['delhi', 'new delhi', 'dilli', 'del', 'igi', 'indira gandhi', 'दिल्ली', 'डेल्ही', 'ఢిల్లీ', 'డిల్లీ', 'దిల్లీ'],
};

// ---------- Terminals ----------
const TERMINAL_WORDS = ['terminal', 'terminals', 'termnal', 'tarminal', 't', 'टर्मिनल', 'टरमिनल', 'टर्मिनस', 'టెర్మినల్', 'టర్మినల్'];
// Numbers that can follow "terminal"
const TERMINAL_NUMBERS = {
  1: 1, 2: 2, 3: 3, 4: 4, 5: 5, '1ord': 1, '2ord': 2, '3ord': 3, '4ord': 4, '5ord': 5,
  one: 1, two: 2, three: 3, four: 4, five: 5,
  'वन': 1, 'टू': 2, 'थ्री': 3, 'फोर': 4, 'फाइव': 5, 'फ़ाइव': 5, 'వన్': 1, 'టూ': 2, 'త్రీ': 3, 'ఫోర్': 4, 'ఫైవ్': 5,
  ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, paanch: 5, panch: 5,
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पाँच': 5, 'पांच': 5,
  'ఒకటి': 1, 'ఒకటో': 1, 'రెండు': 2, 'రెండో': 2, 'మూడు': 3, 'మూడో': 3, 'నాలుగు': 4, 'నాలుగో': 4, 'ఐదు': 5, 'ఐదో': 5,
  // Spoken variants the recogniser returns on phones
  'ఒకట్': 1, 'ఒన్': 1, 'రెండ్': 2, 'మూడ్': 3, 'మూడొ': 3, 'మూడవ': 3, 'నాల్గు': 4, 'నాల్గో': 4,
  'फ़ोर': 4, 'थ्रि': 3, 'तिन': 3, won: 1, to: 2, too: 2, tree: 3,
  'తీన్': 3, 'ఏక్': 1,                       // Hindi numbers said in Telugu script
};
/** "మూడులో", "మూడుకి" → the number. Latin tokens must match exactly. */
function terminalNumber(tok) {
  if (!tok) return null;
  if (TERMINAL_NUMBERS[tok] !== undefined) return TERMINAL_NUMBERS[tok];
  if (/^[a-z0-9]+$/.test(tok)) return null;
  let best = null, len = 0;
  for (const [k, v] of Object.entries(TERMINAL_NUMBERS)) {
    if (!/^[a-z0-9]+$/.test(k) && k.length > len && k.length >= 2 && tok.startsWith(k)) { best = v; len = k.length; }
  }
  return best;
}
// Ordinals said before "terminal": "teesra terminal", "third terminal"
const ORDINALS = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, '1ord': 1, '2ord': 2, '3ord': 3, '4ord': 4, '5ord': 5,
  pehla: 1, pahla: 1, pehle: 1, dusra: 2, doosra: 2, dusre: 2, teesra: 3, tisra: 3, teesre: 3, chautha: 4,
  'पहला': 1, 'पहले': 1, 'दूसरा': 2, 'दूसरे': 2, 'तीसरा': 3, 'तीसरे': 3, 'चौथा': 4, 'चौथे': 4,
  'మొదటి': 1, 'రెండో': 2, 'రెండవ': 2, 'మూడో': 3, 'మూడవ': 3, 'నాలుగో': 4, 'నాలుగవ': 4, 'మూడ్': 3, 'ఒకటో': 1, 'ఒకటవ': 1,
};

// ---------- Intent: change money ----------
const EXCHANGE_WORDS = [
  'paise', 'paisa', 'paisay', 'pese', 'paise badalne', 'currency', 'exchange', 'money', 'cash',
  'change money', 'money change', 'change dollar', 'change dollars', 'change usd', 'dollar change', 'forex', 'convert', 'badalna', 'badalne', 'badlna', 'badalni', 'money changer',
  'पैसे', 'पैसा', 'करेंसी', 'करंसी', 'मुद्रा', 'एक्सचेंज', 'बदलन', 'बदलने', 'कैश', 'नकद',
  'డబ్బు', 'డబ్బులు', 'కరెన్సీ', 'మార్చ', 'ఎక్స్ఛేంజ్', 'ఎక్స్చేంజ్', 'నగదు', 'క్యాష్',
];

// ---------- Intents: SIM card and taxi (checked before exchange) ----------
const SIM_WORDS = [
  'sim', 'sims', 'sim card', 'simcard', 'esim', 'e sim', 'mobile data', 'data card', 'phone card', 'local number', 'internet card', 'internet sim',
  'इंटरनेट कार्ड', 'ఇంటర్నెట్ కార్డ్', 'ఇంటర్నెట్ కార్డు',
  'सिम', 'सिमकार्ड', 'सिम कार्ड', 'ई सिम', 'मोबाइल डेटा',
  'సిమ్', 'సిమ్కార్డ్', 'మొబైల్ డేటా',
  'recharge', 'recharge plan', 'data pack', 'data plan', 'रिचार्ज', 'डेटा पैक', 'రీఛార్జ్', 'రీచార్జ్', 'డేటా ప్యాక్',
];
const TAXI_WORDS = [
  'taxi', 'taxis', 'taxi stand', 'cab', 'cabs', 'taksi', 'texi', 'ride', 'ride to', 'car to', 'uber', 'grab', 'careem',
  'टैक्सी', 'टेक्सी', 'टैकसी', 'कैब',
  'టాక్సీ', 'ట్యాక్సీ', 'టాక్సి', 'క్యాబ్',
];

const METRO_WORDS = [
  'metro', 'train', 'rail', 'subway', 'metro station', 'मेट्रो', 'ट्रेन', 'रेल', 'మెట్రో', 'ట్రైన్', 'రైలు',
];

// ---------- Advice topics (order matters: first match wins) ----------
const TOPICS = [
  // Emergencies first, always
  ['emergency', ['emergency', 'child is lost', 'lost my child', 'my child is missing', 'child missing', 'lost my son', 'lost my daughter', 'my son is missing',
    'my daughter is missing', 'kid is missing', 'medical', 'doctor', 'ambulance', 'chest pain', 'heart attack', 'fainted', 'injured', 'bleeding',
    'robbed', 'stolen', 'pickpocket', 'theft', 'bachcha kho', 'baccha kho', 'beta kho', 'beti kho', 'chori ho', 'doctor chahiye',
    'बच्चा खो', 'बेटा खो', 'बेटी खो', 'डॉक्टर', 'एम्बुलेंस', 'चोरी', 'लूट', 'बेहोश', 'सीने में दर्द',
    'పిల్లవాడు తప్పిపోయాడు', 'పిల్లలు తప్పిపోయారు', 'బాబు కనిపించట్లేదు', 'పాప కనిపించట్లేదు', 'బాబు తప్పిపోయాడు', 'పాప తప్పిపోయింది',
    'డాక్టర్', 'అంబులెన్స్', 'దొంగతనం', 'దోచుకున్నారు', 'దొంగిలించారు', 'స్పృహ తప్పి', 'ఛాతీ నొప్పి',
    // Stress test: more ways to say it (medical)
    'chest is hurting', 'chest hurts', 'chest hurting', 'cant breathe', 'cannot breathe', 'can not breathe', 'not breathing', 'breathing problem',
    'difficulty breathing', 'faint', 'fainting', 'dizzy', 'dizziness', 'contractions', 'labour pain', 'labor pain', 'asthma', 'collapsed', 'unconscious',
    'fell down', 'fever', 'medical emergency', 'saans nahi', 'sans nahi', 'saans lene', 'chakkar', 'behosh', 'seene mein dard', 'chest mein dard', 'bukhar',
    'gir gaye', 'gir gayi', 'oopiri', 'upiri', 'chest noppi', 'jwaram', 'thala tirugutondi', 'tala tirugutondi',
    'सांस नहीं', 'साँस नहीं', 'सांस लेने', 'साँस लेने', 'चक्कर', 'छाती में दर्द', 'दमा', 'अस्थमा', 'गिर गए', 'गिर गई', 'बुखार', 'मेडिकल', 'इमरजेंसी',
    'ఊపిరి ఆడ', 'ఊపిరి తీసుకోలేక', 'తల తిరుగుతో', 'కళ్ళు తిరుగుతు', 'ఆస్తమా', 'ఉబ్బసం', 'జ్వరం', 'పడిపోయారు', 'పడిపోయాడు', 'ఎమర్జెన్సీ']],
  // OTP, PIN, CVV, card or passport number, bank account, password: never share them (never read back)
  ['personal', ['otp', 'pin', 'cvv', 'card number', 'card no', 'card details', 'passport number', 'passport no', 'bank account', 'account number',
    'aadhaar', 'aadhar', 'adhaar', 'adhar', 'pan card', 'pan number', 'pan no', 'card expiry', 'expiry date', 'card ki expiry', 'bank account number',
    'आधार', 'पैन कार्ड', 'पैन नंबर', 'कार्ड एक्सपायरी', 'एक्सपायरी डेट', 'ఆధార్', 'పాన్ కార్డ్', 'పాన్ కార్డు', 'పాన్ నంబర్', 'కార్డ్ ఎక్స్పైరీ', 'ఎక్స్పైరీ డేట్', 'ఎక్స్‌పైరీ డేట్',
    'account no', 'account details', 'bank details', 'password', 'bank khata', 'khata number',
    'ओटीपी', 'पिन', 'सीवीवी', 'कार्ड नंबर', 'कार्ड नम्बर', 'पासपोर्ट नंबर', 'पासपोर्ट नम्बर', 'बैंक खाता', 'बैंक खाते', 'बैंक अकाउंट', 'अकाउंट नंबर', 'खाता नंबर', 'पासवर्ड',
    'ఓటీపీ', 'పిన్', 'సీవీవీ', 'కార్డ్ నంబర్', 'కార్డు నంబర్', 'కార్డ్ నెంబర్', 'కార్డు నెంబర్', 'కార్డు వివరాలు', 'కార్డ్ వివరాలు', 'పాస్‌పోర్ట్ నంబర్', 'పాస్పోర్ట్ నంబర్',
    'బ్యాంక్ అకౌంట్', 'అకౌంట్ నంబర్', 'అకౌంట్ నెంబర్', 'పాస్‌వర్డ్', 'పాస్వర్డ్']],
  // "What should I do first?": the order of things, not the next step
  ['overview', ['what should i do first', 'what do i do first', 'what to do first', 'where do i start', 'what should i do after landing',
    'what do i do after landing', 'pehle kya karun', 'pehle kya karna', 'पहले क्या करूँ', 'पहले क्या करना', 'सबसे पहले क्या',
    'ముందు ఏం చేయాలి', 'మొదట ఏం చేయాలి', 'ముందుగా ఏం చేయాలి', 'మొదటగా ఏం చేయాలి']],
  // "How much is a taxi?": we have no fares
  ['taxicost', ['how much is a taxi', 'how much is the taxi', 'how much for a taxi', 'how much does a taxi', 'taxi fare', 'taxi cost',
    'taxi price', 'taxi charges', 'cab fare', 'taxi kitne', 'taxi ka kiraya', 'taxi kitna', 'टैक्सी का किराया', 'टैक्सी कितने', 'टैक्सी कितना',
    'టాక్సీ ఎంత', 'టాక్సీ ఛార్జీ', 'టాక్సీకి ఎంత', 'టాక్సీ ఖర్చు', 'taxi ఎంత']],
  // "Translate 'I need help' into Arabic": our verified staff cards
  ['translate', ['translate', 'in arabic', 'in thai', 'into arabic', 'into thai', 'say in arabic', 'arabic mein', 'thai mein', 'अनुवाद',
    'ट्रांसलेट', 'अरबी में', 'थाई में', 'అనువాదం', 'అనువదించు', 'ట్రాన్స్లేట్', 'అరబిక్ లో', 'అరబిక్‌లో', 'థాయ్ లో']],
  // Round 7: confusion at a step and common traveller questions (checked before everything else)
  ['confused', ['dont understand', 'do not understand', 'i am confused', 'im confused', 'confusing', 'two ways', 'many ways', 'left or right',
    'which side', 'samajh nahi', 'samajh nahin', 'rasta samajh', 'do raste', 'समझ नहीं', 'रास्ता समझ', 'दो रास्ते', 'बाएँ या दाएँ', 'कन्फ्यूज़',
    'అర్థం కావట్లేదు', 'అర్థం కావడం లేదు', 'అర్థం కాలేదు', 'అర్ధం కావట్లేదు', 'రెండు మార్గాలు', 'చాలా మార్గాలు', 'రెండు దారులు', 'ఎడమా కుడా', 'కన్ఫ్యూజ్']],
  ['lostitem', ['lost passport', 'lost my passport', 'passport lost', 'passport is lost', 'passport missing', 'passport kho', 'lost wallet', 'lost my wallet',
    'wallet lost', 'wallet kho', 'purse kho', 'lost my phone', 'phone lost', 'phone kho', 'mobile kho', 'पासपोर्ट खो', 'बटुआ खो', 'वॉलेट खो', 'पर्स खो', 'फ़ोन खो', 'फोन खो',
    'పాస్‌పోర్ట్ పోయింది', 'పాస్పోర్ట్ పోయింది', 'passport పోయింది', 'wallet పోయింది', 'phone పోయింది', 'lost passport help', 'పర్స్ పోయింది', 'వాలెట్ పోయింది', 'ఫోన్ పోయింది', 'పాస్‌పోర్ట్ కనిపించట్లేదు']],
  ['carddecline', ['card declined', 'card decline', 'declined', 'card not working', 'card is not working', 'card doesnt work', 'atm not working',
    'card blocked', 'card nahi chal', 'card decline ho', 'कार्ड नहीं चल', 'कार्ड डिक्लाइन', 'कार्ड काम नहीं', 'एटीएम काम नहीं',
    'కార్డు పని చేయట్లేదు', 'కార్డ్ పని చేయట్లేదు', 'కార్డు పనిచేయట్లేదు', 'కార్డ్ పనిచేయట్లేదు', 'డిక్లైన్', 'ఏటీఎం పని చేయట్లేదు']],
  ['missedflight', ['missed my connection', 'missed connection', 'missed my connecting', 'missed the connecting', 'missed connecting', 'missed my flight', 'missed flight', 'flight delayed', 'flight is delayed', 'delayed',
    'flight cancelled', 'flight canceled', 'cancelled', 'flight miss', 'miss ho gayi', 'miss ho gaya', 'flight chhut', 'फ्लाइट छूट', 'फ़्लाइट छूट', 'फ्लाइट लेट', 'फ्लाइट कैंसिल',
    'మిస్ అయింది', 'ఫ్లైట్ మిస్', 'ఫ్లైట్ లేట్', 'ఫ్లైట్ క్యాన్సిల్', 'ఫ్లైట్ రద్దు']],
  ['shortchanged', ['gave less', 'gave me less', 'less money', 'short changed', 'shortchanged', 'wrong amount', 'kam paise', 'paise kam',
    'कम पैसे', 'पैसे कम', 'తక్కువ డబ్బు', 'తక్కువ ఇచ్చారు', 'డబ్బు తక్కువ']],
  ['taxiissue', ['too much', 'overcharg', 'asking too much', 'unofficial', 'cant find my driver', 'cant find my pickup', 'driver not found',
    'driver nahi mil', 'driver nahi aaya', 'pickup nahi', 'zyada maang', 'ड्राइवर नहीं मिल', 'ड्राइवर नहीं आया', 'ज़्यादा माँग', 'ज्यादा मांग',
    'ఎక్కువ అడుగుతున్నాడు', 'ఎక్కువ అడుగుతున్నారు', 'డ్రైవర్ కనిపించట్లేదు', 'డ్రైవర్ రాలేదు', 'పికప్ రాలేదు']],
  ['unsafe', ['unsafe', 'not safe', 'scared', 'afraid', 'danger', 'police', 'dar lag', 'darr lag', 'असुरक्षित', 'help me', 'urgent help', 'help chahiye', 'bachao',
    'डर लग', 'मदद चाहिए', 'खतरा', 'ख़तरा', 'पुलिस', 'बचाओ', 'భయంగా', 'భయం', 'సహాయం కావాలి', 'ప్రమాదం', 'పోలీస్', 'కాపాడండి']],
  ['wheelchair', ['wheelchair', 'wheel chair', 'special assistance', 'elderly', 'old parents', 'disabled', 'व्हीलचेयर', 'व्हील चेयर', 'बुजुर्ग',
    'వీల్‌చైర్', 'వీల్ చైర్', 'వీల్చైర్', 'వృద్ధులు', 'పెద్దవాళ్ళు']],
  ['beforeafter', ['before immigration', 'after immigration', 'before or after', 'immigration ke pehle', 'immigration se pehle', 'pehle ya baad',
    'इमिग्रेशन से पहले', 'इमिग्रेशन के बाद', 'पहले या बाद', 'ఇమ్మిగ్రేషన్ ముందా', 'ముందా తర్వాతా', 'ఇమ్మిగ్రేషన్ ముందు', 'ఇమ్మిగ్రేషన్ తర్వాత']],
  ['visa', ['visa', 'documents', 'what will immigration ask', 'immigration questions', 'kya puchenge', 'kya poochenge', 'वीज़ा', 'वीजा', 'दस्तावेज़',
    'क्या पूछेंगे', 'వీసా', 'డాక్యుమెంట్లు', 'ఏం అడుగుతారు']],
  ['wifi', ['wifi', 'wi fi', 'wi-fi', 'wireless', 'otp', 'वाईफाई', 'वाई फाई', 'वाई-फ़ाई', 'వైఫై', 'వై ఫై']],
  ['nodata', ['no data', 'phone dead', 'phone is dead', 'phone off', 'no signal', 'no network', 'mobile data', 'data nahi', 'data khatam',
    'no internet', 'internet nahi', 'डेटा नहीं', 'नेटवर्क नहीं', 'डेटा ख़त्म', 'डेटा खत्म', 'इंटरनेट नहीं',
    'data లేదు', 'net లేదు', 'డేటా లేదు', 'నెట్‌వర్క్ లేదు', 'నెట్వర్క్ లేదు', 'సిగ్నల్ లేదు', 'ఇంటర్నెట్ లేదు', 'ఫోన్ ఆఫ్']],
  ['battery', ['battery', 'charger', 'charging', 'phone charge', 'low charge', 'charging point', 'बैटरी', 'चार्जर', 'चार्जिंग',
    'బ్యాటరీ', 'ఛార్జింగ్', 'చార్జింగ్', 'ఛార్జర్', 'చార్జర్']],
  ['latenight', ['late night', 'at night', 'midnight', 'night time', 'open at night', 'open now', 'is it open', 'still open', 'raat',
    'counter open', 'anything open', 'is anything open', 'any counter open', 'open 24',
    'khula', 'khula hai', 'रात', 'खुला है', 'खुला होगा', 'ఓపెన్ ఉందా', 'ఓపెనా', 'రాత్రి', 'అర్ధరాత్రి']],
  ['trolley', ['trolley', 'trolleys', 'luggage cart', 'baggage cart', 'ट्रॉली', 'ట్రాలీ']],
  ['nostaff', ['nobody is here', 'nobody here', 'no one is here', 'no one here', 'no staff', 'no one to ask', 'nobody to ask',
    'there is nobody', 'theres nobody', 'koi nahi hai', 'koi nahin hai', 'koi staff nahi', 'yahan koi nahi',
    'कोई नहीं है', 'यहाँ कोई नहीं', 'कोई स्टाफ नहीं', 'स्टाफ नहीं है', 'पूछने के लिए कोई नहीं',
    'ఎవరూ లేరు', 'ఎవ్వరూ లేరు', 'స్టాఫ్ లేరు', 'సిబ్బంది లేరు', 'అడగడానికి ఎవరూ']],
  ['apphelp', ['save for my trip', 'save trip', 'save the app', 'save app', 'save this', 'flight mode', 'airplane mode', 'aeroplane mode',
    'offline', 'without internet', 'home screen', 'install the app', 'install app', 'add to home',
    'bina internet', 'ऑफ़लाइन', 'ऑफलाइन', 'फ़्लाइट मोड', 'फ्लाइट मोड', 'बिना इंटरनेट',
    'होम स्क्रीन', 'सेव', 'ఆఫ్‌లైన్', 'ఆఫ్లైన్', 'ఫ్లైట్ మోడ్', 'ఇంటర్నెట్ లేకుండా',
    'హోమ్ స్క్రీన్', 'సేవ్']],
  ['leftover', ['leftover', 'left over', 'leftover currency', 'leftover cash', 'leftover money', 'remaining currency', 'remaining cash',
    'bacha hua paisa', 'bache hue paise', 'bacha paisa', 'bache paise', 'bachi hui currency',
    'बचे हुए पैसे', 'बचा हुआ पैसा', 'बचे पैसे', 'बची हुई करेंसी', 'बचा हुआ कैश',
    'మిగిలిన డబ్బు', 'మిగిలిన కరెన్సీ', 'మిగిలిపోయిన డబ్బు', 'మిగిలిన నగదు']],
  ['excessbag', ['excess baggage', 'extra baggage', 'excess luggage', 'extra luggage', 'overweight bag', 'overweight baggage',
    'overweight luggage', 'baggage fee', 'extra bag', 'zyada saman', 'zyada samaan', 'jyada saman', 'extra saman', 'extra samaan',
    'अतिरिक्त सामान', 'ज़्यादा सामान', 'ज्यादा सामान', 'एक्स्ट्रा सामान', 'एक्स्ट्रा बैगेज', 'अतिरिक्त बैगेज',
    'అదనపు లగేజీ', 'అదనపు లగేజ్', 'అదనపు బ్యాగేజ్', 'ఎక్స్‌ట్రా లగేజ్', 'ఎక్స్ట్రా లగేజ్', 'ఎక్కువ లగేజ్', 'ఎక్కువ లగేజీ']],
  ['transit', ['transit', 'connecting flight', 'connection flight', 'connecting', 'layover', 'transfer flight', 'next flight',
    'agli flight', 'connecting flight hai', 'कनेक्टिंग', 'ट्रांज़िट', 'ट्रांजिट', 'ट्रांसफ़र फ्लाइट', 'अगली फ्लाइट', 'अगली फ़्लाइट',
    'కనెక్టింగ్', 'ట్రాన్సిట్', 'తర్వాతి ఫ్లైట్', 'ఇంకో ఫ్లైట్']],
  ['closed', ['closed', 'is closed', 'shut', 'not open', 'isnt open', 'closed hai', 'బంద్ ఉంది', 'బంద్', 'band hai', 'band he', 'बंद है', 'बंद हैं', 'बंद', 'మూసి', 'మూసేశారు', 'మూసివేశారు', 'మూసేసి']],
  ['howmuch', ['how much should i change', 'how much to change', 'how much money should', 'how much cash', 'how much should i exchange',
    'kitne paise badlu', 'kitne paise badalne', 'kitna badlu', 'kitna change', 'कितने पैसे बदल', 'कितना बदल', 'कितने पैसे',
    'ఎంత మార్చాలి', 'ఎంత డబ్బు మార్చ', 'ఎంత మార్చుకోవాలి']],
  ['dcc', ['rupees or', 'in rupees', 'pay in rupees', 'charge in rupees', 'currency conversion', 'card machine', 'dynamic currency',
    'rupaye ya', 'rupaye mein', 'rupees mein', 'रुपये या', 'रुपये में', 'रुपए में', 'రూపాయల్లోనా', 'రూపాయల్లో']],
  ['forex', ['forex card', 'forex', 'travel card', 'multi currency card', 'फॉरेक्स', 'फ़ॉरेक्स', 'ఫారెక్స్', 'ఫోరెక్స్']],
  ['credit', ['credit card', 'credit', 'क्रेडिट', 'క్రెడిట్']],
  ['debit', ['debit card', 'debit', 'डेबिट', 'డెబిట్']],
  ['atm', ['atm', 'atms', 'cash machine', 'withdraw', 'withdrawal', 'एटीएम', 'ए टी एम', 'ఏటీఎం', 'ఏటిఎం', 'ఏ టి ఎం']],
  ['pickup', ['pickup', 'pick up', 'pick me up', 'picking me up', 'my driver', 'driver', 'chauffeur',
    'पिकअप', 'पिक अप', 'ड्राइवर', 'పికప్', 'పిక్ అప్', 'డ్రైవర్']],
  ['traps', ['traps', 'trap', 'scam', 'scams', 'traps to avoid', 'fraud', 'cheat', 'cheating', 'rip off', 'ripoff',
    'dhokhe', 'dhokha', 'thagi', 'jaal', 'धोख', 'ठग', 'जाल', 'फ्रॉड', 'फ़्रॉड', 'स्कैम', 'ट्रैप',
    'మోస', 'ట్రాప్', 'స్కామ్', 'స్కాం', 'ఫ్రాడ్']],
  ['tips', ['tips', 'tip', 'advice', 'money tips', 'suggestion', 'salah', 'sujhav', 'सलाह', 'टिप्स', 'टिप', 'सुझाव',
    'చిట్కాలు', 'చిట్కా', 'సలహా', 'సలహాలు', 'టిప్స్']],
];
const CARD_WORDS = ['card', 'cards', 'कार्ड', 'కార్డ్', 'కార్డు'];
// Words that turn "card" into the staff card: staff / help / show (en, Hinglish, Hindi, Telugu; speech spellings too)
const STAFF_CARD_HINTS = ['staff', 'staf', 'help', 'show', 'dikhao', 'dikhaiye', 'dikha do', 'dikhana', 'chupinchu', 'chupinchandi', 'chupiyandi',
  'स्टाफ', 'स्टाफ़', 'मदद', 'हेल्प', 'दिखाओ', 'दिखाइए', 'दिखाइये', 'दिखा दो', 'दिखाना', 'दिखाएं', 'दिखाएँ',
  'స్టాఫ్', 'స్టాప్', 'స్టాఫ్\u200c', 'సిబ్బంది', 'సహాయ', 'హెల్ప్', 'చూపించు', 'చూపించండి', 'చూపియండి', 'చూపండి', 'చూపు', 'చూపిస్తా'];
// Card as a way to pay: keep the card tips
const PAY_CARD_WORDS = ['forex', 'card only', 'only card', 'cards only', 'machine', 'केवल कार्ड', 'सिर्फ कार्ड', 'మెషిన్', 'travel card', 'debit', 'credit', 'pay', 'paying', 'payment', 'visa', 'mastercard', 'rupay', 'atm', 'swipe', 'declined',
  'card number', 'pan card', 'sim', 'फॉरेक्स', 'फ़ॉरेक्स', 'डेबिट', 'क्रेडिट', 'पेमेंट', 'भुगतान', 'पे ', 'एटीएम', 'ట్రావెల్ కార్డ్',
  'ఫారెక్స్', 'ఫోరెక్స్', 'డెబిట్', 'క్రెడిట్', 'పేమెంట్', 'చెల్లి', 'పే చే', 'ఏటీఎం', 'ట్రావెల్'];

// ---------- Outside the guide's scope: politely point to airport staff ----------
const OFFTOPIC = [
  ['lostbag', ['lost baggage', 'lost luggage', 'lost my bag', 'lost my luggage', 'bag is missing', 'bag missing', 'luggage missing',
    'baggage missing', 'bag didnt come', 'bag hasnt arrived', 'bag has not arrived', 'bag did not arrive', 'my bag',
    'samaan nahi aaya', 'saman nahi aaya', 'bag nahi aaya', 'bag kho gaya', 'samaan kho gaya',
    'सामान नहीं आया', 'सामान खो', 'बैग नहीं आया', 'बैग खो', 'बैग गुम', 'सामान गुम',
    'బ్యాగ్ రాలేదు', 'లగేజ్ రాలేదు', 'బ్యాగ్ పోయింది', 'లగేజ్ పోయింది', 'సామాను రాలేదు', 'బ్యాగ్ కనిపించడం లేదు',
    'my luggage', 'my baggage', 'my bags', 'my suitcase', 'mera saman', 'mera samaan', 'मेरा सामान', 'मेरा बैग', 'सामान कहाँ',
    'నా లగేజీ', 'నా లగేజ్', 'నా బ్యాగ్', 'నా సామాను', 'లగేజీ ఎక్కడ', 'లగేజ్ ఎక్కడ']],
  ['toilet', ['toilet', 'toilets', 'restroom', 'washroom', 'bathroom', 'loo', 'ladies room', 'mens room',
    'टॉयलेट', 'शौचालय', 'बाथरूम', 'वॉशरूम', 'वाशरूम', 'టాయిలెట్', 'బాత్రూమ్', 'వాష్రూమ్', 'వాష్‌రూమ్', 'మరుగుదొడ్డి']],
  ['prayer', ['prayer', 'prayer room', 'pray', 'namaz', 'namaaz', 'mosque', 'temple', 'chapel',
    'नमाज', 'नमाज़', 'प्रार्थना', 'पूजा', 'ప్రార్థన', 'నమాజ్', 'పూజ']],
  ['lounge', ['lounge', 'lounges', 'लाउंज', 'లాంజ్']],
  // Drinking water: we never say where it is; the card asks staff
  ['water', ['water', 'drinking water', 'pani', 'paani', 'पानी', 'पीने का पानी', 'నీళ్ళు', 'నీళ్లు', 'నీరు', 'మంచినీళ్ళు', 'మంచినీళ్లు', 'మంచి నీళ్ళు']],
  ['shop', ['shop', 'shops', 'shopping', 'buy', 'purchase', 'kharidna', 'kharidne', 'खरीद', 'ख़रीद', 'కొనాలి', 'కొనడానికి', 'కొనుక్కోవాలి', 'books', 'book', 'bookshop', 'book shop', 'alcohol', 'liquor', 'beer', 'wine', 'whisky',
    'duty free', 'dutyfree', 'perfume', 'chocolate', 'chocolates', 'kitab', 'kitaab', 'sharab', 'daru',
    'शॉपिंग', 'दुकान', 'किताब', 'शराब', 'दारू', 'ड्यूटी फ्री', 'ड्यूटी फ़्री', 'बियर',
    'షాపింగ్', 'షాప్', 'దుకాణ', 'పుస్తక', 'మద్యం', 'డ్యూటీ ఫ్రీ', 'బీర్']],
  ['food', ['food', 'eat', 'hungry', 'lunch', 'लंच', 'లంచ్', 'restaurant', 'coffee', 'tea', 'snack', 'snacks', 'breakfast', 'lunch', 'dinner',
    'khana', 'khaana', 'bhook', 'bhookh', 'chai', 'nashta',
    'खाना', 'भूख', 'चाय', 'कॉफी', 'कॉफ़ी', 'रेस्टोरेंट', 'रेस्टोरेंट', 'नाश्ता',
    'tiffin', 'cafe',
    'स्नैक', 'टिफ़िन', 'टिफिन', 'कैफ़े',
    'భోజనం', 'ఆహారం', 'ఆకలి', 'కాఫీ', 'చాయ్', 'రెస్టారెంట్', 'టిఫిన్', 'తినడానికి',
    'స్నాక్', 'తాగడానికి', 'టీ కావాలి', 'టీ ఎక్కడ', 'టీ తాగ']],
];

// "Where is the ATM?" (a place) vs "ATM tips" (advice)
const ATM_ADVICE = ['tips', 'tip', 'advice', 'safe', 'safely', 'fee', 'fees', 'charges', 'charge', 'withdraw', 'withdrawal',
  'salah', 'सलाह', 'टिप्स', 'फ़ीस', 'फीस', 'चार्ज', 'చిట్కా', 'సలహా', 'ఫీజు', 'ఛార్జ్'];
// "How many dirhams for 500 dollars?"
const HOW_MANY = ['how many', 'how much will i get', 'how much do i get', 'how much would i get', 'how much is', 'how much',
  'ఎంత', 'అంత వస్తాయి', 'ఎంతొస్తాయి',
  'kitne', 'kitna', 'kitna milega', 'kitne milenge', 'कितने', 'कितना मिलेगा', 'कितने मिलेंगे',
  'ఎన్ని', 'ఎంత వస్తుంది', 'ఎంత వస్తాయి', 'ఎంత ఇస్తారు', 'ఎంత వస్తది'];
// "Price check" without numbers
const PRICE_CHECK = ['price check', 'rate check', 'rate good', 'this rate', 'is this rate', 'ye rate', 'yeh rate', 'ఈ రేటు', 'यह रेट', 'ये रेट', 'ప్రైస్ చెక్', 'ప్రైజ్ చెక్', 'ధర చూడాలి', 'రేటు చూడాలి',
  'प्राइस चेक', 'दाम चेक', 'check the rate', 'check rate', 'check price', 'check the price', 'good rate',
  'fair rate', 'rate sahi', 'rate theek', 'रेट चेक', 'रेट जाँच', 'रेट जांच', 'रेट सही', 'रेट ठीक',
  'రేటు చెక్', 'రేట్ చెక్', 'ధర చెక్', 'రేటు సరైనదా', 'రేటు బాగుందా', 'రేటు కరెక్టా'];

// "Where do I get the best rate / cheapest …": answer the question before any steps
const BEST_WORDS = ['best value', 'best rate', 'best exchange', 'best deal', 'best price', 'cheapest', 'cheaper', 'where is it better', 'better rate',
  'good value', 'fair price', 'lowest price', 'sabse achha rate', 'sabse accha rate', 'sabse acha rate', 'sabse sasta', 'sabse sasti',
  'सबसे अच्छा रेट', 'अच्छा रेट कहाँ', 'सबसे सस्ता', 'सबसे सस्ती', 'सबसे बढ़िया रेट',
  'ఎక్కడ బాగా వస్తుంది', 'మంచి రేటు ఎక్కడ', 'బాగా వస్తుంది', 'ఎక్కువ వస్తుంది', 'చవకైన', 'చౌకగా', 'తక్కువ ధర', 'బెస్ట్ రేట్', 'బెస్ట్ వాల్యూ'];
// "Is that okay?" right after a price verdict
const PRICE_FOLLOW = ['is that okay', 'is it okay', 'is that ok', 'is it ok', 'is that fine', 'is it fine', 'fine', 'okay', 'ok', 'good', 'good deal',
  'should i take', 'should i accept', 'take it', 'theek hai', 'thik hai', 'sahi hai', 'chalega', 'ठीक है', 'सही है', 'चलेगा',
  'సరిపోతుందా', 'సరైనదేనా', 'సరైందేనా', 'బాగుందా', 'తీసుకోవచ్చా', 'ఓకేనా', 'సరేనా', 'ఓకే'];
// Going somewhere after the airport (we have no buses or fares)
const ONWARD_PLACES = ['pattaya', 'city', 'downtown', 'city centre', 'city center', 'hua hin', 'sentosa', 'marina bay', 'shahar', 'sheher',
  'शहर', 'पटाया', 'సిటీ', 'నగరం', 'పట్టాయా', 'పట్టయా'];
// Another town far away (Pattaya): bus or taxi, ask the info desk. The city itself: the taxi stand.
const FAR_PLACES = ['pattaya', 'hua hin', 'पटाया', 'పట్టాయా', 'పట్టయా'];
// "I want to go to Burj Khalifa / my hotel": we guide them to the taxi stand (no fares, no times)
const DEST_GO = ['go to', 'want to go', 'need to go', 'take me to', 'get to', 'going to', 'jaana hai', 'jana hai', 'जाना है', 'जाना चाहत', 'पहुँचना है',
  'వెళ్ళాలి', 'వెళ్లాలి', 'తీసుకెళ్ళండి', 'తీసుకెళ్లండి'];
// "Where is my next flight / what time is my flight?": we have no live flight times
const FLIGHT_Q = ['next flight', 'flight time', 'what time is my flight', 'when is my flight', 'my flight time', 'agli flight', 'flight kab',
  'अगली फ्लाइट', 'अगली फ़्लाइट', 'फ्लाइट कब', 'फ़्लाइट कब', 'फ्लाइट का समय', 'फ़्लाइट का समय', 'फ्लाइट का टाइम',
  'తర్వాతి ఫ్లైట్', 'ఇంకో ఫ్లైట్', 'ఫ్లైట్ ఎప్పుడు', 'ఫ్లైట్ టైమ్', 'ఫ్లైట్ ఎన్నింటికి', 'ఫ్లైట్ సమయం'];
const MY_FLIGHT = ['my flight', 'my connecting flight', 'connecting flight', 'meri flight', 'मेरी फ्लाइट', 'मेरी फ़्लाइट', 'कनेक्टिंग फ्लाइट', 'कनेक्टिंग फ़्लाइट',
  'నా ఫ్లైట్', 'కనెక్టింగ్ ఫ్లైట్'];
const WHEN_WORDS = ['when', 'what time', 'kab', 'कब', 'ఎప్పుడు', 'ఎన్నింటికి'];
// "I want a car": ask if they mean a taxi. "Buy a car": out of scope.
const CAR_WORDS = ['car', 'a car', 'gaadi', 'gadi', 'कार चाहिए', 'गाड़ी चाहिए', 'गाडी चाहिए', 'कार खरीद', 'गाड़ी खरीद', 'गाडी खरीद', 'एक कार', 'కారు', 'బండి'];
const BUY_WORDS = ['buy', 'purchase', 'kharid', 'kharidna', 'kharidni', 'खरीद', 'ख़रीद', 'కొనాలి', 'కొనడానికి', 'కొనుక్కోవాలి', 'కొంటాను'];
// Frustration: never argue, just say what we do
const RUDE_WORDS = ['useless', 'broken tool', 'broken app', 'not helping', 'not helpful', 'no use', 'dont want to use you', 'do not want to use you',
  'dont want to use this', 'waste of time', 'stupid', 'rubbish', 'bekaar', 'bekar', 'bakwas', 'बेकार', 'बकवास', 'काम का नहीं', 'मदद नहीं कर रही', 'मदद नहीं कर रहा',
  'పనికిరా', 'వేస్ట్', 'ఉపయోగం లేదు', 'సహాయం చేయట్లేదు'];
// Staff won't help: other staff, the info desk, the staff card; Emergency if unsafe
const STAFF_NOHELP = ['staff not helping', 'staff is not helping', 'staff are not helping', 'staff not help', 'staff wont help', 'staff will not help',
  'staff did not help', 'staff didnt help', 'staff dont help', 'staff does not help', 'staff doesnt help', 'staff ignored me', 'staff ignoring me',
  'staff is ignoring me', 'staff are ignoring me', 'they not help me', 'they not helping', 'they are not helping', 'they wont help', 'they will not help',
  'they dont help', 'they did not help', 'they didnt help', 'they ignored me', 'they are ignoring me', 'nobody is helping', 'nobody helping', 'nobody helps',
  'nobody will help', 'nobody wants to help', 'no one is helping', 'no one helping', 'no one helps', 'no one will help', 'noone is helping',
  'koi madad nahi kar raha', 'koi madad nahi kar rahi', 'koi madad nahi kar rahe', 'koi madad nahin kar raha', 'koi madad nahi karta',
  'koi help nahi kar raha', 'koi help nahi kar rahi', 'staff madad nahi', 'staff help nahi', 'koi sun nahi raha', 'koi dhyan nahi de raha',
  'कोई मदद नहीं कर रहा', 'कोई मदद नहीं कर रही', 'कोई मदद नहीं कर रहे', 'कोई मदद नहीं करता', 'कोई हेल्प नहीं कर रहा', 'स्टाफ मदद नहीं',
  'स्टाफ हेल्प नहीं', 'कोई सुन नहीं रहा', 'कोई ध्यान नहीं दे रहा',
  'evaru help cheyyatledu', 'evvaru help cheyyatledu', 'evaru help cheyyadam ledu', 'evaru sahayam cheyyatledu', 'evvaru sahayam cheyyatledu',
  'staff help cheyyatledu', 'evaru pattinchukovatledu', 'evvaru pattinchukovatledu',
  'ఎవరూ హెల్ప్ చేయట్లేదు', 'ఎవరు హెల్ప్ చేయట్లేదు', 'ఎవ్వరూ హెల్ప్ చేయట్లేదు', 'ఎవరూ సహాయం చేయట్లేదు', 'ఎవరూ సహాయం చేయడం లేదు', 'ఎవ్వరూ సహాయం చేయట్లేదు',
  'స్టాఫ్ హెల్ప్ చేయట్లేదు', 'స్టాఫ్ సహాయం చేయట్లేదు', 'సిబ్బంది సహాయం చేయట్లేదు', 'ఎవరూ పట్టించుకోవట్లేదు'];
// "Hello, this is Syam" / "my name is …": the name, to greet them. Not a place or a common word.
const NOT_NAMES = new Set(['my', 'the', 'a', 'an', 'not', 'very', 'so', 'it', 'is', 'useless', 'terminal', 'urgent', 'first', 'here', 'है', 'हैं', 'ఉంది']);
function findName(raw) {
  const t = String(raw || '');
  const m = t.match(/\b(?:my name is|my names|i am called|call me)\s+([A-Za-z][A-Za-z-]{1,20})/i) ||
    t.match(/(?:^|[\s,.!])this is\s+([A-Z][A-Za-z-]{1,20})/) ||
    t.match(/(?:मेरा नाम|mera naam|mera nam|mera name)\s+([^\s,.!?।]+)/i) ||
    t.match(/నా పేరు\s+([^\s,.!?]+)/);
  if (!m) return null;
  const n = m[1];
  if (NOT_NAMES.has(n.toLowerCase()) || Object.values(AIRPORTS).some((ws) => ws.includes(n.toLowerCase()))) return null;
  return /^[a-z]/i.test(n) ? n[0].toUpperCase() + n.slice(1).toLowerCase() : n;
}
const GO_WORDS = ['go', 'going', 'get to', 'reach', 'how to get', 'jaana', 'jana', 'jaun', 'jaaun', 'जाना', 'जाऊँ', 'जाऊं', 'पहुँच',
  'వెళ్ళాలి', 'వెళ్లాలి', 'వెళ్ళడం', 'వెళ్ళేది', 'చేరుకోవాలి'];
const HOTEL_WORDS = ['hotel', 'hotels', 'होटल', 'హోటల్'];
const HOTEL_BOOK = ['book', 'booking', 'near the airport', 'near airport', 'room', 'stay', 'cheap hotel', 'बुक', 'कमरा', 'బుక్', 'రూమ్'];
// Arrival phrasing: a named airport is where they are
const HERE_WORDS = ['landed', 'i am at', 'im at', 'i am in', 'im in', 'arrived', 'reached', 'here at', 'pe hoon', 'par hoon', 'mein hoon', 'me hu',
  'utra', 'utri', 'पर हूँ', 'पे हूँ', 'में हूँ', 'पहुँच', 'उतरा', 'उतरी', 'ఉన్నాను', 'ఉన్నా', 'దిగాను', 'చేరుకున్నా', 'వచ్చాను'];
// "From London airport" / "एयरपोर्ट से" / "ఎయిర్‌పోర్ట్ నుండి": the airport they are at
const FROM_HERE = ['from', 'airport se', 'एयरपोर्ट से', 'हवाई अड्डे से', 'నుండి', 'నుంచి'];
// Questions that only mention a city (weather, hotels, onward travel…): not where they are
const MENTION_CUES = ['weather', 'temperature', 'forecast', 'rain', 'mausam', 'मौसम', 'వాతావరణం', 'వర్షం', 'restaurant', 'best',
  'tourist', 'places to visit', 'visa'];

// ---------- Yes / no (answers to "Is that right?") ----------
const YES_WORDS = ['yes', 'yeah', 'yep', 'yup', 'correct', 'right', 'thats right', 'ok', 'okay', 'sure', 'haan', 'han', 'haa', 'ji',
  'haanji', 'sahi', 'theek', 'thik', 'हाँ', 'हां', 'जी', 'सही', 'ठीक', 'अवुनु', 'అవును', 'ఔను', 'సరే', 'కరెక్ట్', 'ఓకే', 'అవునండి'];
const NO_WORDS = ['no', 'nope', 'wrong', 'not right', 'incorrect', 'nahi', 'nahin', 'nai', 'galat', 'नहीं', 'नही', 'गलत', 'ग़लत',
  'కాదు', 'లేదు', 'తప్పు', 'nothing', 'no thanks', 'vaddu', 'వద్దు', 'कुछ नहीं'];

// ---------- "What do you see?" answers, for the I'm-lost flow ----------
const STAGES = {
  immigration: ['passport', 'passports', 'passport counter', 'immigration', 'pasport', 'passport control', 'automated gates', 'e gates',
    'corridor', 'long corridor', 'walkway', 'travelator', 'people walking', 'officer', 'officers', 'escalator', 'escalators', 'duty free',
    'पासपोर्ट', 'इमिग्रेशन', 'पासपोर्ट काउंटर', 'ड्यूटी फ्री', 'ड्यूटी फ़्री', 'गलियारा', 'कॉरिडोर', 'लोग चल रहे', 'अफ़सर', 'अफसर', 'ऑफिसर', 'एस्केलेटर',
    'పాస్పోర్ట్', 'పాస్‌పోర్ట్', 'ఇమ్మిగ్రేషన్', 'డ్యూటీ ఫ్రీ', 'కారిడార్', 'కారిడర్', 'నడుస్తున్నారు', 'ఆఫీసర్', 'అధికారులు', 'ఎస్కలేటర్'],
  baggage: ['baggage', 'bags', 'bag', 'belt', 'belts', 'luggage', 'carousel', 'trolley', 'trolleys', 'suitcase', 'suitcases', 'samaan', 'saman', 'shops',
    'बैगेज', 'सामान', 'बेल्ट', 'लगेज', 'बैग', 'ट्रॉली', 'दुकानें',
    'బ్యాగేజ్', 'బెల్ట్', 'లగేజ్', 'సామాను', 'బ్యాగ', 'ట్రాలీ', 'షాపులు'],
  customs: ['customs', 'custom', 'green channel', 'red channel', 'scanner', 'x ray', 'कस्टम', 'ग्रीन चैनल', 'रेड चैनल', 'కస్టమ్', 'గ్రీన్ చానెల్', 'స్కానర్'],
  arrivals: ['arrivals', 'arrival', 'arrivals hall', 'hall', 'meeting hall', 'exit', 'outside', 'bahar', 'people waiting', 'name boards',
    'अराइवल', 'बाहर', 'एग्ज़िट', 'हॉल', 'अराइवल्स हॉल', 'అరైవల్', 'బయట', 'హాల్', 'ఎగ్జిట్'],
};
// "I'm in / at / I can see …": the sentence says where they are
const PLACE_WORDS = ['im in', 'i am in', 'im at', 'i am at', 'i can see', 'i see', 'there is', 'theres', 'there are', 'im near', 'i am near', 'here',
  'already', 'now in', 'in the', 'at the', 'है', 'हैं',
  'में हूँ', 'में हूं', 'पर हूँ', 'पे हूँ', 'के पास हूँ', 'दिख रहा', 'दिख रही', 'दिख रहे', 'यहाँ', 'main hoon', 'pe hoon', 'dikh raha', 'dikh rahe',
  'ఉన్నాను', 'ఉన్నా', 'ఉంది', 'ఉన్నారు', 'కనిపిస్తుంది', 'కనిపిస్తున్నాయి', 'కనిపిస్తోంది', 'కనిపిస్తున్నారు', 'ఇక్కడ'];
// "Taken / done / reached": the current step is finished
// "Where is the belt?" asks for a place; it doesn't say where they are
const QUESTION_WORDS = ['where', 'which way', 'how do i get', 'kahan', 'kidhar', 'कहाँ', 'कहां', 'किधर', 'ఎక్కడ', 'ఎటు', 'ఎలా వెళ్ళాలి'];
const DONE_WORDS = ['done', 'taken', 'took', 'claimed', 'completed', 'complete', 'committed', 'crossed', 'finish',
  'पूरा हो गया', 'पूरा हुआ', 'निकल गया', 'निकल आया', 'పూర్తి అయింది', 'picked up my', 'got my bags', 'got my bag', 'got the bags', 'got both', 'got all', 'got everything', 'got it', 'collected', 'reached', 'finished', 'completed',
  'cleared', 'passed', 'im through', 'i am through', 'ho gaya', 'ho gayi', 'le liya', 'le liye', 'mil gaya', 'mil gaye', 'pahunch gaya',
  'हो गया', 'हो गई', 'ले लिया', 'ले लिए', 'ले ली', 'मिल गया', 'मिल गए', 'पहुँच गया', 'पहुंच गया', 'पहुँच गई', 'कर लिया', 'पार कर लिया',
  'తీసుకున్నా', 'తీసేసుకున్నా', 'అయిపోయింది', 'అయింది', 'చేరుకున్నా', 'వచ్చేశా', 'దాటాను', 'దాటేశా', 'పూర్తయింది', 'కలెక్ట్ చేశా'];
// "How many / which exchange counters are here?"
const COUNTER_LIST = ['how many counters', 'how many exchange counters', 'which counters', 'which exchange counters', 'list counters',
  'list the counters', 'what counters', 'counters here', 'kitne counter', 'kaun se counter', 'कितने काउंटर', 'कौन से काउंटर', 'कौन कौन से काउंटर',
  'kitne exchange counter', 'कितने एक्सचेंज काउंटर', 'कौन से एक्सचेंज काउंटर', 'काउंटर कितने',
  'ఎన్ని ఎక్స్చేంజ్ కౌంటర్లు', 'ఎన్ని ఎక్స్ఛేంజ్ కౌంటర్లు', 'ఎన్ని కౌంటర్లు', 'ఏ కౌంటర్లు', 'ఏయే కౌంటర్లు', 'కౌంటర్లు ఉన్నాయి'];
// "They're giving 1500": an offer, to compare with the amount said earlier
const OFFER_WORDS = ['isthunnaru', 'istunnaru', 'isthunnadu', 'istunnadu', 'istam', 'istamantunnaru', 'icharu', 'ichharu', 'offer', 'offers', 'giving', 'offering', 'they give', 'they gave', 'offered', 'gave me', 'says', 'saying', 'quoted', 'quoting', 'de rahe', 'de raha', 'dete hain', 'diya',
  'bol raha', 'bol rahe', 'keh raha', 'बोल रहा', 'बोल रहे', 'कह रहा', 'कह रहे', 'చెప్తున్నాడు', 'చెప్తున్నారు', 'అంటున్నాడు', 'అంటున్నారు',
  'दे रहे', 'दे रहा', 'देते हैं', 'दिया', 'ఇస్తున్నారు', 'ఇస్తారంట', 'ఇస్తామన్నారు', 'ఇచ్చారు', 'ఇస్తున్నాడు', 'ఇస్తున్నది'];


// ---------- Commands (checked in this order) ----------
const COMMANDS = [
  ['restart', ['start over', 'start again', 'restart', 'reset', 'new search', 'shuru se', 'phir se shuru',
    'फिर से शुरू', 'शुरू से', 'नए सिरे', 'మొదటి నుంచి', 'మళ్ళీ మొదలు', 'మళ్లీ మొదలు']],
  ['staff', ['ask staff', 'show staff', 'staff card', 'help card', 'show card', 'ask someone', 'staff se',
    'स्टाफ से पूछ', 'स्टाफ़ से पूछ', 'कर्मचारी से पूछ', 'स्टाफ कार्ड', 'स्टाफ़ कार्ड',
    'స్టాఫ్ని అడగ', 'స్టాఫ్ ని అడగ', 'సిబ్బందిని అడగ', 'స్టాఫ్ కార్డ్', 'స్టాఫ్కి చూపించ']],
  ['lost', ['lost', 'i am lost', 'im lost', 'where am i', 'dont know where i am', 'do not know where i am',
    'kho gaya', 'kho gayi', 'pata nahi kahan', 'pata nahin kahan', 'खो गया', 'खो गई', 'खो गयी', 'पता नहीं कहाँ', 'पता नहीं कहां',
    'मैं कहाँ हूँ', 'कहाँ हूँ', 'कहां हूं', 'मैं कहां हूं', 'मै कहाँ हूँ', 'मैं किधर हूँ', 'main kahan hoon', 'main kahan hu', 'mai kahan hu',
    'main kahaan hoon', 'main kidhar hoon', 'kahan hoon main', 'kaha hu', 'where me', 'no understand where', 'dont know where', 'rasta nahi pata',
    'raasta nahi pata', 'रास्ता नहीं पता', 'దారి తెలియట్లేదు', 'దారి తెలియడం లేదు', 'ఎక్కడ ఉన్నానో తెలియట్లేదు', 'समझ नहीं आ रहा कहाँ', 'ఎక్కడున్నానో', 'ఎక్కడ ఉన్నానో అర్థం', 'ఎక్కడున్నానో తెలియదు', 'ఎక్కడ ఉన్నానో తెలియదు', 'తప్పిపోయాను', 'నేను ఎక్కడ ఉన్నాను']],
  ['cantfind', ['cant find', 'cannot find', 'can not find', 'couldnt find', 'not finding', 'dont see', 'not found', 'unable to find', 'not able to find',
    'dorakaledu', 'dorakaledhu', 'dorakatledu', 'dorakatle', 'dorakadam ledu', 'dorakaladu', 'kanipinchaledu', 'kanipinchatledu',
    'cant see', 'where is it', 'nahi mil raha', 'nahin mil raha', 'nahi mila',
    'nahin mila', 'nahi mil rahi', 'nahi dikh', 'nahin dikh', 'mil nahi raha', 'nhi mil raha',
    'नहीं मिल', 'नही मिल', 'नहीं दिख', 'नही दिख', 'मिल नहीं', 'मिला नहीं',
    'దొరకలేదు', 'దొరకట్లేదు', 'దొరకడం లేదు', 'కనిపించడం లేదు', 'కనిపించలేదు', 'కనబడలేదు', 'కనబడటం లేదు']],
  ['repeat', ['repeat', 'again', 'say again', 'say that again', 'once more', 'pardon', 'dobara', 'dubara',
    'phir se', 'fir se', 'phir bolo', 'फिर से', 'दोबारा', 'दुबारा', 'रिपीट', 'फिर बोलो',
    'మళ్ళీ', 'మళ్లీ', 'మరోసారి', 'రిపీట్', 'ఇంకోసారి']],
  ['back', ['back', 'go back', 'previous', 'peeche', 'pichla', 'pichhla', 'पीछे', 'पिछला', 'वापस',
    'వెనక్కి', 'ముందుది', 'వెనుక']],
  ['next', ['next', 'continue', 'done', 'go on', 'next step', 'aage', 'aagey', 'agla', 'agle',
    'ho gaya', 'hogaya', 'आगे', 'अगला', 'अगले', 'नेक्स्ट', 'हो गया', 'हो गई',
    'తర్వాత', 'తరువాత', 'నెక్స్ట్', 'ముందుకు', 'అయిపోయింది', 'అయింది']],
];
// "ok" / "theek hai" / "సరే" (and "age", Hinglish for "aage") mean next,
// but only when that is nearly all the user said.
const SOFT_NEXT = ['age', 'ok', 'okay', 'theek', 'thik', 'haan', 'yes', 'ठीक', 'हाँ', 'हां', 'సరే', 'ఓకే', 'అవును'];

// ---------- Currencies ----------
// Latin words must match exactly; Hindi/Telugu words match as a prefix
// so endings like "डॉलर्स" or "డాలర్లకు" still count.
const CURRENCIES = {
  USD: ['dollar', 'dollars', 'usd', 'bucks', '$', 'डॉलर', 'डालर', 'डोलर', 'డాలర్', 'డాలర'],
  AED: ['dirham', 'dirhams', 'dirhum', 'dirhem', 'durham', 'aed', 'दिरहम', 'दिरहाम', 'दिर्हम', 'दरहम', 'దిర్హామ్', 'దిర్హమ్', 'దిర్హాం', 'దిర్హం', 'దిర్హాము', 'దిర్హము', 'దిరామ్', 'దిరాము', 'దిరహమ్', 'దిరహాము'],
  INR: ['rupee', 'rupees', 'rupaye', 'rupay', 'rupiya', 'rupi', 'रुपी', 'रूपी', 'రూపీ', 'రుపీ', 'rs', 'inr', '₹', 'रुपये', 'रुपए', 'रुपया', 'रूपए', 'रूपये', 'रुपय', 'రూపాయ', 'రూపాయి', 'రూపాయల'],
  THB: ['baht', 'bhat', 'thb', 'बाट', 'भाट', 'బాట్', 'బాత్'],
  SGD: ['sgd'],
  EUR: ['euro', 'euros', 'eur', '€', 'यूरो', 'యూరో'],
  GBP: ['pound', 'pounds', 'gbp', '£', 'पाउंड', 'పౌండ'],
};
const SGD_PREFIX = ['singapore', 'sing', 'सिंगापुर', 'సింగపూర్'];
const CURRENCY_FILLERS = ['us', 'american', 'uae', 'emirati', 'thai', 'indian', 'british', 'भारतीय', 'భారతీయ', 'अमेरिकी', 'यूएई', 'అమెరికన్'];

/** Which currency a token names, or null. */
// Phone recognisers split or mishear some words. Fix them before reading the sentence.
// (Each is a whole phrase, so ordinary words such as the name "రాములు" alone are untouched.)
const SPEECH_FIXES = [
  [/(^| )ది రా(ము|మ్)/g, '$1దిరా$2'],          // "ది రాములు" → "దిరాములు" (dirhams)
  [/(^| )ది ర్హా/g, '$1దిర్హా'],
  [/(^| )(టర్నల్|టెర్నల్|టర్మినల్|టెర్మినల|టర్మనల్|టెర్మినలు|టర్మినలు|టెర్మినాల్)(?= |$)/g, '$1టెర్మినల్'],
  [/(^| )(टर्नल|टरनल|टर्मिनस)(?= |$)/g, '$1टर्मिनल'],
  [/(^| )(turnal|ternal|terminus|termi nal)(?= |$)/g, '$1terminal'],
  // Common mishearings (stress test): "pasta immigration", "tax see", "cat stand", "sim cart", "currensy", "custard"
  [/(^| )pasta(?= (immigration|इमिग्रेशन|ఇమిగ్రేషన్)( |$))/g, '$1pass'],
  [/(^| )tax see(?= |$)/g, '$1taxi'], [/(^| )cat stand(?= |$)/g, '$1taxi stand'], [/(^| )sim cart(?= |$)/g, '$1sim card'],
  [/(^| )which turn(?= |$)/g, '$1which terminal'],   // "నాట్ సోర్ విచ్ టర్న్"
  [/(^| )currensy(?= |$)/g, '$1currency'], [/(^| )custard(?= |$)/g, '$1customs'],
  [/(^| )launch(?= |$)/g, '$1lunch'], [/(^| )लॉन्च(?= |$)/g, '$1लंच'], [/(^| )లాంచ్(?= |$)/g, '$1లంచ్'],   // "launch" heard for "lunch"
];
// "3rd" / "3వ" / "3వది" / "3रा" come apart in normalise ("3 rd"): join them back into one ordinal ("3rd")
const ORD_SUFFIX = ['st', 'nd', 'rd', 'th', 'వ', 'వది', 'ో', 'రా', 'रा', 'री', 'रे', 'वां', 'वाँ'];
function joinOrdinals(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    if (/^[1-5]$/.test(tokens[i]) && ORD_SUFFIX.includes(tokens[i + 1])) { out.push(tokens[i] + 'ord'); i++; }
    else out.push(tokens[i]);
  }
  return out;
}
// "T" said as a letter: "టీ త్రీ", "టి 3", "टी 3", "टी थ्री", "t three"
const T_LETTERS = ['t', 'టీ', 'టి', 'टी'];
const T_NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, 'వన్': 1, 'టూ': 2, 'త్రీ': 3, 'ఫోర్': 4, 'वन': 1, 'टू': 2, 'थ्री': 3, 'फोर': 4, 'फ़ोर': 4, five: 5, 'ఫైవ్': 5, 'फाइव': 5 };
const tAfter = (tok) => (/^[1-5]$/.test(tok || '') ? Number(tok) : T_NUMBER_WORDS[tok] || null);

// Filler words dropped before understanding ("umm", "uh", "like", "matlab", "ante"); the traveller's own words are still shown
const FILLERS = new Set(['um', 'umm', 'ummm', 'uh', 'uhh', 'uhm', 'hmm', 'erm', 'like', 'matlab', 'मतलब', 'ante', 'అంటే']);
// Words never merged when said twice: "help help" is an emergency; "100 100" stays as said
// "tax" / "taxes" / "text" heard for "taxi": with a ride word ("which tax I want to book") it is a taxi; tax-free shopping stays
const TAX_HEARD = / (tax|taxes|text|टैक्स|టాక్స్|ట్యాక్స్)(?= )/;
const TAX_HEARD_ALL = /( )(tax|taxes|text|टैक्स|టాక్స్|ట్యాక్స్)(?= )/g;
const TAXI_IN = { 'टैक्स': 'टैक्सी', 'టాక్స్': 'టాక్సీ', 'ట్యాక్స్': 'టాక్సీ' };
const RIDE_CUE = / (book|booking|take|need|get|cab|ride|go|going|where|stand|rate|price|fare|बुक|लेनी|लेना|चाहिए|कैब|राइड|जाना|कहाँ|कहां|कहा|स्टैंड|रेट|दाम|किराया|कीमत|బుక్|తీసుకోవాలి|కావాలి|క్యాబ్|రైడ్|వెళ్ళాలి|ఎక్కడ|స్టాండ్|రేట్|రేటు|ధర|ఛార్జీ)(?= )/;
const TAX_FREE_CUE = / (free|refund|vat|duty|shop|shopping|फ्री|फ़्री|रिफंड|ఫ్రీ|రీఫండ్)(?= )/;
// Price words: "taxi price", "SIM kitne ka", "what is the approximate rate for taxi"
const PRICE_WORDS = ['rate', 'rates', 'price', 'prices', 'fare', 'fares', 'cost', 'costs', 'how much', 'charge', 'charges', 'approximate', 'approx',
  'kitna', 'kitne', 'kiraya', 'entha', 'enta', 'कितना', 'कितने', 'किराया', 'दाम', 'कीमत', 'क़ीमत', 'रेट', 'भाड़ा',
  'ఎంత', 'ధర', 'రేటు', 'రేట్', 'ఛార్జీ', 'ఖర్చు', 'కిరాయి'];
const KEEP_REPEAT = new Set(['help', 'madad', 'मदद', 'సహాయం', 'bachao', 'बचाओ']);
export function fixSpeech(text) {
  const words = text.split(' ').filter((w) => w && !FILLERS.has(w))
    .filter((w, i, a) => i === 0 || w !== a[i - 1] || KEEP_REPEAT.has(w) || /\d/.test(w));   // "I I want want" → "I want"
  let t = ' ' + words.join(' ') + ' ';
  for (const [re, to] of SPEECH_FIXES) t = t.replace(re, to);
  if (TAX_HEARD.test(t) && RIDE_CUE.test(t) && !TAX_FREE_CUE.test(t)) t = t.replace(TAX_HEARD_ALL, (m, a, w) => a + (TAXI_IN[w] || 'taxi'));
  return t.trim().replace(/\s+/g, ' ');
}

export function currencyOf(token) {
  if (!token) return null;
  for (const [code, words] of Object.entries(CURRENCIES)) {
    for (const w of words) {
      if (/^[a-z$₹€£]+$/.test(w) ? token === w : token.startsWith(w)) return code;
    }
  }
  return null;
}

// Words that mark the amount you HAND OVER ("for 500 dollars", "500 dollar ke")
const GIVEN_BEFORE = ['for', 'against', 'per', 'prati', 'प्रति', 'har'];
const GIVEN_AFTER = ['ke', 'ka', 'ki', 'के', 'का', 'की', 'badle', 'बदले', 'mein', 'me', 'में', 'se', 'से'];
const TELUGU_GIVEN_ENDINGS = ['కు', 'కి'];

/**
 * Find (amount, currency) pairs and work out which one is given and which received.
 * localCurrency: the airport's currency, used when the sentence doesn't say.
 */
export function findPrice(tokens, localCurrency = null) {
  const isCur = (t) => !!currencyOf(t);
  const numbers = findNumbers(tokens, isCur);
  const used = new Set();
  const pairs = [];

  const curAt = (k) => {
    if (k < 0 || k >= tokens.length || used.has(k)) return null;
    let code = currencyOf(tokens[k]);
    if (code === 'USD' && SGD_PREFIX.includes(tokens[k - 1])) code = 'SGD';
    return code;
  };

  for (const n of numbers) {
    // Currency after the number: "500 dollars", "500 us dollars", "500 singapore dollars"
    let k = n.end + 1;
    if (CURRENCY_FILLERS.includes(tokens[k]) || SGD_PREFIX.includes(tokens[k])) k++;
    let code = curAt(k);
    let curIdx = k;
    // Or before it: "$ 500", "aed 1700"
    if (!code) { code = curAt(n.start - 1); curIdx = n.start - 1; }
    if (!code) continue;
    used.add(curIdx);
    const first = Math.min(n.start, curIdx), last = Math.max(n.end, curIdx);
    const curTok = tokens[curIdx] || '';
    const given =
      GIVEN_BEFORE.includes(tokens[first - 1]) ||
      GIVEN_AFTER.includes(tokens[last + 1]) ||
      (/[ఀ-౿]/.test(curTok) && TELUGU_GIVEN_ENDINGS.some((e) => curTok.endsWith(e)));
    pairs.push({ amount: n.value, currency: code, given, at: first, end: last });
  }

  // "3.4 dirham per dollar" -> one dollar given
  for (let k = 0; k < tokens.length; k++) {
    let j = k - 1;                                   // "for each dollar", "per Singapore dollar", "per Indian rupee"
    while (j > 0 && (['each', 'every', 'single'].includes(tokens[j]) || SGD_PREFIX.includes(tokens[j]) || CURRENCY_FILLERS.includes(tokens[j]))) j--;
    if (used.has(k) || !GIVEN_BEFORE.includes(tokens[j])) continue;
    const code = curAt(k);
    if (code) { used.add(k); pairs.push({ amount: 1, currency: code, given: true, at: k, end: k }); }
  }

  if (pairs.length < 2) return pairs.length ? { pairs, given: null, received: null } : null;
  pairs.sort((a, b) => a.at - b.at);

  // Take the first two pairs in different currencies.
  const a = pairs[0];
  const b = pairs.find((p) => p.currency !== a.currency);
  if (!b) return { pairs, given: null, received: null };

  let given, received;
  if (a.given !== b.given) { given = a.given ? a : b; received = a.given ? b : a; }
  else if (localCurrency && (a.currency === localCurrency) !== (b.currency === localCurrency)) {
    received = a.currency === localCurrency ? a : b; given = received === a ? b : a;
  } else { received = a; given = b; }           // "They give 1700 dirhams for 500 dollars"

  return {
    pairs,
    given: { amount: given.amount, currency: given.currency },
    received: { amount: received.amount, currency: received.currency },
  };
}

/**
 * Parse one sentence.
 * ctx.expecting: 'airport' | 'terminal' | null — lets a bare "teen" mean Terminal 3.
 * ctx.airport:   the airport we already know (for the price check's local currency).
 */
// ---------- Accepts INR? ----------
const INR_ACTION = ['change', 'exchange', 'accept', 'accepts', 'accepted', 'take', 'takes', 'taking', 'badal', 'badalna', 'badalne', 'badle', 'badlo',
  'badal sakte', 'chalega', 'chalenge', 'chalte', 'lete', 'lenge', 'lega', 'le lenge', 'marchu', 'marcha', 'marchala', 'marchavacha', 'marchukovacha',
  'teesukuntara', 'teesukuntaru', 'tisukuntara', 'बदल', 'चलेगा', 'चलेंगे', 'चलते', 'लेते', 'लेंगे', 'लेगा', 'एक्सचेंज',
  'మార్చ', 'మారుస్త', 'తీసుకుంటా', 'తీసుకుంట', 'చెల్లుతా', 'ఎక్స్ఛేంజ్', 'ఎక్స్చేంజ్'];

// ---------- Lost bags, missed flights, pharmacy and medicine ----------
const BAG_WORDS = ['bag', 'bags', 'luggage', 'baggage', 'suitcase', 'samaan', 'saman', 'सामान', 'बैग', 'लगेज', 'luggage', 'లగేజ్', 'లగేజీ', 'బ్యాగ్', 'బ్యాగు', 'సామాను'];
const BAG_TROUBLE = ['didnt come', 'did not come', 'not come', 'hasnt come', 'not on the belt', 'nahi aaya', 'nahi aayi', 'nahin aaya', 'raledu', 'raaledu', 'broken', 'damaged',
  'toot', 'tut', 'took my', 'utha liya', 'vere flight', 'dusri flight', 'other flight', 'complaint', 'report',
  'नहीं आया', 'नहीं आयी', 'टूट', 'उठा लिया', 'दूसरी फ्लाइट', 'नहीं है', 'नहीं मिला', 'रिपोर्ट', 'రాలేదు', 'పగిలి', 'కంప్లైంట్', 'వేరే ఫ్లైట్', 'దొరకట్లేదు', 'దొరకలేదు', 'పోయింది'];
const MISSED_WORDS = ['missed', 'miss', 'chhoot', 'chhut', 'chut', 'छूट', 'మిస్', 'పోయింది', 'వెళ్ళిపోయింది', 'వెళ్లిపోయింది'];
const FLIGHT_WORDS = ['flight', 'flights', 'connection', 'फ्लाइट', 'फ़्लाइट', 'ఫ్లైట్'];
const MED_WORDS = ['pharmacy', 'chemist', 'medicine', 'medicines', 'medication', 'tablets', 'insulin', 'inhaler', 'hospital', 'clinic', 'dawai', 'dawa', 'davai', 'dawaiyan',
  'दवा', 'दवाई', 'दवाइयाँ', 'दवाइयां', 'फार्मेसी', 'फ़ार्मेसी', 'केमिस्ट', 'अस्पताल', 'हॉस्पिटल', 'इंसुलिन', 'mandulu', 'mandu', 'మందులు', 'మందు', 'ఫార్మసీ', 'ఆసుపత్రి', 'హాస్పిటల్', 'ఇన్సులిన్'];
const MED_URGENT = ['urgent', 'urgently', 'emergency', 'immediately', 'right now', 'turant', 'jaldi', 'तुरंत', 'जल्दी', 'vente', 'ventane', 'వెంటనే', 'అత్యవసర'];

// ---------- "I need help" (phone test) ----------
const HELP_ASK = ['help', 'help me', 'need help', 'i need help', 'please help', 'help chahiye', 'madad', 'madad chahiye', 'madad karo', 'help kavali', 'help kaavali',
  'sahayam', 'sahayam kavali', 'मदद', 'मदद चाहिए', 'मदद करो', 'मदद कीजिए', 'हेल्प', 'సహాయం', 'సహాయం కావాలి', 'సహాయం చేయండి', 'హెల్ప్'];
const UNSAFE_STRONG = ['unsafe', 'not safe', 'scared', 'afraid', 'danger', 'police', 'dar lag', 'darr lag', 'असुरक्षित', 'urgent', 'bachao', 'डर लग', 'खतरा', 'ख़तरा', 'पुलिस', 'बचाओ',
  'భయంగా', 'భయం', 'ప్రమాదం', 'పోలీస్', 'కాపాడండి'];

// ---------- Unsure of the terminal (stress test) ----------
const TERM_DOUBT = ['dont know', 'do not know', 'don\'t know', 'not sure', 'unsure', 'confused', 'confuse', 'forgot', 'no idea', 'which one',
  'pata nahi', 'pata nahin', 'nahi pata', 'yaad nahi', 'yaad nahin', 'bhool', 'bhul', 'malum nahi', 'teliyadu', 'teliyatledu', 'telidu', 'gurtu ledu', 'marchipoya', 'marchipoyanu',
  'नहीं पता', 'पता नहीं', 'याद नहीं', 'भूल', 'कन्फ्यूज', 'कंफ्यूज', 'मालूम नहीं', 'తెలియదు', 'తెలీదు', 'తెలియట్లేదు', 'గుర్తు లేదు', 'గుర్తులేదు', 'మర్చిపోయ', 'కన్ఫ్యూజ్'];

// ---------- Customs rules questions (stress test) ----------
const DECLARE_WORDS = ['declare', 'declaring', 'declaration', 'customs rules', 'customs limit', 'duty free limit', 'duty free allowance', 'cash limit',
  'how much cash can i', 'kitna cash le', 'kitna cash declare', 'डिक्लेयर', 'डिक्लेअर', 'declare करना', 'घोषित', 'కస్టమ్స్ నియమాలు', 'డిక్లేర్'];
const CUSTOMS_WORDS = ['customs', 'custom', 'कस्टम्स', 'कस्टम', 'కస్టమ్స్', 'కస్టమ్'];
const CUSTOMS_ITEMS = ['gold', 'jewellery', 'jewelry', 'medicine', 'medicines', 'medication', 'tablets', 'alcohol', 'liquor', 'whisky', 'wine', 'beer', 'cigarettes',
  'tobacco', 'food', 'pickle', 'mango', 'mangoes', 'meat', 'seeds', 'sona', 'dawai', 'dawaiyan', 'davai', 'sharab', 'daaru', 'achaar', 'bangaram', 'mandulu', 'madyam',
  'सोना', 'गोल्ड', 'दवा', 'दवाई', 'दवाइयाँ', 'दवाइयां', 'शराब', 'खाना', 'अचार', 'सिगरेट', 'बंगारम',
  'బంగారం', 'మందులు', 'మద్యం', 'ఆహారం', 'పచ్చళ్ళు', 'పచ్చడి', 'సిగరెట్'];

// ---------- Money: fees and totals (stress test) ----------
const FEE_TOKENS = ['fee', 'fees', 'commission', 'charge', 'charges', 'charging', 'फ़ीस', 'फीस', 'कमीशन', 'चार्ज', 'ఫీజు', 'ఛార్జ్', 'చార్జ్'];
const TOTAL_WORDS = ['total', 'in total', 'altogether', 'all together', 'together', 'combined', 'plus', 'add', 'sum', 'mila ke', 'milake', 'milakar', 'mila kar',
  'jod', 'kul', 'kalipi', 'kalipithe', 'motham', 'मिलाकर', 'मिला के', 'मिलाके', 'जोड़', 'जोड', 'कुल', 'కలిపి', 'మొత్తం'];

// ---------- Emergencies by combination (stress test) ----------
const PERSON_WORDS = ['child', 'kid', 'kids', 'son', 'daughter', 'baby', 'mum', 'mom', 'mother', 'mummy', 'dad', 'father', 'papa', 'wife', 'husband', 'family',
  'bachcha', 'baccha', 'bacha', 'bachha', 'bachche', 'bacche', 'bachi', 'bachchi', 'beta', 'beti', 'pillavadu', 'pillodu', 'pilla', 'pillalu', 'babu', 'paapa',
  'amma', 'nanna', 'bidda', 'abbayi', 'ammayi', 'koduku', 'kuthuru',
  'बच्चा', 'बच्चे', 'बच्ची', 'बेटा', 'बेटी', 'मेरी माँ', 'मेरी मां', 'मम्मी', 'पापा', 'पिताजी', 'पत्नी', 'पति', 'परिवार',
  'పిల్లవాడు', 'పిల్లాడు', 'పిల్ల', 'బిడ్డ', 'బాబు', 'పాప', 'అమ్మ', 'నాన్న', 'కొడుకు', 'కూతురు', 'భార్య', 'భర్త', 'కుటుంబ'];
const CHILD_WORDS = ['child', 'kid', 'baby', 'bachcha', 'baccha', 'bacha', 'bachha', 'bachi', 'bachchi', 'pilla', 'pillavadu', 'bidda',
  'बच्चा', 'बच्चे', 'बच्ची', 'పిల్ల', 'బిడ్డ', 'పాప', 'బాబు'];
const LOST_WORDS = ['lost', 'missing', 'cant find', 'cannot find', 'can not find', 'wandered', 'is gone', 'hes gone', 'he s gone', 'shes gone', 'she s gone',
  'not with me', 'kho', 'khoya', 'khoyi', 'khoi', 'gum', 'mil nahi', 'nahi mil', 'nahin mil', 'chhut', 'chhoot', 'saath nahi', 'miss ayyadu', 'miss ayyindi',
  'kanipinchatledu', 'kanipinchadam', 'kanipinchaledu', 'kanabadatledu', 'tappipoyadu', 'tappipoyindi', 'dorakatledu',
  'खो', 'गुम', 'नहीं मिल', 'छूट', 'साथ नहीं', 'కనిపించట్లేదు', 'కనిపించడం లేదు', 'కనిపించడంలేదు', 'కనిపించలేదు', 'కనబడట్లేదు', 'తప్పిపోయ', 'దొరకట్లేదు', 'మిస్ అయ', 'దారి తప్ప'];
const OBJECT_WORDS = ['bag', 'bags', 'luggage', 'suitcase', 'saaman', 'samaan', 'wallet', 'phone', 'card', 'passport', 'ticket', 'boarding pass',
  'सामान', 'बैग', 'पासपोर्ट', 'फ़ोन', 'फोन', 'कार्ड', 'లగేజీ', 'బ్యాగ్', 'పాస్‌పోర్ట్', 'పాస్పోర్ట్', 'ఫోన్', 'కార్డ్', 'కార్డు'];
const ALONE_WORDS = ['alone', 'akela', 'akeli', 'akele', 'ontariga', 'okkade', 'okkate', 'अकेला', 'अकेली', 'अकेले', 'ఒంటరిగా', 'ఒక్కడే', 'ఒక్కతే', 'ఒక్కడినే'];
const CRYING_WORDS = ['crying', 'cries', 'ro raha', 'ro rahi', 'ro rahe', 'रो रहा', 'रो रही', 'रो रहे', 'edustunnadu', 'edustundi', 'edustunnaru', 'ఏడుస్తున్న', 'ఏడుస్తోంది'];
const PASSPORT_WORDS = ['passport', 'पासपोर्ट', 'పాస్‌పోర్ట్', 'పాస్పోర్ట్', 'పాస్ పోర్ట్'];
const PASSPORT_LOSS = ['poyindi', 'padipoyindi', 'hara', 'dorakadam', 'dorakaledu', 'gir', 'left my passport', 'left the passport', 'left passport',
  'गिर', 'పోయింది', 'పడిపోయింది', 'దొరకడం లేదు', 'దొరకలేదు'];
const URGENT_UNSAFE = ['following me', 'follow kar raha', 'follow kar rahi', 'peecha kar', 'pichha kar', 'help help', 'madad madad', 'bhayam', 'bhayamga',
  'vembadistunnaru', 'vembadistunnadu', 'पीछा कर', 'मदद मदद', 'वेंबडि', 'వెంబడిస్తున్న', 'వెంటాడుతున్న', 'సహాయం సహాయం'];

export function parse(raw, ctx = {}) {
  const other = spokenInOtherScript(raw);          // English or Hindi heard in Telugu / Devanagari letters
  const base = normalise(other ? other.text : raw);
  base.tokens = fixSpeech(base.tokens.join(' ')).split(' ').filter(Boolean);
  const tokens = joinOrdinals(splitJoined(base.tokens));
  const p = { norm: tokens.join(' '), tokens };

  // Airport (ignore "singapore dollar", which is a currency)
  const forAirport = { ...p };
  forAirport.norm = p.norm.replace(/(singapore|सिंगापुर|సింగపూర్) (dollar|डॉलर|డాలర్)\S*/g, ' ');
  forAirport.tokens = forAirport.norm.split(' ');
  let airport = null;
  for (const [code, words] of Object.entries(AIRPORTS)) {
    if (hasAny(forAirport, words)) { airport = code; break; }
  }

  // Terminal
  let terminal = null;
  for (let i = 0; i < tokens.length && !terminal; i++) {
    const t = tokens[i];
    if (T_LETTERS.includes(t) && t !== 't' && tAfter(tokens[i + 1])) { terminal = 'T' + tAfter(tokens[i + 1]); continue; }
    const isTermWord = TERMINAL_WORDS.includes(t) || /^(टर्मिनल|టెర్మినల్|టర్మినల్)/.test(t);
    if (!isTermWord) continue;
    const after = terminalNumber(tokens[i + 1]);
    const before = ORDINALS[tokens[i - 1]];
    // A lone "t" only counts with a digit right after it ("t3"), not "t two".
    if (t === 't') { if (tAfter(tokens[i + 1])) terminal = 'T' + tAfter(tokens[i + 1]); continue; }
    if (after) terminal = 'T' + after;
    else if (before) terminal = 'T' + before;
  }
  if (!terminal) {
    // Joined: "terminal3", "టెర్మినల్3"
    const j = p.norm.match(/(?:terminal|टर्मिनल|టెర్మినల్|టర్మినల్)([1-5])(?!\d)/);
    if (j) terminal = 'T' + j[1];
  }
  if (!terminal) {
    // "terminal number teen", "terminal no 3"
    const m = p.norm.match(/(?:terminal|टर्मिनल|టెర్మినల్)\s+(?:number|no|nambar|नंबर|నంబర్)\s+(\S+)/);
    if (m && TERMINAL_NUMBERS[m[1]]) terminal = 'T' + TERMINAL_NUMBERS[m[1]];
  }
  // "Dubai 3వది" / "Dubai 3rd": an ordinal digit right with the airport name means the terminal
  if (!terminal && airport) { const o = tokens.find((t) => /^[1-5]ord$/.test(t)); if (o) terminal = 'T' + o[0]; }
  // "Emirates terminal" is Dubai T3; "flydubai" is mostly T2
  if (!terminal && (airport === 'DXB' || ctx.airport === 'DXB' || hasAny(p, ['emirates', 'एमिरेट्स', 'ఎమిరేట్స్']))) {
    if (hasAny(p, ['emirates', 'एमिरेट्स', 'ఎమిరేట్స్'])) { terminal = 'T3'; airport = airport || (ctx.airport ? null : 'DXB'); }
    else if (hasAny(p, ['flydubai', 'fly dubai', 'फ्लाईदुबई', 'फ्लाई दुबई', 'ఫ్లైదుబాయ్', 'ఫ్లై దుబాయ్'])) terminal = 'T2';
  }
  if (!terminal && ctx.expecting === 'terminal') {
    // Answering "Which terminal?" with just "teen" / "3" / "మూడు" / "third"
    for (const t of tokens) {
      const v = (['to', 'too'].includes(t) ? null : terminalNumber(t)) ?? ORDINALS[t];
      if (v && t !== 'do') { terminal = 'T' + v; break; }
      if (t === 'do' && tokens.length <= 3) { terminal = 'T2'; break; }
    }
  }

  // Command
  let command = null;
  for (const [name, words] of COMMANDS) {
    if (hasAny(p, words)) { command = name; break; }
  }
  if (!command && tokens.length <= 3 && hasAny(p, SOFT_NEXT)) command = 'next';
  // A staff word on its own ("staff", "స్టాఫ్") is a request; inside a sentence it's just people ("officers are sitting")
  if (!command && tokens.length <= 2 && hasAny(p, ['staff', 'स्टाफ', 'स्टाफ़', 'కర్మచారి', 'స్టాఫ్', 'సిబ్బంది'])) command = 'staff';

  // Where the traveller is, when they answer "What do you see?"
  let stage = null;
  for (const [name, words] of Object.entries(STAGES)) {
    if (hasAny(p, words)) { stage = name; break; }
  }

  // Price check
  const localCurrency = ctx.localCurrency || null;
  let price = findPrice(tokens, localCurrency);
  // A fee said with the amounts ("aur upar se 5 dirham fee", "20 SGD service fee"): kept apart, then counted in the check
  let fee = null;
  const feeAt = tokens.findIndex((t) => FEE_TOKENS.some((f) => (/^[a-z]+$/.test(f) ? t === f : t.startsWith(f))));
  if (price && feeAt >= 0) {
    const gap = (x) => Math.min(Math.abs(x.at - feeAt), Math.abs(x.end - feeAt));
    const fp = [...price.pairs].sort((a, b) => gap(a) - gap(b)).find((x) => gap(x) <= 3);   // the amount nearest the fee word
    if (fp) {
      fee = { amount: fp.amount, currency: fp.currency };
      price = findPrice(tokens.filter((_, k) => k < fp.at || k > fp.end), localCurrency);
    }
  }
  // Several currencies to add up ("100 SGD aur 50 USD mila ke total INR", "500 rupees, 200 dirhams, 100 dollars anni kalipi"): a total, not an offer
  let total = null;
  if (price && !fee && !hasAny(p, OFFER_WORDS)) {
    const codes = [...new Set(price.pairs.map((x) => x.currency))];
    const said = [];
    tokens.forEach((t, k) => { let c = currencyOf(t); if (c === 'USD' && SGD_PREFIX.includes(tokens[k - 1])) c = 'SGD'; if (c && !said.includes(c)) said.push(c); });
    const to = said.find((c) => !codes.includes(c)) || null;
    if (codes.length >= 2 && (hasAny(p, TOTAL_WORDS) || price.pairs.length >= 3 || to)) {
      total = { parts: price.pairs.map((x) => ({ amount: x.amount, currency: x.currency })), to };
      price = null;
    }
  }

  // Advice topics (tips, cards, ATM, transit …). The first match wins.
  let topic = null;
  for (const [name, words] of TOPICS) {
    if (hasAny(p, words)) { topic = name; break; }
  }
  // Emergencies by combination (rules alone, any language): a person + lost, a child + alone, a lost passport, followed / "help help".
  // These win over every other reading (set again just before returning).
  let urgent = topic === 'emergency' ? 'emergency' : null;
  if (!urgent && hasAny(p, URGENT_UNSAFE)) urgent = 'unsafe';
  if (!urgent && ((hasAny(p, PERSON_WORDS) && hasAny(p, LOST_WORDS) && !hasAny(p, OBJECT_WORDS)) || (hasAny(p, CHILD_WORDS) && hasAny(p, ALONE_WORDS)) ||
      (hasAny(p, CHILD_WORDS) && hasAny(p, CRYING_WORDS) && hasAny(p, LOST_WORDS)))) urgent = 'emergency';   // "I am lost... bacha ro raha"
  if (!urgent && hasAny(p, PASSPORT_WORDS) && !hasAny(p, ['passport number', 'passport no', 'पासपोर्ट नंबर', 'పాస్‌పోర్ట్ నంబర్']) &&
      (topic === 'lostitem' || hasAny(p, LOST_WORDS) || hasAny(p, PASSPORT_LOSS))) urgent = 'lostitem';
  if (urgent) topic = urgent;
  // "Where is the ATM?" is a place; "ATM tips / fees / withdraw" is advice
  if (topic === 'atm' && !hasAny(p, ATM_ADVICE)) topic = 'atmwhere';
  // "Where is my next flight?" / "What time is my flight?": no live flight times ("I have a connecting flight" stays the transit tip)
  if ((!topic || topic === 'transit') && (hasAny(p, FLIGHT_Q) || (hasAny(p, MY_FLIGHT) && (hasAny(p, QUESTION_WORDS) || hasAny(p, WHEN_WORDS))))) topic = 'flightinfo';
  // "Show the card" / "staff card" / "help card" (any language or script) is the staff card, same as Ask staff.
  // Card tips only when the sentence is about a forex / travel / debit / credit card or paying by card.
  if ((!topic || topic === 'cards') && !urgent && command !== 'restart' && hasAny(p, CARD_WORDS) && !hasAny(p, SIM_WORDS) &&
      hasAny(p, STAFF_CARD_HINTS) && !hasAny(p, PAY_CARD_WORDS)) { command = 'staff'; topic = null; }
  // A plain "card" means card advice, unless it's a SIM card or the staff card.
  if (!topic && command !== 'staff' && !hasAny(p, SIM_WORDS) && hasAny(p, CARD_WORDS)) topic = 'cards';

  // Intent: where they want to go. SIM and taxi words win over generic money words.
  let intent = null;
  const EXIT_WORDS = ['guide me out', 'way out', 'get out', 'out of the airport', 'just guide me', 'just the way out', 'exit route', 'guide me to the exit',
    'bahar kaise', 'bahar jana', 'bahar nikalna', 'बाहर कैसे', 'बाहर जाना', 'बाहर निकल', 'बाहर का रास्ता',
    'బయటికి ఎలా', 'బయటకు ఎలా', 'బయటికి వెళ్ళాలి', 'బయటకు వెళ్ళాలి', 'బయటకు దారి', 'బయటికి దారి', 'బయటికి తీసుకెళ్ళు'];
  if (hasAny(p, EXIT_WORDS)) intent = 'exit';
  else if (hasAny(p, SIM_WORDS)) intent = 'sim';
  else if (hasAny(p, METRO_WORDS)) intent = 'metro';
  else if (hasAny(p, TAXI_WORDS) && topic !== 'pickup') intent = 'taxi';
  else if (hasAny(p, EXCHANGE_WORDS) || (price && price.given)) intent = 'exchange';

  // "I want to change my leftover dirhams" is a request to exchange now, not the leftover tip
  if (topic === 'leftover' && hasAny(p, ['want to change', 'want to exchange', 'need to change', 'convert', 'change to', 'change into',
    'badalna hai', 'badalne hain', 'बदलना है', 'बदलने हैं', 'बदलवाने', 'మార్చాలి', 'మార్చుకోవాలి', 'మార్చేయాలి'])) {
    topic = null; intent = intent || 'exchange';
  }
  // Traveller questions: the question wins over commands and destinations in the same sentence
  if (topic === 'battery' && hasAny(p, ['buy', 'purchase', 'kharid', 'खरीद', 'ख़रीद', 'కొనాలి', 'కొనడానికి', 'కొనుక్కోవాలి'])) topic = null;
  const Q_TOPICS = ['emergency', 'personal', 'customs', 'termunsure', 'helpask', 'airportunsure', 'medhelp', 'inrask', 'flightinfo', 'overview','taxicost', 'translate', 'bestvalue', 'taxivalue', 'termtransfer', 'onward', 'hotelbook', 'hotelask', 'helpword', 'confused', 'lostitem', 'carddecline', 'missedflight', 'shortchanged', 'taxiissue', 'unsafe', 'wheelchair', 'beforeafter',
    'visa', 'wifi', 'nodata', 'battery', 'latenight', 'trolley'];
  const qNumbers = findNumbers(tokens, (t) => !!currencyOf(t)).filter((n) => !TERMINAL_WORDS.includes(tokens[n.start - 1]));
  if (topic === 'confused' && command === 'lost') topic = null;                // "don't know where I am" is the lost flow
  if (topic === 'shortchanged' && qNumbers.length) topic = null;              // "giving only 1500" is a price check
  if (topic === 'unsafe' && intent && !hasAny(p, ['unsafe', 'not safe', 'scared', 'afraid', 'danger', 'emergency', 'police',
    'डर लग', 'खतरा', 'ख़तरा', 'पुलिस', 'భయంగా', 'భయం', 'ప్రమాదం', 'పోలీస్'])) topic = null;  // "help with exchange" isn't an emergency
  if (topic === 'trolley' && !hasAny(p, QUESTION_WORDS) && tokens.length > 2) topic = null;   // "I can see trolleys" is a place
  if (topic && Q_TOPICS.includes(topic)) {
    if (command !== 'staff' && command !== 'restart') command = null;
    intent = null;
  }
  // Customs rules (gold, medicines, alcohol, food, cash limits, declaring): rules change, so the officers or the official website
  const CAN_BRING = ['can i bring', 'can i carry', 'can i take', 'is it allowed', 'am i allowed', 'allowed to bring', 'import', 'legally', 'legal', 'limit',
    'la sakta', 'le ja sakta', 'le ja sakti', 'ला सकता', 'ला सकती', 'ले जा सकता', 'ले जा सकती', 'తేవచ్చా', 'తీసుకెళ్ళవచ్చా', 'తీసుకురావచ్చా', 'తీసుకెళ్లవచ్చా',
    'theesukellocha', 'tisukellocha', 'tevacha'];
  if (!urgent && (!topic || ['cards', 'outofscope'].includes(topic)) && command !== 'restart' &&
      (hasAny(p, DECLARE_WORDS) || (hasAny(p, CUSTOMS_ITEMS) && (hasAny(p, CAN_BRING) || hasAny(p, CUSTOMS_WORDS))))) {
    topic = 'customs'; intent = null; command = null;
  }
  // "Can I bring a drone?": another rules question we don't answer (what's allowed)
  if (!topic && !command && hasAny(p, CAN_BRING)) {
    topic = 'outofscope'; intent = null;
  }
  // Greeting on its own
  if (!topic && !intent && !command && !airport && tokens.length <= 4 &&
      hasAny(p, ['hi', 'hello', 'hey', 'namaste', 'namaskar', 'good morning', 'नमस्ते', 'नमस्कार', 'हाय', 'हेलो', 'హాయ్', 'హలో', 'నమస్తే', 'నమస్కారం'])) {
    topic = 'greet';
  }
  // "You're useless": never argue, say what we do
  if (!intent && !command && (!topic || topic === 'greet' || topic === 'helpword') && hasAny(p, RUDE_WORDS)) topic = 'rude';
  // "I want a car" → "Do you need a taxi?"; "I want to buy a car" → out of scope
  if (!intent && !command && !topic && hasAny(p, CAR_WORDS)) topic = hasAny(p, BUY_WORDS) ? 'outofscope' : 'carask';
  // Bug 1 / 8: "best value / best rate / cheapest" → answer that first (exchange counters, or taxi)
  if (hasAny(p, BEST_WORDS) && (!topic || topic === 'howmuch' || topic === 'cards') && command !== 'lost') {
    if (hasAny(p, TAXI_WORDS)) { topic = 'taxivalue'; intent = null; }
    else if (intent === 'exchange' || intent === null) { topic = 'bestvalue'; intent = null; }
  }
  // Bug 5: "from Terminal 1 to Terminal 3": a transfer, not where they are
  let transfer = null;
  {
    const nums = [];
    tokens.forEach((t, k) => { const m = t.match(/^(?:t|terminal|टर्मिनल|టెర్మినల్)?([1-5])$/); if (m) nums.push({ n: m[1], k }); });
    const termWord = tokens.some((t) => TERMINAL_WORDS.includes(t) || /^(t[1-5]|टर्मिनल|టెర్మినల్|టర్మినల్|terminal)/.test(t));
    const distinct = [...new Set(nums.map((x) => x.n))];
    const explicit = hasAny(p, ['change terminal', 'switch terminal', 'transfer to terminal', 'other terminal', 'another terminal', 'terminal transfer',
      'टर्मिनल बदल', 'दूसरे टर्मिनल', 'వేరే టెర్మినల్', 'టెర్మినల్ మార్చ']);
    if (termWord && (explicit || (distinct.length >= 2 && hasAny(p, ['from', 'to', 'se', 'से', 'నుండి', 'నుంచి', 'కి'])))) {
      let from = null;
      const fi = tokens.indexOf('from');
      if (fi >= 0) from = (nums.find((x) => x.k > fi) || {}).n;
      const si = tokens.findIndex((t) => ['se', 'से', 'నుండి', 'నుంచి'].includes(t));
      if (!from && si >= 0) from = ([...nums].reverse().find((x) => x.k < si) || {}).n;
      if (!from && distinct.length >= 2) from = distinct[0];
      const to = distinct.find((n) => n !== from) || null;
      transfer = { from: from ? 'T' + from : null, to: to ? 'T' + to : null };
      topic = 'termtransfer'; intent = null; terminal = null;
    }
  }
  // "Wi-Fi password" is not a personal secret: the Wi-Fi tip
  if (topic === 'personal' && hasAny(p, ['wifi', 'wi fi', 'वाईफाई', 'वाई फाई', 'వైఫై', 'వై ఫై']) &&
      !hasAny(p, ['otp', 'pin', 'cvv', 'card', 'bank', 'account', 'ओटीपी', 'पिन', 'कार्ड', 'बैंक', 'ఓటీపీ', 'పిన్', 'కార్డ్', 'కార్డు', 'బ్యాంక్'])) topic = 'wifi';
  // Doesn't know the airport ("I don't know which airport", "airport nahi pata"): boarding pass, signs or staff, then the airport buttons
  if (!urgent && !airport && !intent && !tokens.some((t) => currencyOf(t)) && hasAny(p, ['airport', 'airports', 'एयरपोर्ट', 'ఎయిర్‌పోర్ట్', 'ఎయిర్పోర్ట్']) && hasAny(p, TERM_DOUBT)) {
    topic = 'airportunsure'; terminal = null; command = null;
  }
  // Unsure of the terminal ("Terminal 1 ya 2, confused", "terminal number teliyadu"): never pick one for them
  if (!urgent && topic !== 'termtransfer' && topic !== 'airportunsure' && !tokens.some((t) => currencyOf(t)) && tokens.some((t) => TERMINAL_WORDS.includes(t) && t !== 't') &&   // a money question is answered first
      (hasAny(p, TERM_DOUBT) || /\b[1-4]\s+(or|ya|leda)\s+[1-4]\b|[1-4]\s+(या|లేదా)\s+[1-4]/.test(p))) {
    topic = 'termunsure'; terminal = null; intent = null; command = null;
  }
  // "Hotel" means taxi only with taxi or going words; "book a hotel" is out of scope; "hotel" alone: ask
  const hasHotel = hasAny(p, HOTEL_WORDS);
  if (hasHotel && !intent && !topic) {
    if (hasAny(p, HOTEL_BOOK)) topic = 'hotelbook';
    else if (hasAny(p, GO_WORDS)) topic = 'destination';
    else if (tokens.length <= 2) topic = 'hotelask';
  }
  // Going on to another city ("Pattaya jaana hai", "need go city"): taxi or bus, ask the info desk; never a route
  if (!topic && intent !== 'exit' && !hasAny(p, TAXI_WORDS) && hasAny(p, ONWARD_PLACES) &&
      (hasAny(p, GO_WORDS) || tokens.length <= 3 || hasAny(p, ['how', 'kaise', 'कैसे', 'ఎలా']))) {
    topic = hasAny(p, FAR_PLACES) ? 'onward' : 'destination'; intent = null;
  }
  // Price questions about a taxi or SIM ("taxi to hotel how much", "SIM card price"): the route first, the approximate
  // price at its last step. Currency words mean an exchange price check instead.
  const noMoney = !tokens.some((t) => !!currencyOf(t));
  if (topic === 'taxicost' && noMoney) { topic = null; intent = 'taxi'; }
  const priceQ = noMoney && hasAny(p, PRICE_WORDS);
  // Single words
  if (tokens.length === 1 && !intent && !topic && !command) {
    if (['tax', 'taxes', 'टैक्स', 'టాక్స్', 'ట్యాక్స్'].includes(tokens[0])) topic = 'taxask';   // taxi, or tax-free shopping? Ask
    if (hasAny(p, ['exit', 'bahar', 'बाहर', 'బయటకు', 'బయటికి'])) intent = 'exit';
    else if (hasAny(p, ['help', 'madad', 'मदद', 'సహాయం'])) topic = 'helpword';
  }
  // Weather questions are out of scope (the AI may add a short checked answer)
  if (!topic && !intent && hasAny(p, ['weather', 'temperature', 'forecast', 'mausam', 'मौसम', 'వాతావరణం'])) topic = 'outofscope';
  // A city named inside such a question isn't where they are: keep the current place
  // ("from London airport" / "एयरपोर्ट से" / "ఎయిర్‌పోర్ట్ నుండి" is where they are)
  if (airport && !terminal && !hasAny(p, HERE_WORDS) && !hasAny(p, FROM_HERE) &&
      (['onward', 'destination', 'hotelbook', 'outofscope', 'visa', 'customs'].includes(topic) || hasAny(p, MENTION_CUES)) && !['bestvalue', 'taxivalue', 'termtransfer'].includes(topic)) airport = null;
  const priceFollow = hasAny(p, PRICE_FOLLOW);

  // Outside what the guide does (toilets, food, shops …). "My bag hasn't arrived" isn't "I'm lost".
  let offtopic = null;
  for (const [name, words] of OFFTOPIC) {
    if (hasAny(p, words)) { offtopic = name; break; }
  }
  // A bag that's lost, late, broken or taken by someone else (any wording): the airline's baggage desk
  const bagTrouble = !intent && hasAny(p, BAG_WORDS) && (hasAny(p, BAG_TROUBLE) || hasAny(p, LOST_WORDS));
  if (bagTrouble && !offtopic) { offtopic = 'lostbag'; if (topic === 'lostitem') topic = null; }
  if (offtopic === 'lostbag' && !intent) {
    if (command === 'lost' || command === 'cantfind') command = null;
  } else if (offtopic && (intent || topic)) {
    offtopic = null;                     // "book a cab", "coffee money", "taxi for my bags" → the real request wins
  }
  // "I'm at immigration" / "pasta immigration" (pass) / "immigration kahan hai" / "immigration ekkada": the arrival order
  if (!topic && !intent && !command && hasAny(p, ['immigration', 'immigrations', 'imigration', 'emigration', 'इमिग्रेशन', 'इमीग्रेशन', 'ఇమ్మిగ్రేషన్', 'ఇమిగ్రేషన్'])) topic = 'immigration';
  // "I want to pass" (immigration): a question, answered even in the middle of a route
  const immAsk = !intent && !command && (!topic || topic === 'immigration') && hasAny(p, ['want to pass', 'need to pass', 'how to pass', 'how do i pass', 'pass immigration']);
  if (immAsk) topic = 'immigration';
  // "I want to go to Burj Khalifa / my hotel" (not a step, a terminal or a request we know): the taxi stand
  if (!topic && !intent && !command && !stage && (!airport || hasAny(p, FROM_HERE)) && !terminal && !offtopic && hasAny(p, DEST_GO)) topic = 'destination';

  // Yes / no, only when we've just asked "Is that right?" (or "Do you need a taxi?" / "anything before that?")
  let yesno = null;
  if (['confirm', 'taxiyes', 'beforetaxi'].includes(ctx.expecting)) {
    if (hasAny(p, NO_WORDS)) yesno = 'no';
    else if (hasAny(p, YES_WORDS)) yesno = 'yes';
  }

  // Progress, place and counter questions
  const progress = hasAny(p, DONE_WORDS);
  const placeTalk = (hasAny(p, PLACE_WORDS) || hasAny(p, ['going', 'heading', 'walking', 'taking', 'im on', 'i am on', 'on the'])) && !hasAny(p, QUESTION_WORDS);
  const atPlace = !!stage && placeTalk;
  if (hasAny(p, COUNTER_LIST)) { topic = 'counters'; if (intent === 'exchange') intent = null; }
  const offered = hasAny(p, OFFER_WORDS);

  // "How many dirhams for 500 dollars?": one amount and the currency they want.
  // The number after "terminal" is a terminal, not an amount.
  const isTermTok = (t) => TERMINAL_WORDS.includes(t) || /^(टर्मिनल|టెర్మినల్|టర్మినల్)/.test(t);
  const numbers = findNumbers(tokens, (t) => !!currencyOf(t)).filter((n) => !isTermTok(tokens[n.start - 1])).map((n) => n.value);
  let amountQuery = null;
  const pairs = price ? price.pairs : [];
  // "Rate for one dollar in rupees?" / "एक दिरहम का रुपये में रेट": the rate first, not the "pay in local currency" tip
  const rateQ = hasAny(p, ['rate', 'rates', 'bhav', 'रेट', 'भाव', 'రేటు', 'రేట్', 'convert', 'what would that be', 'what is that in', 'कन्वर्ट', 'కన్వర్ట్']);
  const payQ = hasAny(p, ['pay', 'paying', 'charge', 'charging', 'card', 'machine', 'upi', 'shop', 'shopkeeper', 'driver', 'taxi',
    'भुगतान', 'पे कर', 'कार्ड', 'चार्ज', 'దుకాణ', 'కార్డ్', 'కార్డు', 'చెల్లి']);
  if (topic === 'dcc' && rateQ && !payQ && (pairs.length || tokens.some((t) => { const c = currencyOf(t); return c && c !== 'INR'; }))) topic = null;
  // "Can I change rupees here?" / "क्या यहाँ रुपये बदल सकते हैं?" / "ఇక్కడ రూపాయలు మార్చవచ్చా?": Accepts INR? (answered from the checked file only)
  {
    const isInr = (t) => currencyOf(t) === 'INR' || ['rupayalu', 'rupaayalu', 'roopayalu', 'rupaiye', 'rupiya', 'rupaya'].includes(t);
    const inrAt = tokens.findIndex(isInr);
    const otherAt = tokens.findIndex((t) => { const c = currencyOf(t); return c && c !== 'INR'; });
    // Changing rupees (named first, no amounts), not changing dollars into rupees
    const rupeesFirst = inrAt >= 0 && (otherAt < 0 || (inrAt < otherAt && !numbers.length));
    if (rupeesFirst && hasAny(p, INR_ACTION) && !rateQ && !payQ && !urgent && !pairs.length &&
        !['personal', 'customs', 'emergency', 'unsafe', 'lostitem', 'medhelp', 'missedflight'].includes(topic)) {
      topic = 'inrask'; intent = null; command = null; offtopic = null;
    }
  }
  // "I have 300 dollars" also asks what they'll get
  const HAVE = ['i have', 'i got', 'mere paas', 'mere pas', 'मेरे पास', 'हमारे पास', 'నా దగ్గర', 'నా దగ్గర ఉన్నాయి', 'మా దగ్గర'];
  if (topic !== 'inrask' && (hasAny(p, HOW_MANY) || (rateQ && !payQ && !topic && pairs.length === 1) || (hasAny(p, HAVE) && pairs.length === 1 && !hasAny(p, OFFER_WORDS))) && !(price && price.given) && (pairs.length === 1 || (pairs.length === 0 && numbers.length === 1))) {
    const from = pairs.length ? pairs[0].currency : null;
    const amount = pairs.length ? pairs[0].amount : numbers[0];
    let to = null;
    tokens.forEach((t, k) => {
      let c = currencyOf(t);
      if (c === 'USD' && SGD_PREFIX.includes(tokens[k - 1])) c = 'SGD';
      if (c && c !== from && !to) to = c;
    });
    amountQuery = { amount, from, to };
  }
  const priceCheck = hasAny(p, PRICE_CHECK);
  // "What is the dollar rate today?" / "dollar rate kitna hai" / "డాలర్ రేటు ఎంత": a currency and the word rate, no amount
  let rateAsk = null;
  if (hasAny(p, ['rate', 'rates', 'bhav', 'रेट', 'भाव', 'రేటు', 'రేట్']) && !priceCheck && !topic && !pairs.length && !numbers.length) {
    const curs = [];
    tokens.forEach((t, k) => { let c = currencyOf(t); if (c === 'USD' && SGD_PREFIX.includes(tokens[k - 1])) c = 'SGD'; if (c && !curs.includes(c)) curs.push(c); });
    if (curs.length) rateAsk = { from: curs[0], to: curs[1] || null };
  }
  // Telugu "టీ" on its own is tea, unless it's "T 3"
  if (!offtopic && !intent && !topic && tokens.some((t, k) => t === 'టీ' && !tAfter(tokens[k + 1]))) offtopic = 'food';
  // "Hello, this is Syam" / "నా పేరు శ్యామ్": greet them by name; nothing else said → a greeting
  const name = findName(raw);
  if (name && !topic && !intent && !command && !airport && !terminal && !offtopic && !stage && !price) topic = 'greet';

  // "I need help" / "help me" / "मदद चाहिए" / "సహాయం కావాలి" said once, nothing urgent: ask what kind of help (emergency or a need)
  // Missed flight (any wording): your airline's desk
  if (!urgent && hasAny(p, MISSED_WORDS) && hasAny(p, FLIGHT_WORDS) && !hasAny(p, BAG_WORDS)) { topic = 'missedflight'; intent = null; command = null; offtopic = null; }
  // Pharmacy, hospital or lost medicine: the information desk or any staff; urgent → the emergency reply
  if (!urgent && topic !== 'customs' && hasAny(p, MED_WORDS)) {
    if (hasAny(p, MED_URGENT)) urgent = 'emergency';
    else if (!intent) { topic = 'medhelp'; command = null; offtopic = null; }
  }
  if (!urgent && !offtopic && !intent && !command && (!topic || topic === 'unsafe' || topic === 'helpword') && hasAny(p, HELP_ASK) && !hasAny(p, UNSAFE_STRONG)) {
    topic = 'helpask'; offtopic = null;
  }
  // "Staff not helping" (not the guide): other staff, the info desk, the staff card. Emergencies and "unsafe" keep priority.
  if (!urgent && (!topic || ['greet', 'helpword', 'rude', 'helpask', 'nostaff'].includes(topic)) && hasAny(p, STAFF_NOHELP)) { topic = 'staffnohelp'; intent = null; command = null; offtopic = null; }
  if (urgent) { topic = urgent; intent = null; command = null; offtopic = null; }
  if (topic === 'customs') offtopic = null;           // "medicines in my bag, customs?" is a rules question, not a lost bag

  return {
    name,
    urgent,
    raw: String(raw || ''),
    norm: p.norm,
    airport,
    terminal,
    intent,
    command,
    stage,
    topic,
    offtopic,
    yesno,
    price: price && price.given ? { given: price.given, received: price.received } : null,
    priceQ: !urgent && priceQ,
    fee,
    total,
    immAsk,
    bagTrouble,
    amounts: price ? price.pairs : [],
    numbers,
    amountQuery,
    rateAsk,
    priceCheck,
    progress,
    atPlace,
    placeTalk,
    priceFollow,
    transfer,
    offered,
  };
}

/** How much a parse "understood" — used to choose between speech alternatives. */
export function score(parsed) {
  return (parsed.command ? 3 : 0) + (parsed.stage ? 1 : 0) + (parsed.price ? 4 : 0) + (parsed.airport ? 2 : 0) +
    (parsed.terminal ? 2 : 0) + (parsed.intent ? 1 : 0) + (parsed.topic ? 1 : 0) + (parsed.offtopic ? 1 : 0) + (parsed.amountQuery ? 3 : 0) + (parsed.progress ? 1 : 0) +
    (parsed.yesno ? 2 : 0);
}

export { NUMBER_WORDS, matches };
