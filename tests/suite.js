// suite.js — test cases for the parser, numbers, price check and the full flow.
// Runs in Node (tests/run-tests.js) and in a browser (import this file and call runSuite).

import { parse } from '../public/js/parser.js';
import { findNumbers, splitJoined } from '../public/js/numbers.js';
import { normalise, detectLang, spokenInOtherScript } from '../public/js/text.js';
import { comparePrice, pickRates } from '../public/js/price.js';
import { handle, initialState, afterEmergencyCard, emergencyMenu, emergencyPick, snapshot, restore, faqFor, addToHistory, clearHistory, HISTORY_EARLIER } from '../public/js/dialog.js';
import { say, ui, spokenName, staffLines } from '../public/js/phrases.js';
import { inrLines, inrLabel, inrShortLabel } from '../public/js/inr.js';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildRoute, approxLine } from '../public/js/decide.js';
import { createReadyGate } from '../public/js/ready.js';
const assets = JSON.parse(readFileSync(new URL('../public/assets.json', import.meta.url), 'utf8'));

const num = (s) => {
  const n = findNumbers(splitJoined(normalise(s).tokens));
  return n.length ? n[0].value : null;
};

// ---------- 1. Understanding sentences (English, Hindi, Hinglish, Telugu) ----------
export const PARSE_CASES = [
  // [language, sentence, expected fields, context]
  ['en', "I'm at Dubai terminal 3, I need to change currency", { airport: 'DXB', terminal: 'T3', intent: 'exchange' }],
  ['en', 'Dubai T1, where can I exchange money?', { airport: 'DXB', terminal: 'T1', intent: 'exchange' }],
  ['en', 'Bangkok airport money exchange', { airport: 'BKK', intent: 'exchange' }],
  ['en', 'third terminal Dubai', { airport: 'DXB', terminal: 'T3' }],
  ['hi', 'मैं दुबई टर्मिनल ३ पर हूँ, पैसे बदलने हैं', { airport: 'DXB', terminal: 'T3', intent: 'exchange' }],
  ['hi', 'दुबई टर्मिनल दो', { airport: 'DXB', terminal: 'T2' }],
  ['hi', 'दुबई के तीसरे टर्मिनल पर करेंसी एक्सचेंज कहाँ है', { airport: 'DXB', terminal: 'T3', intent: 'exchange' }],
  ['hinglish', 'dubai terminal teen pe hoon paise exchange karne hai', { airport: 'DXB', terminal: 'T3', intent: 'exchange' }],
  ['hinglish', 'Dubai T1 currency exchange kahan hai', { airport: 'DXB', terminal: 'T1', intent: 'exchange' }],
  ['hinglish', 'singapore changi terminal 2 paise badalne hain', { airport: 'SIN', terminal: 'T2', intent: 'exchange' }],
  ['te', 'నేను దుబాయ్ టెర్మినల్ 3 లో ఉన్నాను, డబ్బు మార్చాలి', { airport: 'DXB', terminal: 'T3', intent: 'exchange' }],
  ['te', 'దుబాయ్ టెర్మినల్ మూడు', { airport: 'DXB', terminal: 'T3' }],
  ['te', 'దుబాయ్ మూడో టెర్మినల్‌లో కరెన్సీ ఎక్కడ', { airport: 'DXB', terminal: 'T3', intent: 'exchange' }],
  // Answering "Which terminal?" with one word
  ['hinglish', 'teen', { terminal: 'T3' }, { expecting: 'terminal' }],
  ['hi', 'तीन', { terminal: 'T3' }, { expecting: 'terminal' }],
  ['te', 'మూడు', { terminal: 'T3' }, { expecting: 'terminal' }],
  ['en', 'terminal one', { terminal: 'T1' }],
  // Commands
  ['en', 'next', { command: 'next' }],
  ['en', "I can't find it", { command: 'cantfind' }],
  ['en', 'say that again', { command: 'repeat' }],
  ['en', 'start over', { command: 'restart' }],
  ['hinglish', 'aage', { command: 'next' }],
  ['hinglish', 'phir se bolo', { command: 'repeat' }],
  ['hinglish', 'counter nahi mil raha', { command: 'cantfind' }],
  ['hi', 'अगला', { command: 'next' }],
  ['hi', 'दोबारा बोलो', { command: 'repeat' }],
  ['hi', 'नहीं मिल रहा', { command: 'cantfind' }],
  ['te', 'దొరకలేదు', { command: 'cantfind' }],
  ['te', 'మళ్ళీ చెప్పండి', { command: 'repeat' }],
  ['te', 'తర్వాత', { command: 'next' }],
  // SIM and taxi (the phrases from the phone test)
  ['en', 'I want a SIM', { intent: 'sim' }],
  ['en', 'where can I buy a sim card', { intent: 'sim' }],
  ['en', 'taxi stand', { intent: 'taxi' }],
  ['en', 'I need a cab to my hotel', { intent: 'taxi' }],
  ['hi', 'मुझे सिम चाहिए', { intent: 'sim' }],
  ['hi', 'होटल जाने के लिए टैक्सी', { intent: 'taxi' }],
  ['hi', 'कैब कहाँ मिलेगी', { intent: 'taxi' }],
  ['hinglish', 'mujhe sim card chahiye', { intent: 'sim' }],
  ['hinglish', 'hotel ke liye taxi chahiye', { intent: 'taxi' }],
  ['te', 'సిమ్ కావాలి', { intent: 'sim' }],
  ['te', 'సిమ్ కార్డ్ ఎక్కడ', { intent: 'sim' }],
  ['te', 'హోటల్‌కి టాక్సీ', { intent: 'taxi' }],
  ['te', 'క్యాబ్ కావాలి', { intent: 'taxi' }],
  ['en', 'Dubai T3 sim', { airport: 'DXB', terminal: 'T3', intent: 'sim' }],
  // New airports
  ['en', 'London terminal 2, change money', { airport: 'LHR', terminal: 'T2', intent: 'exchange' }],
  ['hi', 'दिल्ली टर्मिनल ३ पैसे बदलने हैं', { airport: 'DEL', terminal: 'T3', intent: 'exchange' }],
  ['te', 'లండన్ టెర్మినల్ 5', { airport: 'LHR', terminal: 'T5' }],
  // Lost, ask staff, and "what do you see?" answers
  ['en', "I'm lost", { command: 'lost' }],
  ['hi', 'पता नहीं कहाँ हूँ', { command: 'lost' }],
  ['te', 'నేను ఎక్కడున్నానో తెలియదు', { command: 'lost' }],
  ['en', 'ask staff', { command: 'staff' }],
  ['hi', 'स्टाफ से पूछना है', { command: 'staff' }],
  ['te', 'స్టాఫ్‌ని అడగాలి', { command: 'staff' }],
  ['en', 'I see passport counters', { stage: 'immigration' }],
  ['hi', 'कस्टम्स दिख रहा है', { stage: 'customs' }],
  ['te', 'అరైవల్స్ హాల్', { stage: 'arrivals' }],
  // Off-topic requests → staff (all three languages)
  ['en', 'where is the toilet', { offtopic: 'toilet', intent: null }],
  ['en', 'I want to buy some books', { offtopic: 'shop' }],
  ['en', 'where can I buy alcohol', { offtopic: 'shop' }],
  ['en', 'I need coffee', { offtopic: 'food' }],
  ['en', 'where is the duty free', { offtopic: 'shop' }],
  ['en', 'which way to the lounge', { offtopic: 'lounge' }],
  ['en', 'is there a prayer room', { offtopic: 'prayer' }],
  ['en', "my bag hasn't arrived", { offtopic: 'lostbag', command: null }],
  ['en', 'I lost my luggage', { offtopic: 'lostbag', command: null }],
  ['hi', 'टॉयलेट कहाँ है', { offtopic: 'toilet' }],
  ['hi', 'मुझे भूख लगी है, खाना कहाँ मिलेगा', { offtopic: 'food' }],
  ['hi', 'नमाज़ के लिए जगह', { offtopic: 'prayer' }],
  ['hi', 'मेरा सामान नहीं आया', { offtopic: 'lostbag', command: null }],
  ['hi', 'ड्यूटी फ्री कहाँ है', { offtopic: 'shop' }],
  ['hinglish', 'washroom kahan hai', { offtopic: 'toilet' }],
  ['hinglish', 'chai kahan milegi', { offtopic: 'food' }],
  ['hinglish', 'mera bag kho gaya', { offtopic: 'lostbag', command: null }],
  ['te', 'టాయిలెట్ ఎక్కడ', { offtopic: 'toilet' }],
  ['te', 'కాఫీ ఎక్కడ దొరుకుతుంది', { offtopic: 'food' }],
  ['te', 'లాంజ్ ఎక్కడ ఉంది', { offtopic: 'lounge' }],
  ['te', 'నా బ్యాగ్ రాలేదు', { offtopic: 'lostbag', command: null }],
  ['en', 'book a cab to my hotel', { intent: 'taxi', offtopic: null }],
  // Metro and advice topics
  ['en', 'where is the metro', { intent: 'metro' }],
  ['hi', 'मेट्रो कहाँ है', { intent: 'metro' }],
  ['te', 'మెట్రో ఎక్కడ', { intent: 'metro' }],
  ['en', 'I have a connecting flight', { topic: 'transit' }],
  ['hi', 'मेरी कनेक्टिंग फ़्लाइट है', { topic: 'transit' }],
  ['te', 'నాకు కనెక్టింగ్ ఫ్లైట్ ఉంది', { topic: 'transit' }],
  ['en', 'the counter is closed', { topic: 'closed' }],
  ['hi', 'काउंटर बंद है', { topic: 'closed' }],
  ['te', 'కౌంటర్ మూసి ఉంది', { topic: 'closed' }],
  ['en', 'how much money should I change', { topic: 'howmuch' }],
  ['hi', 'कितने पैसे बदलूँ', { topic: 'howmuch' }],
  ['te', 'ఎంత డబ్బు మార్చాలి', { topic: 'howmuch' }],
  ['en', 'the card machine asks rupees or dirhams', { topic: 'dcc' }],
  ['hinglish', 'rupaye mein pay karun ya dirham mein', { topic: 'dcc' }],
  ['en', 'where is an ATM', { topic: 'atmwhere' }],
  ['hi', 'एटीएम कहाँ है', { topic: 'atmwhere' }],
  ['te', 'ఏటీఎం ఎక్కడ', { topic: 'atmwhere' }],
  ['en', 'ATM tips', { topic: 'atm' }],
  ['hi', 'एटीएम की सलाह दीजिए', { topic: 'atm' }],
  ['te', 'ఏటీఎం చిట్కాలు', { topic: 'atm' }],
  ['en', 'I have a forex card', { topic: 'forex' }],
  ['en', 'can I use my credit card', { topic: 'credit' }],
  ['en', 'what about my debit card', { topic: 'debit' }],
  ['hi', 'मेरे पास फॉरेक्स कार्ड है', { topic: 'forex' }],
  ['hi', 'क्रेडिट कार्ड से पैसे निकालूँ?', { topic: 'credit' }],
  ['te', 'నా దగ్గర డెబిట్ కార్డ్ ఉంది', { topic: 'debit' }],
  ['en', 'I have a card, what should I do', { topic: 'cards' }],
  ['en', 'my driver is picking me up', { topic: 'pickup', intent: null }],
  ['te', 'నా డ్రైవర్ పికప్ చేస్తాడు', { topic: 'pickup' }],
  ['en', 'any tips', { topic: 'tips' }],
  ['hi', 'कुछ सलाह दीजिए', { topic: 'tips' }],
  ['hi', 'टिप्स बताइए', { topic: 'tips' }],
  ['te', 'చిట్కాలు చెప్పండి', { topic: 'tips' }],
  ['en', 'traps to avoid', { topic: 'traps' }],
  ['hi', 'धोखे बताइए', { topic: 'traps' }],
  ['te', 'మోసాలు చెప్పండి', { topic: 'traps' }],
  // Yes / no only count when we've just asked "Is that right?"
  ['en', 'yes', { yesno: 'yes' }, { expecting: 'confirm' }],
  ['hi', 'हाँ सही है', { yesno: 'yes' }, { expecting: 'confirm' }],
  ['te', 'అవును', { yesno: 'yes' }, { expecting: 'confirm' }],
  ['hi', 'नहीं', { yesno: 'no' }, { expecting: 'confirm' }],
  ['te', 'కాదు', { yesno: 'no' }, { expecting: 'confirm' }],
  ['en', 'no', { yesno: null }],
  // Leftover currency and excess baggage tips
  ['en', 'what do I do with leftover currency', { topic: 'leftover' }],
  ['hinglish', 'bacha hua paisa kya karun', { topic: 'leftover' }],
  ['hi', 'बचे हुए पैसे का क्या करूँ', { topic: 'leftover' }],
  ['te', 'మిగిలిన డబ్బు ఏం చేయాలి', { topic: 'leftover' }],
  ['en', 'I have excess baggage', { topic: 'excessbag', offtopic: null }],
  ['hinglish', 'extra baggage ka paisa dena hai', { topic: 'excessbag' }],
  ['hi', 'अतिरिक्त सामान का पैसा देना है', { topic: 'excessbag', offtopic: null }],
  ['te', 'అదనపు లగేజీ ఉంది', { topic: 'excessbag' }],

  // ---- Round 5: Syam's Telugu phone test, with Hindi and English versions ----
  // Terminal number variants
  ['te', 'దుబాయ్ టెర్మినల్ మూడ్', { airport: 'DXB', terminal: 'T3' }],
  ['te', 'దుబాయ్ టెర్మినల్ మూడు', { airport: 'DXB', terminal: 'T3' }],
  ['te', 'దుబాయ్ మూడో టెర్మినల్', { airport: 'DXB', terminal: 'T3' }],
  ['te', 'దుబాయ్ టెర్మినల్ త్రీ', { airport: 'DXB', terminal: 'T3' }],
  ['te', 'దుబాయ్ టెర్మినల్ మూడులో ఉన్నాను', { airport: 'DXB', terminal: 'T3' }],
  ['te', 'ఢిల్లీ టెర్మినల్ ఒకటి', { airport: 'DEL', terminal: 'T1' }],
  ['te', 'ఢిల్లీ టెర్మినల్ వన్', { airport: 'DEL', terminal: 'T1' }],
  ['te', 'లండన్ టెర్మినల్ రెండు', { airport: 'LHR', terminal: 'T2' }],
  ['te', 'లండన్ టెర్మినల్ టూ', { airport: 'LHR', terminal: 'T2' }],
  ['te', 'మూడ్', { terminal: 'T3' }, { expecting: 'terminal' }],
  ['te', 'త్రీ', { terminal: 'T3' }, { expecting: 'terminal' }],
  ['te', 'వన్', { terminal: 'T1' }, { expecting: 'terminal' }],
  ['hi', 'दुबई टर्मिनल थ्री', { airport: 'DXB', terminal: 'T3' }],
  ['hi', 'दुबई टर्मिनल तीन', { airport: 'DXB', terminal: 'T3' }],
  ['hi', 'दिल्ली टर्मिनल वन', { airport: 'DEL', terminal: 'T1' }],
  ['hi', 'लंदन टर्मिनल टू', { airport: 'LHR', terminal: 'T2' }],
  ['hi', 'दुबई तीसरा टर्मिनल', { airport: 'DXB', terminal: 'T3' }],
  ['hi', 'थ्री', { terminal: 'T3' }, { expecting: 'terminal' }],
  ['en', 'dubai terminal3', { airport: 'DXB', terminal: 'T3' }],
  ['en', 'dubai terminal tree', { airport: 'DXB', terminal: 'T3' }],
  // "Where is the ATM?" vs ATM tips
  ['hinglish', 'atm kahan hai', { topic: 'atmwhere' }],
  ['te', 'ఢిల్లీ టెర్మినల్ 3 ఏటీఎం ఎక్కడ', { airport: 'DEL', terminal: 'T3', topic: 'atmwhere' }],
  ['en', 'how do I withdraw from an ATM safely', { topic: 'atm' }],
  // Traps are never tips
  ['te', 'ట్రాప్స్ చెప్పండి', { topic: 'traps' }],
  ['te', 'మోసాల గురించి చెప్పండి', { topic: 'traps' }],
  ['te', 'స్కామ్‌లు ఏంటి', { topic: 'traps' }],
  ['te', 'మోసం', { topic: 'traps' }],
  ['hi', 'जाल बताइए', { topic: 'traps' }],
  ['hi', 'धोखा कैसे होता है', { topic: 'traps' }],
  ['en', 'any scams I should know', { topic: 'traps' }],
  ['en', 'traps', { topic: 'traps' }],
  // Food and drink → staff card
  ['te', 'టీ ఎక్కడ దొరుకుతుంది', { offtopic: 'food' }],
  ['te', 'టీ', { offtopic: 'food' }],
  ['te', 'స్నాక్స్ ఎక్కడ', { offtopic: 'food' }],
  ['te', 'టిఫిన్ ఎక్కడ', { offtopic: 'food' }],
  ['te', 'మంచినీళ్ళు కావాలి', { offtopic: 'water' }],
  ['te', 'కాఫీ ఎక్కడ', { offtopic: 'food' }],
  ['hi', 'चाय कहाँ मिलेगी', { offtopic: 'food', command: null }],
  ['hi', 'नाश्ता कहाँ है', { offtopic: 'food', command: null }],
  ['hi', 'पीने का पानी', { offtopic: 'water' }],
  ['hinglish', 'chai kahan milegi', { offtopic: 'food' }],
  ['en', 'where can I get a snack', { offtopic: 'food' }],
  ['en', 'I need water', { offtopic: 'water' }],
  ['en', 'tiffin', { offtopic: 'food' }],
  // "कहाँ" (where) is not "हाँ" (yes)
  ['hi', 'काउंटर कहाँ है', { command: null }],
  // Nobody here / app help / price check / how many
  ['te', 'ఇక్కడ ఎవరూ లేరు', { topic: 'nostaff' }],
  ['hi', 'यहाँ कोई नहीं है', { topic: 'nostaff' }],
  ['hinglish', 'yahan koi nahi hai', { topic: 'nostaff' }],
  ['en', 'nobody is here', { topic: 'nostaff' }],
  ['te', 'ఆఫ్‌లైన్‌లో ఎలా వాడాలి', { topic: 'apphelp' }],
  ['te', 'ఫ్లైట్ మోడ్‌లో పని చేస్తుందా', { topic: 'apphelp' }],
  ['te', 'హోమ్ స్క్రీన్‌లో ఎలా పెట్టాలి', { topic: 'apphelp' }],
  ['hi', 'ऑफ़लाइन कैसे चलेगा', { topic: 'apphelp' }],
  ['hi', 'फ़्लाइट मोड में चलेगा क्या', { topic: 'apphelp' }],
  ['en', 'does it work in flight mode', { topic: 'apphelp' }],
  ['en', 'how do I save for my trip', { topic: 'apphelp' }],
  ['te', 'రేటు చెక్', { priceCheck: true, price: null }],
  ['hi', 'रेट चेक करना है', { priceCheck: true }],
  ['en', 'price check', { priceCheck: true }],
  ['te', '500 డాలర్లకు ఎన్ని దిర్హామ్‌లు వస్తాయి', { amountQuery: { amount: 500, from: 'USD', to: 'AED' } }],
  ['hi', '500 डॉलर के कितने दिरहम मिलेंगे', { amountQuery: { amount: 500, from: 'USD', to: 'AED' } }],
  ['hinglish', '100 dollar ke kitne baht milenge', { amountQuery: { amount: 100, from: 'USD', to: 'THB' } }],
  ['en', 'how many baht for 100 dollars', { amountQuery: { amount: 100, from: 'USD', to: 'THB' } }],
  ['en', 'how many SGD for 10000 rupees', { amountQuery: { amount: 10000, from: 'INR', to: 'SGD' } }],
  ['en', 'how many dirhams for 500', { amountQuery: { amount: 500, from: null, to: 'AED' } }],
  // ---- Syam's exact sentences from the Telugu phone test (word for word, mishearings included) ----
  ['te', 'నేను టెర్మినల్ మూడ్ లో ఉన్నాను', { terminal: 'T3' }],
  ['te', 'కానీ ఇక్కడ ఎవరూ లేరు', { topic: 'nostaff' }],
  ['te', 'ఇక్కడ ఎవరూ లేరు నేను మాట్లాడతాను', { topic: 'nostaff' }],
  ['te', 'ప్రైస్ చెక్ చేయాలనుకుంటున్నాను', { priceCheck: true, price: null }],
  ['te', 'నాకు 500 డాలర్లకి ఎన్ని ది రాములు వస్తాయి', { amountQuery: { amount: 500, from: 'USD', to: 'AED' } }],
  ['te', 'ఢిల్లీ టర్నల్ త్రీ లో ఏటీఎం ఎక్కడ ఉంది', { airport: 'DEL', terminal: 'T3', topic: 'atmwhere' }],
  ['te', 'నాకు ఇవన్నీ కావాలి నేను ఫ్లైట్ మోడ్ లో వెళ్తున్న ఇవన్నీ నాకు చూపించాలి', { topic: 'apphelp' }],
  // The mishearing fixes don't touch ordinary words: "రాములు" alone is a name, not dirhams
  ['te', 'రాములు గారు ఎక్కడ', { amountQuery: null, numbers: [] }],
  // ---- Changi T3 test (Telugu, exact), with Hindi and English versions ----
  ['te', 'సింగపూర్ చాంగి టెర్మినల్ 3 లో ఎన్ని ఎక్స్చేంజ్ కౌంటర్లు ఉన్నాయి', { airport: 'SIN', terminal: 'T3', topic: 'counters', amountQuery: null }],
  ['te', 'పొడవైన కారిడార్ ఉంది, జనం నడుస్తున్నారు', { stage: 'immigration', atPlace: true, command: null }],
  ['te', 'నాకు ఇప్పుడు ఒక కౌంటర్ కనిపిస్తుంది అక్కడ ఆఫీసర్స్ కూర్చునే ఉన్నారు', { stage: 'immigration', atPlace: true, command: null }],
  ['te', 'తీసుకున్నాను', { progress: true, topic: null, command: null }],
  ['te', 'బ్యాగ్ తీసుకున్నాను', { progress: true, stage: 'baggage', topic: null }],
  ['te', 'నేనెప్పుడూ హాల్లో ఉన్నాను', { stage: 'arrivals', atPlace: true }],
  ['te', 'నా దగ్గర ఇప్పుడు 1000 డాలర్లు ఉన్నాయి దానికి నాకే అంత వస్తాయి', { amountQuery: { amount: 1000, from: 'USD', to: null } }],
  ['te', 'నాకు కేవలం 1500 ఇస్తున్నారు', { offered: true, numbers: [1500] }],
  ['hi', 'सिंगापुर चांगी टर्मिनल 3 में कितने एक्सचेंज काउंटर हैं', { airport: 'SIN', terminal: 'T3', topic: 'counters', amountQuery: null }],
  ['hi', 'लंबा गलियारा है, लोग चल रहे हैं', { stage: 'immigration', atPlace: true }],
  ['hi', 'मैंने बैग ले लिया', { progress: true, stage: 'baggage' }],
  ['hi', 'मैं हॉल में हूँ', { stage: 'arrivals', atPlace: true }],
  ['hi', 'मेरे पास 1000 डॉलर हैं, कितने मिलेंगे', { amountQuery: { amount: 1000, from: 'USD', to: null } }],
  ['hi', 'वो सिर्फ़ 1500 दे रहे हैं', { offered: true, numbers: [1500] }],
  ['en', 'how many exchange counters are there at Singapore Changi terminal 3', { airport: 'SIN', terminal: 'T3', topic: 'counters', amountQuery: null }],
  ['en', 'there is a long corridor, people are walking', { stage: 'immigration', atPlace: true }],
  ['en', 'I got my bags', { progress: true, stage: 'baggage' }],
  ['en', "I'm in the hall now", { stage: 'arrivals', atPlace: true }],
  ['en', 'I have 1000 dollars, how much will I get', { amountQuery: { amount: 1000, from: 'USD', to: null } }],
  ['en', "they're giving only 1500", { offered: true, numbers: [1500] }],
  // False matches: describing people is not asking for the staff card; "taken" is not a pickup
  ['te', 'మేనేజ్మెంట్ మెంబర్స్ ఉన్నారు', { command: null, topic: null }],
  ['te', 'ఆఫీసర్స్ కూర్చున్నారు', { command: null, topic: null }],
  ['hi', 'मैनेजमेंट के लोग बैठे हैं', { command: null, topic: null }],
  ['en', 'management members are here', { command: null, topic: null }],
  ['en', 'officers are sitting', { command: null, topic: null }],
  ['en', 'the staff are busy', { command: null }],
  ['te', 'స్టాఫ్‌ని అడగాలి', { command: 'staff' }],
  ['en', 'staff', { command: 'staff' }],
  ['te', 'నేను వేచి ఉన్నాను', { command: null, topic: null, offtopic: null, stage: null }],
  ['en', 'where is the baggage belt', { stage: 'baggage', atPlace: false }],
  ['hi', 'बैगेज बेल्ट कहाँ है', { stage: 'baggage', atPlace: false }],
  ['te', 'బ్యాగేజ్ బెల్ట్ ఎక్కడ ఉంది', { stage: 'baggage', atPlace: false }],
  ['hi', 'मैं इंतज़ार कर रहा हूँ', { command: null, topic: null, offtopic: null, stage: null }],
  ['en', 'dubai terminal 3', { amountQuery: null, numbers: [] }],
  // ---- Round 7 (Dubai T3 test): exact sentences + Hindi / English ----
  ['te', 'హాయ్', { topic: 'greet' }],
  ['hi', 'नमस्ते', { topic: 'greet' }],
  ['hi', 'हाय', { topic: 'greet' }],
  ['hinglish', 'namaste', { topic: 'greet' }],
  ['en', 'hello', { topic: 'greet' }],
  ['en', 'hi dubai terminal 3', { topic: null, airport: 'DXB' }],
  ['te', 'కానీ నాకు ఇక్కడ ఏమీ అర్థం కావట్లేదు రెండు మార్గాలు ఉన్నాయి', { topic: 'confused', progress: false, atPlace: false, stage: null }],
  ['te', 'వెళ్తున్నాను కానీ నాకు ఇక్కడ అర్థం కావట్లేదు ఇక్కడ చాలా మార్గాలు ఉన్నాయి', { topic: 'confused', progress: false, atPlace: false }],
  ['hi', 'रास्ता समझ नहीं आ रहा, दो रास्ते हैं', { topic: 'confused' }],
  ['en', "I don't understand, left or right?", { topic: 'confused' }],
  ['hi', 'मैं कहाँ हूँ', { command: 'lost' }],
  ['hi', 'मैं कहां हूं', { command: 'lost' }],
  ['hinglish', 'main kahan hoon', { command: 'lost' }],
  ['hinglish', 'pata nahi kahan hoon', { command: 'lost' }],
  ['en', "terminal 3 exchange, I'm in the arrival hall", { terminal: 'T3', intent: 'exchange', stage: 'arrivals', atPlace: true }],
  // Traveller questions, short phone-style phrasing too
  ['en', 'wifi?', { topic: 'wifi' }], ['te', 'Wi-Fi పనిచేయట్లేదు', { topic: 'wifi' }], ['hinglish', 'wifi nahi chal raha', { topic: 'wifi' }],
  ['en', 'charger?', { topic: 'battery' }], ['te', 'charging తక్కువ ఉంది', { topic: 'battery' }], ['hinglish', 'battery 5% hai', { topic: 'battery' }],
  ['en', 'no internet', { topic: 'nodata' }], ['te', 'data లేదు', { topic: 'nodata' }], ['te', 'డేటా లేదు', { topic: 'nodata' }], ['en', 'offline', { topic: 'apphelp' }],
  ['en', 'ATM not working', { topic: 'carddecline' }], ['te', 'ATM లో కార్డు పని చేయట్లేదు', { topic: 'carddecline' }], ['hinglish', 'card decline ho gaya', { topic: 'carddecline' }],
  ['en', 'lost passport help', { topic: 'lostitem', command: null }], ['te', 'passport పోయింది', { topic: 'lostitem' }], ['hinglish', 'wallet kho gaya', { topic: 'lostitem', command: null }],
  ['te', 'connecting flight మిస్ అయింది', { topic: 'missedflight' }], ['en', 'my flight is delayed', { topic: 'missedflight' }],
  ['te', 'తక్కువ డబ్బు ఇచ్చారు', { topic: 'shortchanged' }], ['hinglish', 'kam paise diye', { topic: 'shortchanged' }],
  ["en", "they're giving only 1500", { topic: null, offered: true }],
  ['te', 'taxi వాడు ఎక్కువ అడుగుతున్నాడు', { topic: 'taxiissue', intent: null }], ['hinglish', 'driver nahi mil raha', { topic: 'taxiissue', command: null }],
  ['te', 'రాత్రి 2 అయింది, counter open ఉందా?', { topic: 'latenight' }],
  ['te', 'నాకు భయంగా ఉంది', { topic: 'unsafe' }], ['hinglish', 'help chahiye', { topic: 'helpask' }], ['hinglish', 'mujhe dar lag raha hai', { topic: 'unsafe' }],
  ['en', 'help me change money', { topic: null, intent: 'exchange' }],
  ['te', 'wheelchair కావాలి', { topic: 'wheelchair' }],
  ['te', 'trolley ఎక్కడ?', { topic: 'trolley' }], ['en', 'I can see trolleys and belts', { topic: null, stage: 'baggage' }],
  ['te', 'ఈ counter immigration ముందా తర్వాతా?', { topic: 'beforeafter' }],
  ['te', 'visa కావాలా?', { topic: 'visa' }], ['hinglish', 'immigration mein kya puchenge', { topic: 'visa' }],
  // Things that must NOT be understood
  ['en', 'hello there', { airport: null, terminal: null, command: null, intent: null }],
  ['en', 'what do I do now', { numbers: [] }],
  ['en', 'I booked a hotel', { command: null }],
  // Speech cleanup: repeats and fillers dropped, common mishearings fixed; the original words are kept in raw (shown as "You said")
  ['en', 'I I want want umm a tax see', { intent: 'taxi', norm: 'i want a taxi', raw: 'I I want want umm a tax see' }],
  ['en', 'uh where is the cat stand', { intent: 'taxi', norm: 'where is the taxi stand' }],
  ['en', 'I need a sim cart', { intent: 'sim', norm: 'i need a sim card' }],
  ['en', 'like where can I change currensy', { intent: 'exchange', norm: 'where can i change currency' }],
  ['en', 'how do I pasta immigration', { topic: 'immigration', norm: 'how do i pass immigration' }],
  ['en', 'can I bring gold through custard', { topic: 'customs' }],
  ['hinglish', 'matlab mujhe mujhe taxi chahiye', { intent: 'taxi', norm: 'mujhe taxi chahiye', raw: 'matlab mujhe mujhe taxi chahiye' }],
  ['hi', 'मतलब मुझे मुझे सिम चाहिए', { intent: 'sim', norm: 'मुझे सिम चाहिए' }],
  ['tenglish', 'ante naaku naaku taxi kavali', { intent: 'taxi', norm: 'naaku taxi kavali' }],
  ['te', 'అంటే నాకు నాకు సిమ్ కావాలి', { intent: 'sim', norm: 'నాకు సిమ్ కావాలి' }],
  // …but never merged or changed where it matters
  ['en', 'help help', { topic: 'unsafe' }], ['hinglish', 'madad madad', { topic: 'unsafe' }],
  ['en', 'I want pasta', { norm: 'i want pasta' }], ['en', '100 100 dollars', { norm: '100 100 dollars' }],
];

// ---------- 2. Numbers ----------
export const NUMBER_CASES = [
  ['satrah sau', 1700], ['पाँच सौ', 500], ['पांच सौ', 500], ['सत्रह सौ', 1700],
  ['do hazaar paanch sau', 2500], ['five hundred', 500], ['seventeen hundred', 1700],
  ['one thousand seven hundred', 1700], ['twenty five', 25], ['1,700', 1700], ['१७००', 1700],
  ['ఐదు వందలు', 500], ['ఐదువందలు', 500], ['పదిహేడు వందల', 1700], ['5k', 5000], ['3.6725', 3.6725],
  ['ek lakh', 100000], ['1,00,000', 100000],
];

// ---------- 3. Price check (rates from the bundled sample file) ----------
export const PRICE_CASES = [
  // [lang, sentence, given, received, expected diff % (rounded to 1 dp), verdict, local currency]
  ['en', 'They give 1700 dirhams for 500 dollars', ['USD', 500], ['AED', 1700], -7.4, 'high', 'AED'],
  ['en', 'for 500 dollars they are giving 1800 AED', ['USD', 500], ['AED', 1800], -2.0, 'ok', 'AED'],
  ['en', 'They give 1830 dirhams for $500', ['USD', 500], ['AED', 1830], -0.3, 'fair', 'AED'],
  ['en', 'for 10000 rupees they give 380 dirhams', ['INR', 10000], ['AED', 380], -4.4, 'high', 'AED'],
  ['hinglish', '500 dollar ke satrah sau dirham de rahe hain', ['USD', 500], ['AED', 1700], -7.4, 'high', 'AED'],
  ['hi', 'पाँच सौ डॉलर के सत्रह सौ दिरहम दे रहे हैं', ['USD', 500], ['AED', 1700], -7.4, 'high', 'AED'],
  ['te', '500 డాలర్లకు 1700 దిర్హామ్‌లు ఇస్తున్నారు', ['USD', 500], ['AED', 1700], -7.4, 'high', 'AED'],
  ['te', 'ఐదువందల డాలర్లకు పదిహేడు వందల దిర్హామ్‌లు ఇస్తున్నారు', ['USD', 500], ['AED', 1700], -7.4, 'high', 'AED'],
  ['en', 'they give 15000 baht for 500 dollars', ['USD', 500], ['THB', 15000], -12.0, 'bad', 'THB'],
];

// ---------- 4. Full conversations ----------
export const FLOW_CASES = [
  // ---- Finale: Accepts INR? ----
  {
    name: 'Accepts INR? with no airport: ask the airport, then answer the rupees question for Bangkok',
    lang: 'en-IN',
    turns: [
      ['Can I change rupees here?', { kind: 'ask', expecting: 'airport', topic: 'inrask' }],
      ['Bangkok', { airport: 'BKK', topic: 'inrask', has: 'SuperRich' }],
    ],
  },
  {
    name: 'Accepts INR? mid-route (Dubai T3, exchange): answered from the file, the route stays, "next" carries on',
    lang: 'en-IN',
    turns: [
      ['Dubai terminal 3 change money', {}],
      ['yes', { mode: 'route', step: 0 }],
      ['Can I change rupees here?', { topic: 'inrask', mode: 'route', step: 0, has: 'Al Rostamani' }],
      ['next', { kind: 'step', step: 1 }],
    ],
  },
  {
    name: 'Accepts INR? in Telugu at Bangkok, then the staff card and emergency still work',
    lang: 'te-IN',
    turns: [
      ['బ్యాంకాక్', { airport: 'BKK' }],
      ['ఇక్కడ రూపాయలు మార్చవచ్చా?', { topic: 'inrask', lang: 'te-IN', has: 'సూపర్‌రిచ్' }],
      ['ask staff', { kind: 'staff' }],
      ['నా పిల్లవాడు తప్పిపోయాడు', { topic: 'emergency' }],
    ],
  },
  {
    name: 'Accepts INR? in Hindi at Delhi: rupees are local money',
    lang: 'hi-IN',
    turns: [
      ['दिल्ली', { airport: 'DEL' }],
      ['क्या यहाँ रुपये बदल सकते हैं?', { topic: 'inrask', lang: 'hi-IN', has: 'लोकल करेंसी' }],
    ],
  },
  // ---- Phone test of 06a0c0b: sound-alike words ----
  {
    name: 'Sound-alike (Telugu chosen, Dubai T3): "ఐ యామ్ నాట్ షో విచ్ టర్నల్" → English terminal doubt, no airport question',
    lang: 'te-IN',
    turns: [
      ['దుబాయ్ టెర్మినల్ 3', { airport: 'DXB', terminal: 'T3', lang: 'te-IN' }],
      ['ఐ యామ్ నాట్ షో విచ్ టర్నల్', { topic: 'termunsure', lang: 'en-IN', airport: 'DXB', expecting: 'terminal', hasNot: 'Which airport' }],
      ['టెర్మినల్ 3', { airport: 'DXB', terminal: 'T3' }],
      ['ఐ యామ్ నాట్ షోర్ విచ్ టర్న్', { topic: 'termunsure', lang: 'en-IN', airport: 'DXB', hasNot: 'Which airport' }],
      ['టెర్మినల్ 3', { airport: 'DXB', terminal: 'T3' }],
      ['నాట్ సోర్ విచ్ టర్మినల్', { topic: 'termunsure', lang: 'en-IN', airport: 'DXB', hasNot: 'Which airport' }],
    ],
  },
  {
    name: 'Sound-alike (English chosen): "narku taxi qawwali" → Telugu reply, taxi',
    lang: 'en-IN',
    turns: [
      ['narku taxi qawwali', { lang: 'te-IN', expecting: 'airport' }],
      ['dubai terminal 3', { airport: 'DXB', terminal: 'T3', mode: 'confirm', lang: 'te-IN' }],
    ],
  },
  {
    name: 'Sound-alike (English chosen): "naku sim kawali" / "naaku taxi kaavali" → Telugu reply',
    lang: 'en-IN',
    turns: [
      ['dubai terminal 3', { airport: 'DXB', terminal: 'T3' }],
      ['naku sim kawali', { lang: 'te-IN', mode: 'route' }],
      ['restart', {}],
      ['naaku taxi kaavali', { lang: 'te-IN', expecting: 'airport' }],
    ],
  },
  // ---- Phone test of 6d6011a: English (or Hindi) heard in Telugu / Devanagari letters; "I need help" ----
  {
    name: 'Phone test (Telugu chosen, Dubai T3): English in Telugu letters → understood and answered in English',
    lang: 'te-IN',
    turns: [
      ['దుబాయ్ టెర్మినల్ 3', { airport: 'DXB', terminal: 'T3', lang: 'te-IN' }],
      ['నాట్ ష్యూర్ విచ్ టెర్మినల్', { topic: 'termunsure', lang: 'en-IN', airport: 'DXB', terminal: null, expecting: 'terminal', hasNot: 'Which airport' }],
      ['టెర్మినల్ 3', { airport: 'DXB', terminal: 'T3' }],
      ['నాట్ సోర్ విచ్ టర్న్', { topic: 'termunsure', lang: 'en-IN', airport: 'DXB', hasNot: 'Which airport' }],
      ['కస్టమ్స్ రూల్స్ ఫర్ మ్యాంగోస్', { topic: 'customs', lang: 'en-IN', has: 'customs officers' }],
      ['నాకు టెర్మినల్ తెలియదు', { topic: 'termunsure', lang: 'te-IN', airport: 'DXB' }],
      ['నాకు టాక్సీ కావాలి', { lang: 'te-IN' }],
    ],
  },
  {
    name: 'Phone test (Telugu chosen): "I want to pass" in Telugu letters during the taxi route → the arrival order, route kept',
    lang: 'te-IN',
    turns: [
      ['దుబాయ్ టెర్మినల్ 3 టాక్సీ', {}], ['అవును', { mode: 'route' }],
      ['అలాగే ఐ వాంట్ టు పాస్', { topic: 'immigration', lang: 'en-IN', mode: 'route', has: 'immigration first' }],
    ],
  },
  {
    name: 'Phone test (Telugu chosen): Hindi heard in Telugu letters → Hindi, never "I can\'t help"',
    lang: 'te-IN',
    turns: [
      ['దుబాయ్ టెర్మినల్ 3', {}],
      ['పెహలేమే క్యా చాహియే', { lang: 'hi-IN', hasNot: 'मदद नहीं कर सकती' }],
    ],
  },
  {
    name: 'Phone test (Hindi chosen, Dubai T3): English in Devanagari letters → English',
    lang: 'hi-IN',
    turns: [
      ['दुबई टर्मिनल 3', { airport: 'DXB', terminal: 'T3' }],
      ['नॉट श्योर विच टर्मिनल', { topic: 'termunsure', lang: 'en-IN', airport: 'DXB', hasNot: 'Which airport' }],
      ['कस्टम्स रूल्स फॉर मैंगोज़', { topic: 'customs', lang: 'en-IN' }],
      ['मुझे टैक्सी चाहिए', { lang: 'hi-IN' }],
    ],
  },
  {
    name: 'Phone test (English chosen, Dubai T3): the same sentences in English',
    lang: 'en-IN',
    turns: [
      ['Dubai terminal 3', {}],
      ['not sure which terminal', { topic: 'termunsure', airport: 'DXB', hasNot: 'Which airport' }],
      ['customs rules for mangoes', { topic: 'customs' }],
    ],
  },
  ...[['en-IN', 'I need help', 'Is it an emergency'], ['en-IN', 'help me', 'Is it an emergency'], ['hi-IN', 'मदद चाहिए', 'क्या यह इमरजेंसी'], ['te-IN', 'సహాయం కావాలి', 'ఇది ఎమర్జెన్సీనా']].map(([lang, q, has]) => ({
    name: `Phone test: "${q}" said once → emergency or exchange/SIM/taxi, with buttons; the Emergency button → the emergency reply`,
    lang,
    turns: [
      [q, { kind: 'ask', topic: 'helpask', expecting: 'helpchoice', has }],
      ['emergency', { topic: 'emergency', lang }],
    ],
  })),
  ...[['en-IN', 'help help'], ['hi-IN', 'madad madad'], ['te-IN', 'సహాయం సహాయం']].map(([lang, q]) => ({
    name: `Phone test: "${q}" stays the emergency (unsafe) reply`, lang, turns: [[q, { topic: 'unsafe' }]],
  })),
  // ---- Phone test fixes 5 and 6 ----
  ...[['en-IN', "I don't know which airport", 'boarding pass'], ['hi-IN', 'मुझे एयरपोर्ट नहीं पता', 'बोर्डिंग पास'], ['te-IN', 'నాకు ఏ ఎయిర్‌పోర్ట్ తెలియదు', 'బోర్డింగ్ పాస్'],
    ['hi-IN', 'mujhe airport nahi pata', 'बोर्डिंग पास'], ['te-IN', 'airport teliyadu', 'బోర్డింగ్ పాస్']].map(([lang, q, has]) => ({
    name: `Phone test: "${q}" → boarding pass, signs or staff, then the 5 airport buttons (the question is not repeated)`,
    lang,
    turns: [[q, { kind: 'ask', topic: 'airportunsure', expecting: 'airport', has }], ['Dubai terminal 3', { airport: 'DXB', terminal: 'T3' }]],
  })),
  {
    name: 'Phone test: a route step that would be read twice keeps the step and adds "ask staff"; "repeat" still repeats word for word',
    lang: 'en-IN',
    turns: [['Dubai terminal 3 change money', {}], ['yes', { mode: 'route', step: 0 }], ['repeat', { kind: 'step', hasNot: 'Still not sure' }],
      ['repeat', { kind: 'step', hasNot: 'Still not sure' }]],
  },
  {
    name: 'Phone test: "help help" twice stays the emergency reply word for word',
    lang: 'en-IN',
    turns: [['help help', { topic: 'unsafe' }], ['help help', { topic: 'unsafe', hasNot: 'tap one of the buttons' }]],
  },
  {
    name: 'Phone test: after the help question, "taxi" goes on normally',
    lang: 'en-IN',
    turns: [['Dubai terminal 3', {}], ['I need help', { expecting: 'helpchoice' }], ['taxi', { kind: 'step', mode: 'route' }]],
  },
  {
    name: 'English: Dubai T3 → confirm → next / can\'t find / repeat / back / finish → money tips once',
    lang: 'en-IN',
    turns: [
      ['Dubai terminal 3, I need currency', { kind: 'confirm', expecting: 'confirm', has: 'Dubai, Terminal 3. Is that right?' }],
      ['yes', { kind: 'step', mode: 'route', step: 0, has: 'Step 1 of 5' }],
      ['next', { kind: 'step', step: 1, has: 'Travelex' }],
      ["can't find", { kind: 'fallback', step: 1, has: 'information desk' }],
      ['repeat', { kind: 'step', step: 1, has: 'Step 2 of 5' }],
      ['back', { kind: 'step', step: 0 }],
      ['next', { step: 1 }], ['next', { step: 2 }], ['next', { step: 3, has: 'Customs Hall exit' }],
      ['next', { step: 4, has: 'ask for a receipt' }],
      ['next', { kind: 'tips', mode: 'tips', has: 'Tip 1 of 3' }],
      ['next', { kind: 'tips', has: 'Tip 2 of 3' }],
      ['repeat', { kind: 'tips', has: 'Tip 2 of 3' }],
      ['next', { kind: 'tips', has: 'Tip 3 of 3' }],
      ['next', { kind: 'tips', mode: 'done', has: "That's all the tips" }],
      ['repeat', { kind: 'step', mode: 'route', step: 4 }],
      ['next', { kind: 'done', mode: 'done' }],      // tips are offered only once
    ],
  },
  {
    name: 'Hindi: missing terminal → "teen" → confirm "हाँ"',
    lang: 'hi-IN',
    turns: [
      ['दुबई में पैसे बदलने हैं', { kind: 'ask', expecting: 'terminal', has: 'कौन सा टर्मिनल' }],
      ['teen', { kind: 'confirm', has: 'क्या यह सही है' }],
      ['हाँ', { kind: 'step', mode: 'route', step: 0, has: 'कदम 1' }],
      ['आगे', { step: 1, has: 'ट्रैवलेक्स' }],
      ['नहीं मिल रहा', { kind: 'fallback', has: 'इन्फ़ॉर्मेशन डेस्क' }],
      ['500 dollar ke satrah sau dirham de rahe hain', { kind: 'price', has: '7.4 प्रतिशत कम', step: 1 }],
      ['agla', { step: 2 }],
    ],
  },
  {
    name: 'Hinglish: missing airport → asks → "दुबई" → confirm',
    lang: 'hi-IN',
    turns: [
      ['terminal 1 paise exchange', { kind: 'ask', expecting: 'airport' }],
      ['दुबई', { kind: 'confirm', expecting: 'confirm' }],
      ['haan sahi hai', { kind: 'step', mode: 'route', has: 'अल अंसारी' }],
    ],
  },
  {
    name: 'Telugu: Dubai T1 → అవును → route and can\'t find',
    lang: 'te-IN',
    turns: [
      ['దుబాయ్ టెర్మినల్ 1 డబ్బు మార్చాలి', { kind: 'confirm' }],
      ['అవును', { kind: 'step', mode: 'route', has: 'అల్ అన్సారీ' }],
      ['దొరకలేదు', { kind: 'fallback' }],
    ],
  },
  {
    name: 'Confirm: "no" asks for the airport again; "no, terminal 1" corrects the terminal',
    lang: 'en-IN',
    turns: [
      ['Dubai terminal 3 change money', { kind: 'confirm' }],
      ['no, terminal 1', { kind: 'confirm', terminal: 'T1', has: 'Terminal 1' }],
      ['no', { kind: 'ask', expecting: 'airport', airport: null }],
      ['Delhi', { kind: 'ask', expecting: 'terminal' }],
      ['3', { kind: 'confirm', has: 'Delhi, Terminal 3' }],
      ['yes', { kind: 'step', mode: 'route' }],
    ],
  },
  {
    name: 'Wrong terminal number gets one clear question',
    lang: 'en-IN',
    turns: [
      ['Dubai terminal 4 change money', { kind: 'ask', expecting: 'terminal', has: 'terminals 1, 2 or 3' }],
      ['2', { kind: 'confirm' }],
      ['yes', { kind: 'step', mode: 'route', has: 'Central corridor' }],
    ],
  },
  {
    name: 'Bangkok has one terminal, so no terminal question',
    lang: 'en-IN',
    turns: [['Bangkok, need to change money', { kind: 'confirm', has: 'Bangkok Suvarnabhumi. Is that right?' }], ['yes', { kind: 'step', mode: 'route', has: 'Basement' }]],
  },
  {
    name: 'Lost after a Bangkok train answer (no route), then corrects the airport to Dubai',
    lang: 'en-IN',
    turns: [
      ['Bangkok, train to my hotel', { kind: 'info', mode: 'info' }],
      ["I'm lost", { kind: 'confirm' }],
      ['Dubai', { kind: 'ask', expecting: 'terminal' }],
      ['1', { kind: 'confirm' }],
      ['yes', { kind: 'ask', expecting: 'stage', mode: 'lost' }],
      ['arrivals hall', { kind: 'step', mode: 'route', step: 3, has: 'arrivals hall' }],
    ],
  },
  {
    name: 'Tips and traps mid-route, then back to the route',
    lang: 'en-IN',
    turns: [
      ['Dubai T2 exchange', { kind: 'confirm' }], ['yes', { mode: 'route', step: 0 }], ['next', { step: 1 }],
      ['traps to avoid', { kind: 'tips', mode: 'tips', has: '5 traps to avoid. Tip 1 of 5' }],
      ['back', { has: 'Tip 1 of 5' }],
      ['next', { has: 'Tip 2 of 5' }], ['next', {}], ['next', {}], ['next', { has: 'Tip 5 of 5' }],
      ['next', { mode: 'route', has: 'Say repeat' }],
      ['repeat', { kind: 'step', step: 1 }],
      ['tips', { kind: 'tips', has: 'Tip 1 of 3' }],
      ['next', { has: 'Tip 2 of 3' }],
      ["can't find", { kind: 'fallback', mode: 'route' }],   // leaving the list mid-way works too
    ],
  },
  {
    name: 'Advice during the confirm question keeps the question open',
    lang: 'en-IN',
    turns: [
      ['Dubai terminal 3 change money', { kind: 'confirm' }],
      ['I have a connecting flight', { kind: 'info', expecting: 'confirm', has: 'Transfer' }],
      ['where is the toilet', { kind: 'offtopic', expecting: 'confirm' }],
      ['yes', { kind: 'step', mode: 'route' }],
    ],
  },
  {
    name: 'Start over',
    lang: 'en-IN',
    turns: [['Dubai T2 change money', { kind: 'confirm' }], ['yes', { mode: 'route' }], ['start over', { kind: 'ask', expecting: 'airport' }]],
  },
  // Website data (hackathon export, last verified October 2026)
  {
    name: 'Dubai, no terminal: the question says which airline uses which terminal',
    lang: 'en-IN',
    turns: [['Dubai change money', { kind: 'ask', expecting: 'terminal', has: 'Emirates uses Terminal 3' }]],
  },
  {
    name: 'Delhi T2 is not listed: asks again, international is T3',
    lang: 'en-IN',
    turns: [
      ['Delhi terminal 2 change money', { kind: 'ask', expecting: 'terminal', has: 'International flights arrive at Terminal 3' }],
      ['3', { kind: 'confirm', terminal: 'T3' }],
      ['yes', { kind: 'step', mode: 'route', has: 'Exchange counter: EbixCash' }],
    ],
  },
  {
    name: 'Bangkok (Telugu): best counters are in Basement B',
    lang: 'te-IN',
    turns: [['బ్యాంకాక్ డబ్బు మార్చాలి', { kind: 'confirm' }], ['అవును', { kind: 'step', mode: 'route', has: 'సూపర్‌రిచ్' }]],
  },
  // Leftover currency and excess baggage: exact wording, spoken and shown, in each language
  { name: 'Leftover currency (English, exact wording)', lang: 'en-IN',
    turns: [['what do I do with leftover currency', { kind: 'info', has: 'Change leftover cash before you leave the city; airport counters may ask for a minimum amount. Indian residents can keep some foreign currency for the next trip.' }]] },
  { name: 'Leftover currency (Hindi)', lang: 'hi-IN',
    turns: [['बचे हुए पैसे का क्या करूँ', { kind: 'info', has: 'शहर छोड़ने से पहले बचे हुए नकद पैसे बदल लीजिए' }]] },
  { name: 'Leftover currency (Telugu)', lang: 'te-IN',
    turns: [['మిగిలిన డబ్బు ఏం చేయాలి', { kind: 'info', has: 'నగరం విడిచి వెళ్ళే ముందే మిగిలిన నగదు మార్చుకోండి' }]] },
  { name: 'Excess baggage (English, exact wording)', lang: 'en-IN',
    turns: [['I have excess baggage', { kind: 'info', has: 'Airline counters usually accept cards; keep your card handy instead of cash.' }]] },
  { name: 'Excess baggage (Hindi)', lang: 'hi-IN',
    turns: [['अतिरिक्त सामान का पैसा देना है', { kind: 'info', has: 'एयरलाइन काउंटर आमतौर पर कार्ड लेते हैं' }]] },
  { name: 'Excess baggage (Telugu)', lang: 'te-IN',
    turns: [['అదనపు లగేజీ ఉంది', { kind: 'info', has: 'ఎయిర్‌లైన్ కౌంటర్లు సాధారణంగా కార్డులు తీసుకుంటాయి' }]] },
  // ---- Round 5: Syam's Telugu phone test (and Hindi / English versions) ----
  { name: 'Context switch (Telugu): Dubai tips → "Delhi T3 ATM ఎక్కడ" → Delhi T3 ATM answer', lang: 'te-IN',
    turns: [['దుబాయ్ టెర్మినల్ మూడ్ డబ్బు మార్చాలి', { kind: 'confirm', airport: 'DXB', terminal: 'T3' }], ['అవును', { mode: 'route' }],
      ['చిట్కాలు చెప్పండి', { kind: 'tips', mode: 'tips' }],
      ['ఢిల్లీ టెర్మినల్ 3 ఏటీఎం ఎక్కడ', { kind: 'info', airport: 'DEL', terminal: 'T3', mode: 'info', has: 'కోకా-కోలా' }]] },
  { name: 'Context switch (Hindi): Dubai traps → "Delhi T3 ATM kahan hai"', lang: 'hi-IN',
    turns: [['दुबई टर्मिनल ३ पैसे बदलने हैं', { kind: 'confirm' }], ['हाँ', { mode: 'route' }], ['धोखे बताइए', { kind: 'tips' }],
      ['दिल्ली टर्मिनल 3 एटीएम कहाँ है', { kind: 'info', airport: 'DEL', terminal: 'T3', has: 'कोका-कोला' }]] },
  { name: 'Context switch (English): Dubai tips → "Delhi T3 where is the ATM"', lang: 'en-IN',
    turns: [['Dubai terminal 3 change money', { kind: 'confirm' }], ['yes', { mode: 'route' }], ['tips', { kind: 'tips' }],
      ['Delhi T3 where is the ATM', { kind: 'info', airport: 'DEL', terminal: 'T3', has: 'Coca-Cola' }],
      ['change money', { kind: 'confirm', airport: 'DEL', terminal: 'T3' }]] },
  { name: 'Main intent leaves tips (Telugu): tips → "సిమ్ కావాలి" → SIM route', lang: 'te-IN',
    turns: [['దుబాయ్ టెర్మినల్ 1 డబ్బు మార్చాలి', { kind: 'confirm' }], ['అవును', { mode: 'route' }], ['చిట్కాలు', { kind: 'tips' }],
      ['సిమ్ కావాలి', { kind: 'step', mode: 'route', step: 0, has: 'సిమ్' }]] },
  { name: 'How many (Telugu): fair amount + "counters give a bit less"', lang: 'te-IN',
    turns: [['500 డాలర్లకు ఎన్ని దిర్హామ్‌లు వస్తాయి', { kind: 'amount', has: '1,836' }]] },
  { name: 'How many (Hindi)', lang: 'hi-IN',
    turns: [['500 डॉलर के कितने दिरहम मिलेंगे', { kind: 'amount', has: 'काउंटर थोड़ा कम देते हैं' }]] },
  { name: 'How many (English): fair amount', lang: 'en-IN',
    turns: [['how many dirhams for 500 dollars', { kind: 'amount', has: 'about 1,836 dirhams. Counters give a bit less; ask for the final amount.' }]] },
  { name: 'How many with only the target currency: uses rupees as the amount', lang: 'en-IN',
    turns: [['how many dirhams for 1000', { kind: 'amount', has: 'rupees' }]] },
  { name: 'How many at Bangkok without a currency: uses baht', lang: 'en-IN',
    turns: [['Bangkok change money', { kind: 'confirm' }], ['how much will I get for 100 dollars', { kind: 'amount', has: 'baht' }]] },
  { name: 'Price check, no numbers (Telugu / Hindi / English): asks for both amounts with an example', lang: 'te-IN',
    turns: [['రేటు చెక్', { kind: 'ask', has: '500 డాలర్లకు 1700' }]] },
  { name: 'Price check, no numbers (Hindi)', lang: 'hi-IN', turns: [['रेट चेक करना है', { kind: 'ask', has: 'दोनों रकम बताइए' }]] },
  { name: 'Price check, no numbers (English)', lang: 'en-IN', turns: [['price check', { kind: 'ask', has: 'for example' }]] },
  { name: 'Nobody here (Telugu): info desk signs + card', lang: 'te-IN', turns: [['ఇక్కడ ఎవరూ లేరు', { kind: 'info', has: 'ఇన్ఫర్మేషన్ డెస్క్' }]] },
  { name: 'Nobody here (Hindi)', lang: 'hi-IN', turns: [['यहाँ कोई नहीं है', { kind: 'info', has: 'इन्फ़ॉर्मेशन डेस्क' }]] },
  { name: 'Nobody here (English)', lang: 'en-IN', turns: [['nobody is here', { kind: 'info', has: "'i' signs" }]] },
  { name: 'App help (Telugu): Save for my trip + home screen', lang: 'te-IN', turns: [['ఆఫ్‌లైన్‌లో ఎలా వాడాలి', { kind: 'info', has: 'Add to home screen' }]] },
  { name: 'App help (Hindi)', lang: 'hi-IN', turns: [['फ़्लाइट मोड में चलेगा क्या', { kind: 'info', has: 'सेव करें' }]] },
  { name: 'App help (English)', lang: 'en-IN', turns: [['does it work in flight mode', { kind: 'info', has: "Save for my trip" }]] },
  { name: 'ATM where, no data (Singapore): safe answer, not tips', lang: 'en-IN',
    turns: [['Singapore terminal 1 change money', { kind: 'confirm' }], ['where is the ATM', { kind: 'info', mode: 'confirm', has: 'follow the ATM signs' }]] },
  { name: 'ATM where, with data (Delhi T3, Telugu)', lang: 'te-IN',
    turns: [['ఢిల్లీ టెర్మినల్ 3 ఏటీఎం ఎక్కడ', { kind: 'info', has: 'ఎబిక్స్‌క్యాష్' }]] },
  { name: 'ATM tips are still a list', lang: 'en-IN', turns: [['ATM tips', { kind: 'tips', mode: 'tips', has: '1 of 4' }]] },
  { name: 'Traps in Telugu while reading money tips: switches to traps', lang: 'te-IN',
    turns: [['చిట్కాలు', { kind: 'tips', has: '3లో 1' }], ['ట్రాప్స్ చెప్పండి', { kind: 'tips', has: '5లో 1' }]] },
  { name: 'Traps (Hindi "जाल") never gives tips', lang: 'hi-IN', turns: [['जाल बताइए', { kind: 'tips', has: '5 में से' }]] },
  { name: 'Chai while reading traps (Hindi): staff card, not "next"', lang: 'hi-IN',
    turns: [['धोखे बताइए', { kind: 'tips' }], ['चाय कहाँ मिलेगी', { kind: 'offtopic' }]] },
  { name: 'Tea (Telugu): staff card', lang: 'te-IN', turns: [['టీ ఎక్కడ దొరుకుతుంది', { kind: 'offtopic' }]] },
  // ---- Syam's exact Telugu phone-test sentences, as one conversation and one by one ----
  { name: 'Syam phone test 1: "నేను టెర్మినల్ మూడ్ లో ఉన్నాను" answers the terminal question', lang: 'te-IN',
    turns: [['దుబాయ్ డబ్బు మార్చాలి', { kind: 'ask', expecting: 'terminal' }],
      ['నేను టెర్మినల్ మూడ్ లో ఉన్నాను', { kind: 'confirm', airport: 'DXB', terminal: 'T3' }]] },
  { name: 'Syam phone test 2: "కానీ ఇక్కడ ఎవరూ లేరు" → info desk + card', lang: 'te-IN',
    turns: [['కానీ ఇక్కడ ఎవరూ లేరు', { kind: 'info', has: 'ఇన్ఫర్మేషన్ డెస్క్' }]] },
  { name: 'Syam phone test 3: "ఇక్కడ ఎవరూ లేరు నేను మాట్లాడతాను" → info desk + card', lang: 'te-IN',
    turns: [['ఇక్కడ ఎవరూ లేరు నేను మాట్లాడతాను', { kind: 'info', has: 'ఇన్ఫర్మేషన్ డెస్క్' }]] },
  { name: 'Syam phone test 4: "ప్రైస్ చెక్ చేయాలనుకుంటున్నాను" → asks for both amounts', lang: 'te-IN',
    turns: [['ప్రైస్ చెక్ చేయాలనుకుంటున్నాను', { kind: 'ask', has: 'రెండు మొత్తాలూ చెప్పండి' }]] },
  { name: 'Syam phone test 5: "…ఎన్ని ది రాములు వస్తాయి" → about 1,836 dirhams', lang: 'te-IN',
    turns: [['నాకు 500 డాలర్లకి ఎన్ని ది రాములు వస్తాయి', { kind: 'amount', has: '1,836' }]] },
  { name: 'Syam phone test 6 (now Delhi): "ఢిల్లీ టర్నల్ త్రీ లో ఏటీఎం ఎక్కడ ఉంది" → Delhi T3 ATM', lang: 'te-IN',
    turns: [['ఢిల్లీ టర్నల్ త్రీ లో ఏటీఎం ఎక్కడ ఉంది', { kind: 'info', airport: 'DEL', terminal: 'T3', has: 'కోకా-కోలా' }]] },
  { name: 'Syam phone test 7: "…ఫ్లైట్ మోడ్ లో వెళ్తున్న…" → Save for my trip + home screen', lang: 'te-IN',
    turns: [['నాకు ఇవన్నీ కావాలి నేను ఫ్లైట్ మోడ్ లో వెళ్తున్న ఇవన్నీ నాకు చూపించాలి', { kind: 'info', has: 'Add to home screen' }]] },
  { name: 'Syam phone test, whole session in order (Dubai T3 → tips → each sentence)', lang: 'te-IN',
    turns: [
      ['దుబాయ్ డబ్బు మార్చాలి', { kind: 'ask', expecting: 'terminal' }],
      ['నేను టెర్మినల్ మూడ్ లో ఉన్నాను', { kind: 'confirm', terminal: 'T3' }],
      ['అవును', { kind: 'step', mode: 'route' }],
      ['కానీ ఇక్కడ ఎవరూ లేరు', { kind: 'info', mode: 'route' }],
      ['ఇక్కడ ఎవరూ లేరు నేను మాట్లాడతాను', { kind: 'info', mode: 'route' }],
      ['ప్రైస్ చెక్ చేయాలనుకుంటున్నాను', { kind: 'ask', mode: 'route' }],
      ['నాకు 500 డాలర్లకి ఎన్ని ది రాములు వస్తాయి', { kind: 'amount', has: '1,836' }],
      ['చిట్కాలు చెప్పండి', { kind: 'tips', mode: 'tips' }],
      ['ఢిల్లీ టర్నల్ త్రీ లో ఏటీఎం ఎక్కడ ఉంది', { kind: 'info', airport: 'DEL', terminal: 'T3', mode: 'info', has: 'కోకా-కోలా' }],
      ['నాకు ఇవన్నీ కావాలి నేను ఫ్లైట్ మోడ్ లో వెళ్తున్న ఇవన్నీ నాకు చూపించాలి', { kind: 'info', has: 'Add to home screen' }],
    ] },
  // ---- Changi T3: full conversations from landing to the counter (Telugu exact, Hindi, English) ----
  { name: 'Changi T3 (Telugu, exact sentences): counters → guide → corridor → officers → taken → bags → hall → 1000 → 1500', lang: 'te-IN',
    turns: [
      ['సింగపూర్ చాంగి టెర్మినల్ 3 లో ఎన్ని ఎక్స్చేంజ్ కౌంటర్లు ఉన్నాయి', { kind: 'info', airport: 'SIN', terminal: 'T3', expecting: 'confirm', has: 'ట్రావెలెక్స్' }],
      ['అవును', { kind: 'step', mode: 'route', step: 0 }],
      ['పొడవైన కారిడార్ ఉంది, జనం నడుస్తున్నారు', { kind: 'step', mode: 'route', step: 0 }],
      ['నాకు ఇప్పుడు ఒక కౌంటర్ కనిపిస్తుంది అక్కడ ఆఫీసర్స్ కూర్చునే ఉన్నారు', { kind: 'step', step: 0 }],
      ['తీసుకున్నాను', { kind: 'step', step: 1 }],
      ['బ్యాగ్ తీసుకున్నాను', { kind: 'step', step: 2 }],
      ['నేనెప్పుడూ హాల్లో ఉన్నాను', { kind: 'step', step: 3, has: 'ట్రావెలెక్స్' }],
      ['నా దగ్గర ఇప్పుడు 1000 డాలర్లు ఉన్నాయి దానికి నాకే అంత వస్తాయి', { kind: 'amount', mode: 'route', step: 3, has: 'సింగపూర్ డాలర్లు' }],
      ['నాకు కేవలం 1500 ఇస్తున్నారు', { kind: 'price', mode: 'route', has: '1,500 సింగపూర్ డాలర్లు' }],
      ['తర్వాత', { kind: 'step', step: 4, has: 'రసీదు' }],
    ] },
  { name: 'Changi T3 (Hindi): landing to the counter', lang: 'hi-IN',
    turns: [
      ['सिंगापुर चांगी टर्मिनल 3 में कितने एक्सचेंज काउंटर हैं', { kind: 'info', airport: 'SIN', terminal: 'T3', expecting: 'confirm', has: 'ट्रैवलेक्स' }],
      ['हाँ', { kind: 'step', mode: 'route', step: 0 }],
      ['लंबा गलियारा है, लोग चल रहे हैं', { kind: 'step', step: 0 }],
      ['हो गया', { kind: 'step', step: 1 }],
      ['मैंने बैग ले लिया', { kind: 'step', step: 2 }],
      ['मैं हॉल में हूँ', { kind: 'step', step: 3 }],
      ['मेरे पास 1000 डॉलर हैं, कितने मिलेंगे', { kind: 'amount', has: 'सिंगापुर डॉलर' }],
      ['वो सिर्फ़ 1500 दे रहे हैं', { kind: 'price', has: '1,500' }],
    ] },
  { name: 'Changi T3 (English): landing to the counter', lang: 'en-IN',
    turns: [
      ['how many exchange counters are there at Singapore Changi terminal 3', { kind: 'info', airport: 'SIN', terminal: 'T3', expecting: 'confirm', has: 'One exchange counter is listed' }],
      ['yes', { kind: 'step', mode: 'route', step: 0 }],
      ['there is a long corridor, people are walking', { kind: 'step', step: 0 }],
      ['done', { kind: 'step', step: 1 }],
      ['I got my bags', { kind: 'step', step: 2 }],
      ["I'm in the hall now", { kind: 'step', step: 3, has: 'Travelex' }],
      ['I have 1000 dollars, how much will I get', { kind: 'amount', has: 'Singapore dollars' }],
      ["they're giving only 1500", { kind: 'price', has: '1,500 Singapore dollars for 1,000' }],
      ['next', { kind: 'step', step: 4, has: 'receipt' }],
      ['next', { kind: 'tips', mode: 'tips' }],
    ] },
  { name: 'Progress never gives tips: tips mid-route, then "తీసుకున్నాను" → next step', lang: 'te-IN',
    turns: [
      ['సింగపూర్ టెర్మినల్ 3 డబ్బు మార్చాలి', { kind: 'confirm' }],
      ['అవును', { kind: 'step', step: 0 }],
      ['చిట్కాలు చెప్పండి', { kind: 'tips', mode: 'tips' }],
      ['తీసుకున్నాను', { kind: 'step', mode: 'route', step: 1 }],
    ] },
  { name: '"I\'m in the hall" before starting: starts the route there', lang: 'en-IN',
    turns: [
      ['Singapore terminal 3 change money', { kind: 'confirm' }],
      ["I'm already in the hall", { kind: 'step', mode: 'route', step: 3 }],
    ] },
  { name: 'Lost, no loop: two unclear answers → signs + staff card (never a third question)', lang: 'te-IN',
    turns: [
      ['నేను ఎక్కడ ఉన్నానో తెలియదు', { kind: 'ask' }],
      ['సింగపూర్ టెర్మినల్ 3', { kind: 'confirm' }],
      ['అవును', { kind: 'ask', expecting: 'stage' }],
      ['ఏమో తెలియదు', { kind: 'ask', expecting: 'stage', has: 'ఉదాహరణకు' }],
      ['అర్థం కావట్లేదు', { kind: 'info', expecting: null, has: 'Arrivals' }],
    ] },
  { name: 'Lost: free description (escalators) is matched', lang: 'en-IN',
    turns: [
      ["I'm lost", { kind: 'ask' }],
      ['Bangkok', { kind: 'confirm' }],
      ['yes', { kind: 'ask', expecting: 'stage' }],
      ['I can see escalators and a corridor', { kind: 'step', mode: 'route', step: 0 }],
    ] },
  { name: 'Lost: "I can see shops" is a place (baggage), not the shops card', lang: 'en-IN',
    turns: [
      ["I'm lost", { kind: 'ask' }],
      ['Bangkok', { kind: 'confirm' }],
      ['yes', { kind: 'ask', expecting: 'stage' }],
      ['I can see some shops and trolleys', { kind: 'step', mode: 'route', step: 1 }],
    ] },
  { name: 'Confirm, no loop: two unclear answers → "tap Yes or No"', lang: 'en-IN',
    turns: [
      ['Dubai terminal 3 change money', { kind: 'confirm' }],
      ['hmm', { kind: 'ask', expecting: 'confirm', has: 'tap one of the buttons' }],   // never the same question twice in a row: the Yes/No buttons and "ask staff"
      ['what', { kind: 'confirm', has: 'tap Yes or No' }],
    ] },
  { name: 'Price check example uses the airport currency (SGD at Singapore)', lang: 'en-IN',
    turns: [
      ['Singapore terminal 1 change money', { kind: 'confirm' }],
      ['price check', { kind: 'ask', has: 'Singapore dollars for 100 US dollars' }],
    ] },
  { name: 'Price check example uses baht at Bangkok (Telugu)', lang: 'te-IN',
    turns: [
      ['బ్యాంకాక్ డబ్బు మార్చాలి', { kind: 'confirm' }],
      ['రేటు చెక్', { kind: 'ask', has: 'బాట్' }],
    ] },
  { name: 'Price check example uses rupees at Delhi (Hindi)', lang: 'hi-IN',
    turns: [
      ['दिल्ली टर्मिनल 3 पैसे बदलने हैं', { kind: 'confirm' }],
      ['रेट चेक', { kind: 'ask', has: 'रुपये' }],
    ] },
  { name: 'Price check after an amount: asks what they are offering for it', lang: 'en-IN',
    turns: [
      ['Dubai terminal 1 change money', { kind: 'confirm' }],
      ['I have 500 dollars, how much will I get', { kind: 'amount', has: 'dirhams' }],
      ['price check', { kind: 'ask', has: 'your 500 US dollars' }],
      ['they are giving 1700', { kind: 'price', has: '1,700 dirhams' }],
    ] },
  { name: 'Counters listed at Delhi T3 (two counters, rates not compared)', lang: 'en-IN',
    turns: [
      ['which exchange counters are at Delhi terminal 3', { kind: 'info', has: 'EbixCash' }],
    ] },
  // ---- Found by the 20 simulated AI conversations ----
  { name: 'Sim: "దుబాయ్ ఎమిరేట్స్ టెర్మినల్" → Dubai T3', lang: 'te-IN',
    turns: [['దుబాయ్ ఎమిరేట్స్ టెర్మినల్ లో ఉన్నా డబ్బు మార్చాలి', { kind: 'confirm', airport: 'DXB', terminal: 'T3' }]] },
  { name: 'Sim: flydubai → Dubai T2', lang: 'en-IN', turns: [['dubai, flydubai flight, change money', { kind: 'confirm', terminal: 'T2' }]] },
  { name: 'Sim: "డ్యూటీ ఫ్రీ దాటాను" mid-route at Delhi T3 → bags step, not the shops card', lang: 'te-IN',
    turns: [['ఢిల్లీ టెర్మినల్ త్రీ కి వచ్చాను డబ్బు మార్చాలి', { kind: 'confirm' }], ['అవును', { step: 0 }], ['డ్యూటీ ఫ్రీ దాటాను', { kind: 'step', step: 2 }]] },
  { name: 'Sim: "no" then "మూడో టెర్మినల్" keeps the airport', lang: 'te-IN',
    turns: [['చాంగి ఎయిర్‌పోర్ట్ రెండో టెర్మినల్ డబ్బు మార్చాలి', { kind: 'confirm', terminal: 'T2' }], ['కాదు', { kind: 'ask' }],
      ['మూడో టెర్మినల్', { kind: 'confirm', airport: 'SIN', terminal: 'T3' }], ['ఔను', { kind: 'step', step: 0 }]] },
  { name: 'Sim: terminal never asked a third time', lang: 'en-IN',
    turns: [['Dubai', { kind: 'ask', expecting: 'terminal' }], ['hmm', { kind: 'ask' }], ['not sure', { kind: 'ask', has: 'tap your terminal' }]] },
  { name: 'Sim: "బ్యాగ్ తీసుకున్నా" while being asked to confirm → straight to the step after bags', lang: 'te-IN',
    turns: [['లండన్ టెర్మినల్ టూ డబ్బు మార్చాలి', { kind: 'confirm' }], ['బ్యాగ్ తీసుకున్నా', { kind: 'step', mode: 'route', step: 2 }]] },
  { name: 'Sim: "समझ नहीं आ रहा कहाँ हूँ" mid-route → what do you see', lang: 'hi-IN',
    turns: [['सिंगापुर टर्मिनल 4 पर हूँ, पैसे बदलवाने हैं', { kind: 'confirm' }], ['जी हाँ', { step: 0 }],
      ['समझ नहीं आ रहा कहाँ हूँ', { kind: 'ask', expecting: 'stage' }], ['एक बड़ा हॉल है लोग नाम के बोर्ड लेकर खड़े हैं', { kind: 'step', step: 3 }]] },
  { name: 'Sim: "काउंटर वाला 340 बोल रहा है" after an amount → price check', lang: 'hi-IN',
    turns: [['दुबई टर्मिनल 1 पर हूँ पैसे बदलने हैं', { kind: 'confirm' }], ['हाँ', { step: 0 }], ['100 डॉलर के कितने दिरहम मिलेंगे', { kind: 'amount' }],
      ['काउंटर वाला 340 बोल रहा है', { kind: 'price', has: '340' }]] },
  { name: 'Sim: "मेरे पास 300 डॉलर हैं" → fair amount in SGD, then "वो 370 दे रहे हैं" → price', lang: 'hi-IN',
    turns: [['सिंगापुर टर्मिनल 4 पैसे बदलने हैं', { kind: 'confirm' }], ['हाँ', { step: 0 }], ['मेरे पास 300 डॉलर हैं', { kind: 'amount', has: 'सिंगापुर डॉलर' }],
      ['वो 370 दे रहे हैं', { kind: 'price', has: '370' }]] },
  { name: 'Sim: "500 డాలర్లకి ఎంత ఇవ్వాలి వాళ్ళు" → fair amount', lang: 'te-IN',
    turns: [['సింగపూర్ టెర్మినల్ 3 డబ్బు మార్చాలి', { kind: 'confirm' }], ['500 డాలర్లకి ఎంత ఇవ్వాలి వాళ్ళు', { kind: 'amount', has: 'సింగపూర్' }]] },
  { name: 'Sim: Bangkok (English, rules only): "Train to City signs" → "escalator to basement" → "reached"', lang: 'en-IN',
    turns: [['bangkok suvarnabhumi, how do i get to superrich change money', { kind: 'confirm' }], ['correct', { kind: 'step', step: 0 }],
      ['im at the train to city signs now', { kind: 'step', step: 3 }], ['going down the escalator to basement', { kind: 'step', step: 4 }],
      ['reached', { kind: 'step', step: 5, has: 'SuperRich' }]] },
  { name: 'Sim: "got both suitcases" → the next step (customs), not a jump to the counter', lang: 'en-IN',
    turns: [['changi T1 change money', { kind: 'confirm' }], ['yep', { step: 0 }], ['ok i passed the automated gates', { kind: 'step', step: 1 }],
      ['got both suitcases', { kind: 'step', step: 2 }]] },
  // ---- Round 7: Dubai T3 test ----
  { name: 'Dubai T3 (Telugu, exact): hi → route → confused twice (never moves) → hi again', lang: 'te-IN',
    turns: [
      ['హాయ్', { kind: 'ask', expecting: 'airport', has: 'అరైవల్ గైడ్' }],
      ['దుబాయ్ టెర్మినల్ 3 డబ్బు మార్చాలి', { kind: 'confirm' }],
      ['అవును', { kind: 'step', step: 0 }],
      ['కానీ నాకు ఇక్కడ ఏమీ అర్థం కావట్లేదు రెండు మార్గాలు ఉన్నాయి', { kind: 'step', step: 0, has: 'Immigration' }],
      ['తర్వాత', { kind: 'step', step: 1 }],
      ['వెళ్తున్నాను కానీ నాకు ఇక్కడ అర్థం కావట్లేదు ఇక్కడ చాలా మార్గాలు ఉన్నాయి', { kind: 'step', step: 1, has: 'Baggage Claim' }],
      ['హాయ్', { kind: 'step', step: 1, has: 'నమస్తే' }],
    ] },
  { name: 'Dubai T3 (Hindi): namaste → route → confused → "मैं कहाँ हूँ" → lost flow', lang: 'hi-IN',
    turns: [
      ['नमस्ते', { kind: 'ask', has: 'अराइवल गाइड' }],
      ['दुबई टर्मिनल 3 पैसे बदलने हैं', { kind: 'confirm' }],
      ['हाँ', { kind: 'step', step: 0 }],
      ['रास्ता समझ नहीं आ रहा, दो रास्ते हैं', { kind: 'step', step: 0, has: 'Immigration' }],
      ['मैं कहाँ हूँ', { kind: 'ask', expecting: 'stage' }],
    ] },
  { name: 'Dubai T3 (English): hello → route → "left or right?" stays → "I\'m in the arrival hall" jumps', lang: 'en-IN',
    turns: [
      ['hello', { kind: 'ask', has: 'Which airport did you land at' }],
      ['Dubai terminal 3 change money', { kind: 'confirm' }],
      ['yes', { kind: 'step', step: 0 }],
      ["I don't understand, left or right?", { kind: 'step', step: 0, has: 'take the one with that sign' }],
      ["terminal 3 exchange, I'm in the arrival hall", { kind: 'step', step: 3 }],
    ] },
  { name: '"Main kahan hoon" (Hinglish) → lost flow', lang: 'hi-IN',
    turns: [
      ['main kahan hoon', { kind: 'ask' }],
      ['dubai terminal 3', { kind: 'confirm' }],
      ['haan', { kind: 'ask', expecting: 'stage' }],
    ] },
  { name: 'Start where they are (exact): "terminal 3 exchange, I\'m in the arrival hall" → Dubai → yes → step 4', lang: 'en-IN',
    turns: [
      ["terminal 3 exchange, I'm in the arrival hall", { kind: 'ask', expecting: 'airport' }],
      ['Dubai', { kind: 'confirm', terminal: 'T3' }],
      ['yes', { kind: 'step', mode: 'route', step: 3 }],
    ] },
  { name: 'Start where they are (Telugu)', lang: 'te-IN',
    turns: [
      ['దుబాయ్', { kind: 'ask' }],
      ['టెర్మినల్ 3 డబ్బు మార్చాలి, నేను అరైవల్ హాల్\u200cలో ఉన్నాను', { kind: 'confirm' }],
      ['అవును', { kind: 'step', step: 3 }],
    ] },
  { name: 'Start where they are (Hindi)', lang: 'hi-IN',
    turns: [
      ['दुबई', { kind: 'ask' }],
      ['टर्मिनल 3 पैसे बदलने हैं, मैं अराइवल हॉल में हूँ', { kind: 'confirm' }],
      ['हाँ', { kind: 'step', step: 3 }],
    ] },
  { name: 'Confused with no route: asks what they need, nothing invented', lang: 'en-IN',
    turns: [
      ["I'm confused", { kind: 'help', has: 'Tell me your airport' }],
    ] },
  { name: 'Late night at Dubai T1 (data: Al Ansari 24 hours)', lang: 'en-IN',
    turns: [
      ['Dubai terminal 1 change money', { kind: 'confirm' }],
      ["it's 2 am, is any counter open", { kind: 'info', has: 'Al Ansari Exchange: listed as open 24 hours' }],
    ] },
  { name: 'Late night at Singapore T2 (Telugu: Prosegur 24 hours)', lang: 'te-IN',
    turns: [
      ['సింగపూర్ టెర్మినల్ 2 డబ్బు మార్చాలి', { kind: 'confirm' }],
      ['రాత్రి 2 అయింది, counter open ఉందా?', { kind: 'info', has: '24 గంటలు' }],
    ] },
  { name: 'Late night at Delhi T3 (Hindi: hours not published → safe answer)', lang: 'hi-IN',
    turns: [
      ['दिल्ली टर्मिनल 3 पैसे बदलने हैं', { kind: 'confirm' }],
      ['रात के 2 बजे हैं, काउंटर खुला है क्या', { kind: 'info', has: 'बैंक का एटीएम' }],
    ] },
  { name: 'Before/after immigration at London T2 (both sides listed)', lang: 'en-IN',
    turns: [
      ['London terminal 2 change money', { kind: 'confirm' }],
      ['is the counter before or after immigration', { kind: 'info', has: 'after customs, in the public area' }],
    ] },
  { name: 'Before/after immigration at Delhi T3 (Telugu: not stated → ask the info desk)', lang: 'te-IN',
    turns: [
      ['ఢిల్లీ టెర్మినల్ 3 డబ్బు మార్చాలి', { kind: 'confirm' }],
      ['ఈ counter immigration ముందా తర్వాతా?', { kind: 'info', has: 'ఖచ్చితంగా తెలియదు' }],
    ] },
  { name: 'Before/after immigration without a terminal: asks for it', lang: 'hi-IN',
    turns: [
      ['काउंटर इमिग्रेशन से पहले है या बाद में', { kind: 'ask', has: 'टर्मिनल' }],
    ] },
  { name: '"Taken" after confusion still works (confusion never stuck the route)', lang: 'te-IN',
    turns: [
      ['దుబాయ్ టెర్మినల్ 1 డబ్బు మార్చాలి', { kind: 'confirm' }],
      ['అవును', { step: 0 }],
      ['అర్థం కావట్లేదు', { step: 0 }],
      ['అయిపోయింది', { kind: 'step', step: 1 }],
    ] },
];

// ---------- Runner ----------
const mainSrc2 = () => readFileSync(new URL('../public/main.js', import.meta.url), 'utf8');
export async function runSuite(data, rates) {
  const results = [];
  const check = (group, name, ok, detail) => results.push({ group, name, ok: !!ok, detail });

  for (const [lang, text, want, ctx] of PARSE_CASES) {
    const got = parse(text, ctx || {});
    const bad = Object.entries(want).filter(([k, v]) => JSON.stringify(got[k] ?? null) !== JSON.stringify(v));
    check('parser', `[${lang}] ${text}`, bad.length === 0,
      bad.map(([k, v]) => `${k}: wanted ${JSON.stringify(v)}, got ${JSON.stringify(got[k])}`).join('; '));
  }

  for (const [text, want] of NUMBER_CASES) {
    const got = num(text);
    check('numbers', `${text} → ${want}`, got === want, `got ${got}`);
  }

  for (const [lang, text, given, received, pct, verdict, local] of PRICE_CASES) {
    const p = parse(text, { localCurrency: local });
    if (!p.price) { check('price', `[${lang}] ${text}`, false, 'no price found'); continue; }
    const c = comparePrice(p.price, rates);
    const okDir = p.price.given.currency === given[0] && p.price.given.amount === given[1] &&
      p.price.received.currency === received[0] && p.price.received.amount === received[1];
    const gotPct = Math.round(c.diffPct * 10) / 10;
    const ok = okDir && gotPct === pct && c.verdict === verdict;
    check('price', `[${lang}] ${text}`, ok,
      `given ${p.price.given.amount} ${p.price.given.currency}, received ${p.price.received.amount} ${p.price.received.currency}, ` +
      `fair ${c.fair.toFixed(2)}, diff ${gotPct}%, verdict ${c.verdict}`);
  }

  for (const flow of FLOW_CASES) {
    let state = initialState(flow.lang);
    const problems = [];
    flow.turns.forEach(([text, want], i) => {
      const out = handle(state, text, data, rates);
      state = out.state;
      const got = { kind: out.reply.kind, mode: state.mode, step: state.step, expecting: state.expecting, airport: state.airport, terminal: state.terminal, lang: state.lang, topic: out.reply.topic };
      for (const [k, v] of Object.entries(want)) {
        if (k === 'has') { if (!out.reply.text.includes(v)) problems.push(`turn ${i + 1} "${text}": reply missing "${v}" → ${out.reply.text}`); }
        else if (k === 'hasNot') { if (out.reply.text.includes(v)) problems.push(`turn ${i + 1} "${text}": reply should not contain "${v}" → ${out.reply.text}`); }
        else if (got[k] !== v) problems.push(`turn ${i + 1} "${text}": ${k} wanted ${v}, got ${got[k]}`);
      }
    });
    check('flow', flow.name, problems.length === 0, problems.join(' | '));
  }

  // Never the same reply twice in a row (phone test fix 6): the same unclear sentence 5 times, in each language and situation
  for (const [lang, setup, q] of [['en-IN', [], 'blah blah'], ['en-IN', ['Dubai terminal 3'], 'blah blah'], ['hi-IN', ['दुबई टर्मिनल 3'], 'कुछ भी'],
    ['te-IN', ['దుబాయ్ టెర్మినల్ 3'], 'ఏదో ఒకటి'], ['te-IN', [], 'ఏదో ఒకటి'], ['en-IN', ['Dubai terminal 3 change money', 'yes'], 'blah blah']]) {
    let st = initialState(lang), last = null;
    const repeats = [];
    for (const t of setup) { const o = handle(st, t, data, rates); st = o.state; last = o.reply.text; }
    for (let i = 0; i < 5; i++) { const o = handle(st, q, data, rates); st = o.state; if (o.reply.text === last) repeats.push(`turn ${i + 1}: ${last}`); last = o.reply.text; }
    check('flow', `Never the same reply twice: [${lang}] ${setup.join(' / ') || 'no airport'} → "${q}" ×5`, repeats.length === 0, repeats.join(' | '));
  }

  // Emergency flow (phone test of 06a0c0b): Emergency button → card → closed → "What's happening?" + 4 buttons;
  // "Ask staff" opens that emergency card again, also after a refresh (saved with the trip) and offline (rules only)
  for (const [lang, start, staffWord] of [['en-IN', 'Dubai terminal 3', 'ask staff'], ['hi-IN', 'दुबई टर्मिनल 3', 'ask staff'], ['te-IN', 'దుబాయ్ టెర్మినల్ 3', 'ask staff']]) {
    const L = ui(lang);
    let st = handle(initialState(lang), start, data, rates).state;
    st = handle(st, 'I need help', data, rates, { keepLang: true }).state;
    const em = handle(st, 'emergency', data, rates, { keepLang: true });          // the red Emergency button
    check('emergency flow', `[${lang}] Emergency button → emergency reply + help card`, em.reply.topic === 'emergency' && em.reply.staff && em.reply.staff.intent === 'help', em.reply.text);
    const back = afterEmergencyCard(em.state);
    check('emergency flow', `[${lang}] card closed → "What's happening?" with the 4 buttons`, back.state.expecting === 'emergchoice' && back.reply.text === say(lang, 'whatHappening') && back.state.lang === lang, back.reply.text);
    const want = { passport: (r) => r.topic === 'lostitem', medical: (r) => r.topic === 'emergency' || r.topic === 'medhelp', child: (r) => r.topic === 'emergency', unsafe: (r) => r.topic === 'unsafe' };
    for (const k of Object.keys(want)) {
      const r = handle(back.state, L.emergChoice[k], data, rates, { keepLang: true });
      check('emergency flow', `[${lang}] button "${L.emergChoice[k]}" → ${k} reply with the help card, in ${lang}`, want[k](r.reply) && r.reply.staff && r.state.lang === lang, `${r.reply.topic} ${r.state.lang} ${r.reply.text}`);
    }
    const again = handle(back.state, staffWord, data, rates, { keepLang: true });
    check('emergency flow', `[${lang}] Ask staff → the same emergency (help) card again`, again.reply.kind === 'staff' && again.reply.staff.intent === 'help' && again.reply.staff.airport === 'DXB', JSON.stringify(again.reply.staff));
    const saved = JSON.parse(JSON.stringify(snapshot(back.state)));
    const after = restore(saved, data);
    const again2 = after && handle(after.state || after, staffWord, data, rates, { keepLang: true });
    check('emergency flow', `[${lang}] after a refresh: Ask staff still opens the emergency card`, !!again2 && again2.reply.staff && again2.reply.staff.intent === 'help', again2 && JSON.stringify(again2.reply.staff));
    check('emergency flow', `[${lang}] the card says "Saved. Find it again under Ask staff."`, typeof L.staffSaved === 'string' && L.staffSaved.length > 10, L.staffSaved);
  }
  {
    // A new route forgets the old card: Ask staff then opens the new route's card
    let st = handle(initialState('en-IN'), 'Dubai terminal 3', data, rates).state;
    st = handle(st, 'emergency', data, rates).state;
    st = handle(st, 'I need a taxi', data, rates).state;
    const r = handle(st, 'ask staff', data, rates);
    check('emergency flow', 'after the emergency, a new taxi route → Ask staff opens the taxi card', r.reply.staff && r.reply.staff.intent === 'taxi', JSON.stringify(r.reply.staff));
  }

  // Accepts INR? cards: one line per company, only from the checked file; anything not in it is ❔
  {
    const inr = data.inr;
    const counter = (ap, id) => data.airports[ap].counters.find((c) => c.id === id);
    const st = (ap, id) => inrLines(inr, ap, counter(ap, id)).map((l) => l.status).join(',');
    check('accepts inr', 'BKK basement card: SuperRich ✅, Happy Rich ❔, Value Plus ❔', st('BKK', 'bkk-basement') === 'yes,unconfirmed,unconfirmed', st('BKK', 'bkk-basement'));
    check('accepts inr', 'BKK bank kiosks card: Kasikorn ❔, SCB ❔', st('BKK', 'bkk-kiosks') === 'unconfirmed,unconfirmed', st('BKK', 'bkk-kiosks'));
    const sr = inrLines(inr, 'BKK', counter('BKK', 'bkk-basement'))[0];
    check('accepts inr', 'SuperRich line has its source and checked date', sr.source === 'Official rate board, Suvarnabhumi Airport branch' && sr.checked === '2026-12-09', JSON.stringify(sr));
    const scb = inrLines(inr, 'BKK', counter('BKK', 'bkk-kiosks'))[1];
    check('accepts inr', 'SCB (not in the file) is ❔ with no source', scb.status === 'unconfirmed' && !scb.source, JSON.stringify(scb));
    for (const ap of ['DXB', 'SIN']) {
      const all = data.airports[ap].counters.flatMap((c) => inrLines(inr, ap, c));
      check('accepts inr', `${ap}: every counter card shows ❔ (nothing confirmed)`, all.length === data.airports[ap].counters.length && all.every((l) => l.status === 'unconfirmed'), all.map((l) => l.status).join(','));
    }
    const tvx = inrLines(inr, 'DXB', counter('DXB', 'dxb-t3-travelex'))[0];
    check('accepts inr', 'DXB Travelex card: "Official website, 9 Dec 2026" source', tvx.source === 'Official website' && tvx.checked === '2026-12-09', JSON.stringify(tvx));
    check('accepts inr', 'SIN "Travelex (Changi)" matches our Travelex', inrLines(inr, 'SIN', counter('SIN', 'sin-t1-travelex'))[0].source === 'Official Changi store currency list');
    // ---- London Heathrow (replaced Bengaluru): every terminal × money / SIM / taxi × 3 languages ----
    {
      const SAYS = {
        'en-IN': { ap: 'London terminal', yes: 'yes', exchange: 'change money', sim: 'I need a SIM', taxi: 'I need a taxi' },
        'hi-IN': { ap: 'लंदन टर्मिनल', yes: 'हाँ', exchange: 'पैसे बदलने हैं', sim: 'सिम चाहिए', taxi: 'टैक्सी चाहिए' },
        'te-IN': { ap: 'లండన్ టెర్మినల్', yes: 'అవును', exchange: 'డబ్బు మార్చాలి', sim: 'సిమ్ కావాలి', taxi: 'టాక్సీ కావాలి' },
      };
      const MUST = {
        exchange: { 'en-IN': ['Global Exchange', '05:00', 'Before Customs', 'After Customs'], 'hi-IN': ['ग्लोबल एक्सचेंज', '05:00', 'कस्टम्स से पहले', 'कस्टम्स के बाद'], 'te-IN': ['గ్లోబల్ ఎక్స్ఛేంజ్', '05:00', 'కస్టమ్స్‌కు ముందు', 'కస్టమ్స్ తర్వాత'] },
        sim: { 'en-IN': ['eSIM', '❔', 'Before Customs', 'Sim Local shop'], 'hi-IN': ['eSIM', '❔', 'कस्टम्स से पहले', 'सिम लोकल की दुकान'], 'te-IN': ['eSIM', '❔', 'కస్టమ్స్‌కు ముందు', 'సిమ్ లోకల్ షాప్'] },
        taxi: { 'en-IN': ['Level 0', 'Taxis signs', '£70–120', '£1.60', 'contactless', 'Uber'], 'hi-IN': ['लेवल 0', 'Taxis', '£70–120', '£1.60', 'कॉन्टैक्टलेस', 'Uber'], 'te-IN': ['లెవల్ 0', 'Taxis', '£70–120', '£1.60', 'కాంటాక్ట్‌లెస్', 'Uber'] },
      };
      const APP = { T4: 'Park & Ride Zone A', other: 'Terminal Parking' };
      for (const lang of Object.keys(SAYS)) for (const t of ['T2', 'T3', 'T4', 'T5']) for (const dest of ['exchange', 'sim', 'taxi']) {
        const S0 = SAYS[lang];
        const c = handle(initialState(lang), `${S0.ap} ${t.slice(1)} ${S0[dest]}`, data, rates);
        const r = handle(c.state, S0.yes, data, rates);
        const st = r.state;
        const route = st.mode === 'route' && st.airport === 'LHR' && st.terminal === t && st.dest === dest;
        const steps = route ? data.airports.LHR[dest === 'exchange' ? 'routes' : dest].routes === undefined
          ? data.airports.LHR.routes[t] : data.airports.LHR[dest].routes[t] : [];
        const text = (dest === 'exchange' ? data.airports.LHR.routes[t] : data.airports.LHR[dest].routes[t]).map((id) => data.airports.LHR.steps[id][lang.slice(0, 2)]).join(' ');
        const must = MUST[dest][lang].concat(dest === 'taxi' && lang === 'en-IN' ? [t === 'T4' ? APP.T4 : APP.other] : []);
        const missing = must.filter((w) => !text.includes(w));
        check('london', `[${lang}] LHR ${t} ${dest}: confirm → step-by-step route with the checked facts`, c.reply.kind === 'confirm' && route && r.reply.text.length > 0 && missing.length === 0, `${c.reply.kind} ${st.mode} ${st.airport} ${st.terminal} ${st.dest} missing: ${missing.join(', ')}`);
      }
      // T1 is closed: London lists only T2–T5
      check('london', 'London Heathrow has T2, T3, T4, T5 (no T1), pounds, staff card in English', JSON.stringify(data.airports.LHR.terminals) === '["T2","T3","T4","T5"]' && data.airports.LHR.currency === 'GBP' && data.airports.LHR.staffLanguage === 'en');
      // Live rates work for pounds: a pound price check gets a verdict
      { const c = handle(initialState('en-IN'), 'London terminal 3 change money', data, rates); const y = handle(c.state, 'yes', data, rates);
        const p = handle(y.state, 'They give 70 pounds for 100 dollars', data, rates);
        check('london', 'Price check in pounds at London (live or sample GBP rate)', p.reply.kind === 'price' && /pound|GBP|£/i.test(p.reply.text), p.reply.kind + ': ' + p.reply.text.slice(0, 120)); }
      // "Can I change rupees here?" at London: ❔, check at the counter, in 3 languages
      const RUPEE_Q = { 'en-IN': 'Can I change rupees here?', 'hi-IN': 'क्या यहाँ रुपये बदल सकते हैं?', 'te-IN': 'ఇక్కడ రూపాయలు మార్చవచ్చా?' };
      const CHECK = { 'en-IN': 'check at the counter', 'hi-IN': 'काउंटर पर पूछें', 'te-IN': 'కౌంటర్ వద్ద అడగండి' };
      for (const lang of Object.keys(RUPEE_Q)) {
        const c = handle(initialState(lang), SAYS[lang].ap + ' 3', data, rates);
        const o = handle(c.state, RUPEE_Q[lang], data, rates);
        check('london', `[${lang}] "Can I change rupees here?" at London → ❔ not confirmed, check at the counter`, o.reply.text.includes('❔') && o.reply.text.includes(CHECK[lang]), o.reply.text.slice(0, 160));
      }
      check('london', 'London counters: Accepts INR? line is ❔ (unconfirmed)', data.airports.LHR.counters.every((c) => inrLines(inr, 'LHR', c).every((l) => l.status === 'unconfirmed')) && inrLines(inr, 'LHR', data.airports.LHR.counters[0]).length === 1);
      check('london', 'Airport dropdown order: Dubai, London Heathrow, Singapore, Bangkok, Delhi', /const AP_ORDER = \['DXB', 'LHR', 'SIN', 'BKK', 'DEL'\];/.test(mainSrc2()) && /for \(const code of codes\)/.test(mainSrc2()));
      // Bengaluru is no longer listed (its data is kept in data/archive/blr.json)
      check('london', 'Bengaluru is not in the airport list; its data is kept in the archive', !data.airports.BLR && Object.keys(data.airports).join(',') === 'DXB,LHR,DEL,SIN,BKK' && existsSync(new URL('../public/data/archive/blr.json', import.meta.url)));
      for (const lang of ['en-IN', 'hi-IN', 'te-IN']) {
        const o = handle(initialState(lang), { 'en-IN': 'Bengaluru', 'hi-IN': 'बेंगलुरु', 'te-IN': 'బెంగళూరు' }[lang], data, rates);
        check('london', `[${lang}] saying "Bengaluru" no longer picks an airport`, !o.state.airport, String(o.state.airport));
        const q = handle(initialState(lang), { 'en-IN': 'I need to change money', 'hi-IN': 'पैसे बदलने हैं', 'te-IN': 'డబ్బు మార్చాలి' }[lang], data, rates).reply.text;
        check('london', `[${lang}] the airport question names London Heathrow, not Bengaluru`, /London Heathrow|लंदन हीथ्रो|లండన్ హీత్రో/.test(q) && !/Bengaluru|बेंगलुरु|బెంగళూరు/.test(q), q.slice(0, 140));
      }
    }
    // ---- SIM and taxi routes at Bangkok, Singapore and Delhi; approximate prices at all 5 airports ----
    {
      const AP = { DXB: { 'en-IN': 'Dubai', 'hi-IN': 'दुबई', 'te-IN': 'దుబాయ్' }, LHR: { 'en-IN': 'London', 'hi-IN': 'लंदन', 'te-IN': 'లండన్' },
        BKK: { 'en-IN': 'Bangkok', 'hi-IN': 'बैंकॉक', 'te-IN': 'బ్యాంకాక్' }, SIN: { 'en-IN': 'Singapore', 'hi-IN': 'सिंगापुर', 'te-IN': 'సింగపూర్' }, DEL: { 'en-IN': 'Delhi', 'hi-IN': 'दिल्ली', 'te-IN': 'ఢిల్లీ' } };
      const TW = { 'en-IN': 'terminal', 'hi-IN': 'टर्मिनल', 'te-IN': 'టెర్మినల్' };
      const NEED = { sim: { 'en-IN': 'I need a SIM', 'hi-IN': 'सिम चाहिए', 'te-IN': 'సిమ్ కావాలి' }, taxi: { 'en-IN': 'I need a taxi', 'hi-IN': 'टैक्सी चाहिए', 'te-IN': 'టాక్సీ కావాలి' } };
      const YES = { 'en-IN': 'yes', 'hi-IN': 'हाँ', 'te-IN': 'అవును' };
      const where = (code, t, lang) => (t === 'MAIN' ? AP[code][lang] : `${AP[code][lang]} ${TW[lang]} ${t.slice(1)}`);
      const start = (lang, code, t, words) => { const c = handle(initialState(lang), `${where(code, t, lang)} ${words}`, data, rates); return { c, r: c.reply.kind === 'confirm' ? handle(c.state, YES[lang], data, rates) : c }; };
      // Facts from the checked data that must appear in each route, approximate price included
      const MUST = {
        'BKK sim': ['AIS', 'TRUE', 'DTAC', '49', '399', '699', 'eSIM', '❔'], 'BKK taxi': ['35', '40', '50', 'Grab', '❔'],
        'SIN sim': ['S$12', '100GB', 'eSIM', '❔'], 'SIN taxi': ['S$25', '45', 'S$6', '50%', '25%', 'S$70', 'S$75', 'Grab', '❔'],
        'DEL sim': ['Airtel', '24', '❔'], 'DEL taxi T3': ['Uber', 'Ola', 'Evera EV', '0', '24/7', '❔'], 'DEL taxi T1': ['Uber', 'Ola', 'Rapido', '24/7', '❔'],
      };
      const T_MUST = { 'SIN taxi T1': ['12'], 'SIN taxi T2': ['6'], 'SIN taxi T4': ['4', '8'] };
      for (const lang of Object.keys(YES)) for (const code of ['BKK', 'SIN', 'DEL']) for (const dest of ['sim', 'taxi']) for (const t of data.airports[code].terminals) {
        if (!data.airports[code][dest].routes[t]) continue;
        const { c, r } = start(lang, code, t, NEED[dest][lang]);
        const st = r.state;
        const ok = st.mode === 'route' && st.airport === code && st.terminal === t && st.dest === dest && r.reply.kind === 'step';
        const text = buildRoute(data, code, t, dest).steps.map((s) => s.text[lang.slice(0, 2)]).join(' ');
        const must = (MUST[`${code} ${dest} ${t}`] || MUST[`${code} ${dest}`]).concat(T_MUST[`${code} ${dest} ${t}`] || []);
        const missing = must.filter((w) => !text.includes(w));
        check('sim taxi', `[${lang}] ${code} ${t} ${dest}: confirm → step-by-step route with the checked facts`, c.reply.kind === 'confirm' && ok && missing.length === 0, `${c.reply.kind} ${st.mode} ${st.airport} ${st.terminal} ${st.dest} missing: ${missing.join(', ')}`);
      }
      check('sim taxi', 'Singapore SIM shops: StarHub at T1–T3, not at T4', ['t1', 't2', 't3'].every((k) => data.airports.SIN.steps['sin_sim_after_' + k].en.includes('StarHub')) && !data.airports.SIN.steps.sin_sim_after_t4.en.includes('StarHub'));
      // Every unconfirmed field shows ❔ with "check at the counter" (or where to ask), in all 3 languages
      const ASK = { counter: { en: 'check at the counter', hi: 'काउंटर पर पूछें', te: 'కౌంటర్ వద్ద అడగండి' }, desk: { en: 'ask the information desk', hi: 'इन्फ़ॉर्मेशन डेस्क से पूछें', te: 'ఇన్ఫర్మేషన్ డెస్క్‌ని అడగండి' }, infoCounter: { en: 'check at the information counter', hi: 'इन्फ़ॉर्मेशन काउंटर पर पूछें', te: 'ఇన్ఫర్మేషన్ కౌంటర్ వద్ద అడగండి' } };
      const STEP = (code, id) => data.airports[code].steps[id];
      const PRICE = (code, dest) => data.approxPrices[code][dest];
      const UNCONFIRMED = [
        ['BKK SIM: TRUE/DTAC prices, AIS baggage-claim hours, passport', STEP('BKK', 'bkk_sim_check'), 'counter'], ['BKK taxi: card payment', STEP('BKK', 'bkk_taxi_tip'), 'counter'],
        ['BKK taxi: total to the city', PRICE('BKK', 'taxi'), 'counter'],
        ['SIN SIM: opening hours', STEP('SIN', 'sin_sim_check'), 'counter'], ['SIN taxi: card payment', STEP('SIN', 'sin_taxi_tip'), 'counter'],
        ['DEL SIM: Airtel store spot', STEP('DEL', 'del_sim_where'), 'desk'], ['DEL SIM price line: Airtel store spot', PRICE('DEL', 'sim'), 'desk'],
        ['DEL taxi: prepaid booth spot', STEP('DEL', 'del_taxi_prepaid'), 'infoCounter'], ['DEL taxi: typical fare', PRICE('DEL', 'taxi'), 'counter'],
        ['DXB SIM: paid plan prices', PRICE('DXB', 'sim'), 'counter'], ['LHR SIM: free eSIM allowance', PRICE('LHR', 'sim'), 'counter'],
      ];
      for (const [what, obj, ask] of UNCONFIRMED) for (const l of ['en', 'hi', 'te']) {
        check('sim taxi', `[${l}] ${what}: ❔ not confirmed, ${ASK[ask].en}`, obj[l].includes('❔') && obj[l].includes(ASK[ask][l]), obj[l]);
      }
      check('sim taxi', 'Bangkok SIM tip: three unconfirmed facts, three ❔', (STEP('BKK', 'bkk_sim_check').en.match(/❔/g) || []).length === 3);
      check('sim taxi', 'Delhi SIM route: Airtel then the Indian SIM tip; prepaid booth on the T3 taxi route only', data.airports.DEL.sim.routes.T3.at(-1) === 'del_sim_tip' && data.airports.DEL.taxi.routes.T3.includes('del_taxi_prepaid') && !data.airports.DEL.taxi.routes.T1.includes('del_taxi_prepaid'));
      // Dubai and London: their own data byte-for-byte as before (the price line is added at the end of the route, not in their steps)
      const h = (o) => createHash('sha256').update(JSON.stringify(o)).digest('hex').slice(0, 16);
      // New landmarks (13 Dec 2026) taken out again → the rest is byte-for-byte as before
      const dxbOld = structuredClone(data.airports.DXB);
      for (const k of ['immigration_sim', 'dxb_app_t1_1', 'dxb_app_t1_2', 'dxb_app_t1_3', 'dxb_app_t1_4']) delete dxbOld.steps[k];
      for (const t of ['T1', 'T2', 'T3']) dxbOld.sim.routes[t][0] = 'immigration';
      dxbOld.taxi.routes.T1 = dxbOld.taxi.routes.T1.slice(0, -4);
      for (let i = 1; i <= 6; i++) delete dxbOld.steps['dxb_app_t3_' + i];
      dxbOld.taxi.routes.T3 = dxbOld.taxi.routes.T3.slice(0, -6);
      const lhrOld = structuredClone(data.airports.LHR);
      for (const t of ['T2', 'T3', 'T4', 'T5']) { const id = 'lhr_customs_' + t.toLowerCase(); delete lhrOld.steps[id]; for (const src of [lhrOld, lhrOld.sim, lhrOld.taxi]) src.routes[t] = src.routes[t].map((x) => (x === id ? 'lhr_customs' : x)); }
      check('sim taxi', 'Dubai data unchanged apart from the du SIM tip and the T1/T3 app pickup steps', h(dxbOld) === '020c4f0cbaaf6336', h(dxbOld));
      check('sim taxi', 'London Heathrow data unchanged apart from the meeting points', h(lhrOld) === 'eccc60e14c18b5b4', h(lhrOld));
      // New landmarks: where they sit, in 3 languages
      const RT = (code, t, dest, l) => buildRoute(data, code, t, dest).steps.map((x) => x.text[l]);
      for (const l of ['en', 'hi', 'te']) {
        const W = { en: ['du gives a free tourist SIM', 'Car Park A1', 'Pickup Areas 2 and 3', 'meeting point', 'lift or travellator', 'down escalator'],
          hi: ['टूरिस्ट सिम मुफ़्त', 'कार पार्क A1', 'पिकअप एरिया 2 और 3', 'मीटिंग पॉइंट', 'लिफ़्ट या ट्रैवलेटर', 'एस्केलेटर'],
          te: ['టూరిస్ట్ సిమ్ ఉచితంగా', 'కార్ పార్క్ A1', 'పికప్ ఏరియా 2 మరియు 3', 'మీటింగ్ పాయింట్', 'లిఫ్ట్ లేదా ట్రావెలేటర్', 'ఎస్కలేటర్'] }[l];
        check('landmarks', `[${l}] Dubai SIM: du free tourist SIM on step 1 at T1, T2, T3; not on money or taxi`, ['T1', 'T2', 'T3'].every((t) => RT('DXB', t, 'sim', l)[0].includes(W[0]) && !RT('DXB', t, 'exchange', l).join(' ').includes(W[0]) && !RT('DXB', t, 'taxi', l).join(' ').includes(W[0])));
        const tx = RT('DXB', 'T1', 'taxi', l);
        check('landmarks', `[${l}] Dubai T1 taxi: the 4 app pickup steps after the taxi queue, Car Park A1, Pickup Areas 2 and 3`, tx.length === 11 && buildRoute(data, "DXB", "T1", "taxi").steps.slice(6, 10).every((x) => x.id.startsWith("dxb_app_t1_")) && buildRoute(data, "DXB", "T1", "taxi").steps[10].id === "approx_price" && tx[7].includes(W[1]) && tx[9].includes(W[2]) && !RT('DXB', 'T2', 'taxi', l).join(' ').includes(W[1]));
        {
          const T3W = { en: ['Booked a ride on an app?', 'Exit 2', 'pedestrian crossing', 'tunnel', 'Turn right', 'Level 1 or Level 3'],
            hi: ['ऐप से गाड़ी बुक की है?', 'Exit 2', 'पैदल क्रॉसिंग', 'सुरंग', 'दाएँ मुड़िए', 'लेवल 1 या लेवल 3'],
            te: ['యాప్‌లో రైడ్ బుక్ చేశారా?', 'Exit 2', 'పాదచారుల క్రాసింగ్', 'సొరంగం', 'కుడివైపు తిరిగి', 'లెవల్ 1 లేదా లెవల్ 3'] }[l];
          const st3 = buildRoute(data, 'DXB', 'T3', 'taxi').steps;
          check('landmarks', `[${l}] Dubai T3 taxi: 6 app pickup steps after the taxi queue (Exit 2, crossing, tunnel, right, Level 1 or 3), price line last`, st3.length === 13 && st3[5].id === 'taxi_queue' && st3.slice(6, 12).every((x, i) => x.id === 'dxb_app_t3_' + (i + 1) && x.text[l].includes(T3W[i])) && st3[12].id === 'approx_price');
          check('landmarks', `[${l}] Dubai T3 app steps only on the T3 taxi route`, !RT('DXB', 'T3', 'sim', l).join(' ').includes(T3W[4]) && !RT('DXB', 'T3', 'exchange', l).join(' ').includes(T3W[3]) && !RT('DXB', 'T2', 'taxi', l).join(' ').includes(T3W[1]) && !RT('DXB', 'T1', 'taxi', l).join(' ').includes(T3W[5]) && !RT('DXB', 'T3', 'taxi', l).join(' ').includes(W[1]));
        }
        for (const t of ['T2', 'T3', 'T4', 'T5']) for (const dest of ['exchange', 'sim', 'taxi']) {
          const st = buildRoute(data, 'LHR', t, dest).steps.find((x) => x.stage === 'customs');
          check('landmarks', `[${l}] London ${t} ${dest}: after-Customs step names the meeting point`, st.text[l].includes(W[3]));
        }
        check('landmarks', `[${l}] London: WHSmith at T4, Costa Coffee (south) at T5, no Travelex`, data.airports.LHR.steps.lhr_customs_t4[l].includes('WHSmith') && data.airports.LHR.steps.lhr_customs_t5[l].includes('Costa Coffee') && !JSON.stringify(data.airports.LHR.steps).includes('north'));
        check('landmarks', `[${l}] Singapore T1 app pickup: lift or travellator to Basement 1, Doors 1 to 12`, data.airports.SIN.steps.sin_taxi_app_t1[l].includes(W[4]) && /12/.test(data.airports.SIN.steps.sin_taxi_app_t1[l]));
        check('landmarks', `[${l}] Singapore T3 app pickup: down escalator to Basement 1, Arrival Pick-up doors`, data.airports.SIN.steps.sin_taxi_app_t3[l].includes(W[5]) && data.airports.SIN.steps.sin_taxi_app_t3[l].includes('Arrival Pick-up'));
      }
      // Every SIM and taxi route at every airport ends with the approximate price, in the agreed wording, in 3 languages
      const WRAP = { en: ['Approximate price (checked 13 Dec 2026): ', ' Prices change often. The meter or counter price is final.'],
        hi: ['अनुमानित दाम (13 दिसंबर 2026 को जाँचा): ', ' दाम अक्सर बदलते हैं। मीटर या काउंटर का दाम ही आख़िरी है।'],
        te: ['సుమారు ధర (13 డిసెంబర్ 2026న చెక్ చేశాం): ', ' ధరలు తరచుగా మారుతుంటాయి. మీటర్ లేదా కౌంటర్ ధరే ఫైనల్.'] };
      for (const code of Object.keys(data.airports)) for (const dest of ['sim', 'taxi']) {
        const bad = [];
        for (const t of data.airports[code].terminals) {
          const r = buildRoute(data, code, t, dest); const last = r && r.steps.at(-1);
          for (const l of ['en', 'hi', 'te']) if (!last || last.id !== 'approx_price' || !last.text[l].startsWith(WRAP[l][0]) || !last.text[l].endsWith(WRAP[l][1])) bad.push(t + ' ' + l);
        }
        check('prices', `${code} ${dest}: every terminal's route ends with "Approximate price (checked 13 Dec 2026) … the meter or counter price is final" (3 languages)`, bad.length === 0, bad.join(', '));
      }
      // Exchange routes don't get a price line
      check('prices', 'Money exchange routes have no approximate price line', Object.entries(data.airports).every(([code, a]) => a.terminals.every((t) => { const r = buildRoute(data, code, t, 'exchange'); return !r || r.steps.every((s) => s.id !== 'approx_price'); })));
      // A price question at each airport: "I'll take you there first…", then the route; the approximate price at the last step; asked again on the way, at once
      const PQ = { taxi: { 'en-IN': 'how much is a taxi', 'hi-IN': 'टैक्सी का किराया कितना है', 'te-IN': 'టాక్సీకి ఎంత' }, sim: { 'en-IN': 'SIM card price', 'hi-IN': 'सिम कार्ड कितने का है', 'te-IN': 'సిమ్ కార్డ్ ధర ఎంత' } };
      for (const lang of Object.keys(YES)) for (const code of Object.keys(data.airports)) for (const dest of ['taxi', 'sim']) {
        const t = data.airports[code].terminals.includes('T3') ? 'T3' : data.airports[code].terminals[0];
        const { r } = start(lang, code, t, PQ[dest][lang]);
        const first = say(lang, 'priceFirst')[dest];
        const line = approxLine(data, code, dest, lang);
        // Asked again on the way: the approximate price at once, still on the same step
        const mid = handle(r.state, PQ[dest][lang], data, rates, { keepLang: true });
        let s = r; const n = buildRoute(data, code, t, dest).steps.length;
        for (let i = 1; i < n; i++) s = handle(s.state, 'next', data, rates, { keepLang: true });
        const after = handle(s.state, PQ[dest][lang], data, rates, { keepLang: true });
        check('prices', `[${lang}] ${code} ${t} "${PQ[dest][lang]}": route opens with "the approximate price comes at the last step"; the last step is the approximate price`,
          r.reply.kind === 'step' && r.state.dest === dest && r.reply.text.startsWith(first) && s.state.step === n - 1 && s.reply.text.includes(line), `${r.reply.kind} ${r.state.dest} | ${r.reply.text.slice(0, 90)} | last: ${s.reply.text.slice(-120)}`);
        check('prices', `[${lang}] ${code} ${dest}: price asked mid-route or after it → the approximate price at once, the route stays`,
          mid.reply.text === line && mid.state.mode === 'route' && mid.state.step === r.state.step && after.reply.text === line && after.state.step === n - 1, mid.reply.text.slice(0, 80));
      }
      // "tax" heard for "taxi": with a ride word it's a taxi; alone, two buttons; never the duty-free card
      const TAXQ = { 'en-IN': ['which tax I want to book', 'where is the tax stand', 'tax price'], 'hi-IN': ['टैक्स बुक करनी है', 'टैक्स कहाँ है'], 'te-IN': ['టాక్స్ బుక్ చేయాలి', 'టాక్స్ ఎక్కడ'] };
      for (const lang of Object.keys(TAXQ)) for (const q of TAXQ[lang]) {
        const o = handle(initialState(lang), q, data, rates);
        check('tax', `[${lang}] "${q}" → taxi, not the duty-free card`, parse(q).intent === 'taxi' && o.reply.topic !== 'shop' && !/duty|ड्यूटी|డ్యూటీ/i.test(o.reply.text), `${parse(q).intent} ${o.reply.kind} ${o.reply.text.slice(0, 80)}`);
      }
      for (const [lang, q] of [['en-IN', 'tax'], ['en-IN', 'taxes'], ['hi-IN', 'टैक्स'], ['te-IN', 'టాక్స్']]) {
        const o = handle(initialState(lang), q, data, rates);
        check('tax', `[${lang}] "${q}" alone → "Taxi" / "Tax-free shopping" buttons`, o.reply.kind === 'ask' && o.state.expecting === 'taxchoice' && o.reply.text === say(lang, 'taxAsk') && say(lang, 'taxChoice').taxi && say(lang, 'taxChoice').taxFree, o.reply.text);
        const taxi = handle(o.state, 'taxi', data, rates, { keepLang: true }), shop = handle(o.state, 'tax free shopping', data, rates, { keepLang: true });
        check('tax', `[${lang}] the two buttons: "Taxi" → taxi, "Tax-free shopping" → the shops card`, taxi.state.dest === 'taxi' && shop.reply.topic !== 'clarify' && parse('tax free shopping').offtopic === 'shop', `${taxi.state.dest} ${shop.reply.kind}`);
      }
      check('tax', 'Tax-free shopping and tax refunds still go to shopping, not taxi', parse('tax free shopping').offtopic === 'shop' && parse('where is tax refund').intent !== 'taxi' && parse('tax free').intent !== 'taxi');
      // Staff card button still works on a new route
      { const { r } = start('en-IN', 'BKK', 'MAIN', 'I need a taxi'); const s = handle(r.state, 'ask staff', data, rates);
        check('sim taxi', 'Staff card still opens on a new taxi route (Bangkok)', s.reply.kind === 'staff' && s.reply.staff && s.reply.staff.intent === 'taxi' && s.reply.staff.airport === 'BKK', s.reply.kind); }
    }
    check('accepts inr', 'Delhi cards: no INR line (rupees are local)', inrLines(inr, 'DEL', data.airports.DEL.counters[0]).length === 0);
    check('accepts inr', 'no file → nothing claimed', inrLines(null, 'BKK', counter('BKK', 'bkk-basement')).length === 0);
    for (const l of ['en', 'hi', 'te']) check('accepts inr', `labels in ${l}: ✅ ⚠️ ❌ ❔`, ['yes', 'one_way', 'no', 'unconfirmed'].every((k) => inrLabel(inr, k, l).text.length > 3));
    const raw = JSON.stringify(inr);
    check('accepts inr', 'the public copy has no _about, build notes or emails', !raw.includes('_about') && !raw.includes('build_notes') && !/email/i.test(raw));
    check('accepts inr', 'saved for offline use ("Save for my trip" stores /data/inr.json)', assets.includes('/data/inr.json'));
    check('accepts inr', 'Dubai shows the no-confirmed tip and the Al Rostamani line', inr.airports.DXB.show_no_confirmed_tip === true && /Al Rostamani/.test(inr.airports.DXB.note.en) && inr.airports.DXB.note.hi && inr.airports.DXB.note.te);
    for (const [q, t] of [['Can I pay the taxi in rupees?', 'dcc'], ['change 100 dollars to rupees', null], ['I need a SIM for my phone', null]]) {
      const p = parse(q, {});
      check('accepts inr', `"${q}" is not an Accepts INR? question`, p.topic !== 'inrask' && (t === null || p.topic === t), String(p.topic));
    }
  }

  // Language from the words, whatever letters the mic used (Telugu, Devanagari or English letters)
  {
    const SAMPLES = [
      ['క్యా యహా రూపీ బదల్ సక్తే హై', 'hi-IN', 'phone: Hindi in Telugu letters'], ['क्या यहाँ रुपी बदल सकते है', 'hi-IN', 'Hindi in Devanagari'], ['kya yaha rupee badal sakte hai', 'hi-IN', 'Hindi in English letters'],
      ['ముఝే టాక్సీ చాహియే', 'hi-IN', 'Hindi in Telugu letters'], ['मुझे टैक्सी चाहिए', 'hi-IN', 'Hindi in Devanagari'], ['mujhe taxi chahiye', 'hi-IN', 'Hinglish'],
      ['నాకు taxi కావాలి', 'te-IN', 'mixed Telugu + English word'], ['నాకు టాక్సీ కావాలి', 'te-IN', 'Telugu in Telugu letters'], ['नाकु टैक्सी कावालि', 'te-IN', 'Telugu in Devanagari'], ['naaku taxi kavali', 'te-IN', 'Telugu in English letters'],
      ['డబ్బు ఎక్కడ మార్చాలి', 'te-IN', 'Telugu in Telugu letters'], ['डब्बु एक्कड़ मार्चालि', 'te-IN', 'Telugu in Devanagari'], ['dabbu ekkada marchali', 'te-IN', 'Telugu in English letters'],
      ['where is the taxi stand', 'en-IN', 'English'], ['వేర్ ఈజ్ ద టాక్సీ', 'en-IN', 'English in Telugu letters'], ['व्हेयर इज़ द टैक्सी', 'en-IN', 'English in Devanagari'],
      ['నాట్ ష్యూర్ విచ్ టెర్మినల్', 'en-IN', 'English in Telugu letters'],
    ];
    for (const cur of ['en-IN', 'hi-IN', 'te-IN']) for (const [s, want, what] of SAMPLES) {
      check('language', `[${cur}] ${what}: "${s}" → ${want}`, detectLang(s, cur) === want, detectLang(s, cur));
    }
    // Unsure (a place name, one word): keep the current language
    for (const cur of ['hi-IN', 'te-IN']) check('language', `[${cur}] "దుబాయ్" alone keeps the language`, detectLang('దుబాయ్', cur) === cur);
    // "Show the staff card" opens the staff card in every language and script; card tips only for paying by card
    for (const [lang, t] of [['te-IN', 'స్టాఫ్ కార్డ్ చూపియండి దీనికి'], ['te-IN', 'స్టాఫ్ కార్డు చూపియండి దీనికి'], ['te-IN', 'స్టాప్ కార్డ్ చూపియండి'],
      ['te-IN', 'స్టాఫ్ కార్డ్'], ['te-IN', 'కార్డ్ చూపించు'], ['te-IN', 'కార్డ్ చూపియండి'], ['te-IN', 'staff కార్డ్ చూపియండి'],
      ['en-IN', 'staff card'], ['en-IN', 'show the card'], ['en-IN', 'show staff card'], ['en-IN', 'help card'], ['en-IN', 'card dikhao'],
      ['hi-IN', 'स्टाफ कार्ड'], ['hi-IN', 'कार्ड दिखाओ'], ['hi-IN', 'स्टाफ़ कार्ड दिखाइए'], ['hi-IN', 'मदद कार्ड']])
      check('language', `[${lang}] "${t}" opens the staff card`, parse(t, { lang }).command === 'staff', JSON.stringify(parse(t, { lang })));
    for (const [lang, t] of [['en-IN', 'I have a forex card'], ['en-IN', 'can I pay by card'], ['en-IN', 'debit card'],
      ['hi-IN', 'कार्ड से पेमेंट कर सकते हैं?'], ['hi-IN', 'मेरे पास फॉरेक्स कार्ड है'], ['te-IN', 'నా దగ్గర ఫారెక్స్ కార్డ్ ఉంది'], ['te-IN', 'క్రెడిట్ కార్డ్ వాడొచ్చా']]) {
      const p = parse(t, { lang });
      check('language', `[${lang}] "${t}" still gives card tips`, p.command !== 'staff' && ['cards', 'forex', 'credit', 'debit'].includes(p.topic), JSON.stringify(p));
    }
    // FAQs: 8 questions per language; each gets a real answer from the existing logic (no "didn't understand")
    for (const lang of ['en-IN', 'hi-IN', 'te-IN']) {
      const F = say(lang, 'faq');
      check('language', `[${lang}] FAQs: title, More / Fewer tips, 8 questions`, F.title.length > 2 && F.more.length > 2 && F.fewer.length > 2 && F.q.length === 11);
      for (const q of F.q) for (const where of ['none', 'DXB3']) {
        let st = { ...initialState(), lang };
        if (where === 'DXB3') st = { ...handle(st, 'dubai terminal 3', data, rates, { keepLang: true }).state, expecting: null };
        const o = handle(st, q, data, rates, { keepLang: true });
        check('language', `[${lang} ${where}] FAQ "${q}" is understood`, o.reply.kind !== 'unknown' && o.reply.kind !== 'offtopic' && o.state.lang === lang, o.reply.kind + ': ' + o.reply.text.slice(0, 50));
      }
      { const o = handle({ ...initialState(), lang }, F.q[0], data, rates, { keepLang: true });
        check('language', `[${lang}] FAQ with no airport set asks which airport first`, o.state.expecting === 'airport'); }
    }
    // FAQs per airport and terminal: only questions with a real answer, never "no directions yet"
    for (const lang of ['en-IN', 'hi-IN', 'te-IN']) for (const [code, a] of Object.entries(data.airports)) for (const t of a.terminals) {
      const st = { ...initialState(), lang, airport: code, terminal: t, mode: 'info' };
      const shown = faqFor(st, say(lang, 'faq').q, data, rates);
      const bad = shown.filter((q) => { const o = handle(st, q, data, rates, { keepLang: true });
        return ['unknown', 'offtopic'].includes(o.reply.kind) || /step-by-step directions to|स्टेप-बाय-स्टेप|దశల వారీ/.test(o.reply.text) && o.state.mode !== 'route' && o.reply.staff && ['sim', 'taxi'].includes(o.reply.staff.intent); });
      const hasRouteFor = (d) => !!(a.routes && Object.values(a.routes).some((r) => r && (r.dest === d || (r[d] !== undefined))));
      check('language', `[${lang}] ${code} ${t}: every FAQ shown gets a real answer (${shown.length} shown)`, bad.length === 0 && shown.length >= 6, bad.join(' | '));
      const sim = say(lang, 'faq').q[3], taxi = say(lang, 'faq').q[4];
      check('language', `[${lang}] ${code} ${t}: SIM and taxi FAQs shown only where there is a route`, !!(a.sim && a.sim.routes[t]) === shown.includes(sim) && !!(a.taxi && a.taxi.routes[t]) === shown.includes(taxi), shown.join(' | '));
    }
    // The first message's greeting, exact in all 3 languages; spoken as "Jes-tiny", shown unchanged
    for (const [l, want] of [['en-IN', 'Hello! Welcome to JesTiny Arrival Guide.'], ['hi-IN', 'नमस्ते! JesTiny Arrival Guide में आपका स्वागत है।'], ['te-IN', 'నమస్కారం! JesTiny Arrival Guide కి స్వాగతం.']]) {
      check('language', `[${l}] first-message greeting is exact`, say(l, 'greeting') === want, say(l, 'greeting'));
      check('language', `[${l}] greeting is spoken "Jes-tiny" (shown text unchanged)`, !/JesTiny/.test(spokenName(want, l)) && /Jes-tiny|जेस-टाइनी|జెస్-టైనీ/.test(spokenName(want, l)) && say(l, 'greeting') === want);
    }
    check('language', 'first message = greeting and line 2 (names the airport), no emergency line, then the usual first instructions on the next line', /g\.textContent = say\(lang, 'greeting'\); const ask = say\(lang, 'greetAsk'\); const q = [^;]+; q\.className = 'greetq'; q\.textContent = ' ' \+ \(state\.airport \? ask\.at\(pick\(data\.airports\[state\.airport\]\.name, lang\)\) : ask\.none\); g\.append\(q\);[\s\S]{0,80}\$\('reply'\)\.append\(g, document\.createTextNode\(app\.lastReply \? app\.lastReply\.text : say\(lang, 'hello'\)\)\)/.test(mainSrc2()));
    check('language', 'choosing an airport while the greeting shows keeps the greeting, so line 2 names the new airport', /else if \(greetShown && out\.state\.airport && out\.state\.airport !== before\.airport && out\.state\.mode === 'ask'\) app\.lastReply = \{ \.\.\.out\.reply, greet: true \};/.test(mainSrc2()));
    // Mic timing wired into the page
    {
      const m = mainSrc2();
      check('mic', 'silence never submits anything or opens the help card: it shows "Tap the mic to try again"', /if \(alts\) \{ app\.silentRounds = 0; submit\(bestAlternative\(alts\)\); return; \}[^\n]*\s*if \(info && info\.error\) return;[\s\S]{0,200}app\.silentRounds = \(app\.silentRounds \|\| 0\) \+ 1;\s*if \(auto && \$\('handsFree'\)\.checked && listenAgainAfterSilence\(app\.silentRounds\)\) \{ relisten\(400\); return; \}\s*showNotice\(ui\(app\.state\.lang\)\.micAgain\);/.test(m));
      for (const [l, want] of [['en-IN', 'Tap the mic to try again'], ['hi-IN', 'फिर से कोशिश करने के लिए माइक दबाइए'], ['te-IN', 'మళ్ళీ ప్రయత్నించడానికి మైక్ నొక్కండి']]) check('mic', `[${l}] "Tap the mic to try again" in the user's language`, ui(l).micAgain === want, ui(l).micAgain);
      check('mic', 'reading wait: hands-free listens again relistenDelayMs after the answer (read aloud, or no voice)', /relisten\(relistenDelayMs\(text, readAloud \? Date\.now\(\) - \(app\.shownAt \|\| 0\) : 0\)\)/.test(m) && /render\(\);\n  app\.shownAt = Date\.now\(\);/.test(m) && /afterSpeaking\(text, true\)/.test(m) && /afterSpeaking\(text, false\)/.test(m));
      check('mic', '2 silent rounds in a row: no more listening by itself until the person is back', /if \(\(app\.silentRounds \|\| 0\) >= MAX_SILENT_ROUNDS\) return;/.test(m) && /async function submit\(text, opts = \{\}\) \{\n  app\.silentRounds = 0;/.test(m));
      check('mic', 'no wait before the answer: what was heard is answered at once', /if \(alts\) \{ app\.silentRounds = 0; submit\(bestAlternative\(alts\)\); return; \}/.test(m) && !/ANSWER_WAIT_MS|answerTimer/.test(m));
      check('mic', 'any tap on the screen cancels the wait before the mic opens by itself', /addEventListener\('pointerdown', \(\) => clearTimeout\(relistenTimer\), true\)/.test(m));
    }
    // Emergency button: menu + three choices, in 3 languages
    for (const lang of ['en-IN', 'hi-IN', 'te-IN']) {
      const W = { 'en-IN': { ask: "Don't worry, you're not alone. Choose what happened, or go to the nearest airport staff.", btn: ['Baggage lost', 'Child lost', 'Other'], bag: /baggage desk in the baggage hall before you leave\. Keep your bag tag\./, child: /nearest airport staff or police right now\. Stay where you are\./ },
        'hi-IN': { ask: 'चिंता मत कीजिए, आप अकेले नहीं हैं। बताइए क्या हुआ, या पास के एयरपोर्ट स्टाफ के पास जाइए।', btn: ['सामान खो गया', 'बच्चा खो गया', 'कुछ और'], bag: /बैगेज हॉल.*बैग टैग/, child: /स्टाफ या पुलिस.*वहीं रहिए/ },
        'te-IN': { ask: 'కంగారు పడకండి, మీరు ఒంటరిగా లేరు. ఏమైందో ఎంచుకోండి, లేదా దగ్గరలోని విమానాశ్రయ సిబ్బంది దగ్గరికి వెళ్ళండి.', btn: ['లగేజ్ పోయింది', 'పిల్లలు తప్పిపోయారు', 'ఇంకేదైనా'], bag: /బ్యాగేజ్ హాల్.*బ్యాగ్ ట్యాగ్/, child: /సిబ్బందికి లేదా పోలీసులకు.*ఉన్న చోటే ఉండండి/ } }[lang];
      const base = { ...initialState(lang), airport: 'DXB', terminal: 'T3' };
      const m = emergencyMenu(base);
      check('emergency button', `[${lang}] tap → "Don't worry, you're not alone…" + 3 buttons`, m.reply.text === W.ask && m.state.expecting === 'emergmenu' && JSON.stringify(Object.values(say(lang, 'emergMenu').btn)) === JSON.stringify(W.btn), m.reply.text);
      const b = emergencyPick(m.state, 'baggage'), c = emergencyPick(m.state, 'child'), o = emergencyPick(m.state, 'other');
      check('emergency button', `[${lang}] Baggage lost → airline baggage desk, keep the bag tag`, W.bag.test(b.reply.text) && !b.reply.staff, b.reply.text);
      check('emergency button', `[${lang}] Child lost → staff or police now, stay where you are`, W.child.test(c.reply.text), c.reply.text);
      check('emergency button', `[${lang}] Other → staff card "I need help, please" (local language + English)`, o.reply.kind === 'staff' && o.reply.staff.intent === 'needhelp' && o.reply.staff.airport === 'DXB');
      const lines = staffLines('needhelp', 'ar', lang);
      check('emergency button', `[${lang}] "I need help, please" card at Dubai: Arabic + English`, lines.length === 2 && lines[0].text === 'أحتاج إلى مساعدة، من فضلك.' && lines[1].text === 'I need help, please.');
    }
    check('emergency button', '"I need help, please" in every staff-card language (Arabic, Thai, Hindi, Telugu, English)', ['ar', 'th', 'hi', 'te', 'en'].every((k) => staffLines('needhelp', k, 'en-IN')[0].text.length > 5));
    check('emergency button', 'typed or spoken emergencies ("my child is lost") keep the existing emergency card', handle({ ...initialState('en-IN'), airport: 'DXB' }, 'my child is lost', data, rates, {}).reply.topic === 'emergency');
    check('emergency button', 'tap handler and the three red buttons are wired', /\$\('emergBtn'\)\.onclick = \(\) => showLocal\(emergencyMenu\(app\.state\)\);/.test(mainSrc2()) && /b\.onclick = \(\) => showLocal\(emergencyPick\(app\.state, k\)\);/.test(mainSrc2()));
    // Staff won't help: info desk / other staff, the staff card, Emergency if unsafe; a running route keeps its step
    {
      const NH = { 'en-IN': { text: 'Sorry about that. Try the Information desk or another staff member in uniform. Show them your staff card so they understand quickly. If you feel unsafe, tap Emergency.', card: 'Show staff card',
          says: ['staff not helping', 'they not help me', 'nobody is helping', 'staff ignored me', 'staff wont help'] },
        'hi-IN': { text: 'इसके लिए माफ़ कीजिए। इन्फ़ॉर्मेशन डेस्क पर या यूनिफ़ॉर्म में किसी दूसरे स्टाफ से पूछिए। उन्हें अपना स्टाफ कार्ड दिखाइए ताकि वे जल्दी समझ सकें। अगर आपको असुरक्षित लगे, तो इमरजेंसी दबाइए।', card: 'स्टाफ कार्ड दिखाइए',
          says: ['koi madad nahi kar raha', 'कोई मदद नहीं कर रहा', 'स्टाफ मदद नहीं कर रहा'] },
        'te-IN': { text: 'అలా జరిగినందుకు క్షమించండి. ఇన్ఫర్మేషన్ డెస్క్‌లో గానీ, యూనిఫామ్‌లో ఉన్న వేరే సిబ్బందిని గానీ అడగండి. వాళ్ళకు త్వరగా అర్థమయ్యేలా మీ స్టాఫ్ కార్డ్ చూపించండి. మీకు సురక్షితంగా అనిపించకపోతే, ఎమర్జెన్సీ నొక్కండి.', card: 'స్టాఫ్ కార్డ్ చూపించండి',
          says: ['evaru help cheyyatledu', 'ఎవరూ సహాయం చేయట్లేదు', 'ఎవరూ హెల్ప్ చేయట్లేదు'] } };
      for (const [lang, W] of Object.entries(NH)) {
        check('staff not helping', `[${lang}] reply text and the two buttons (Show staff card, Emergency)`, say(lang, 'staffNoHelp').text === W.text && say(lang, 'staffNoHelp').card === W.card && /add\(say\(state\.lang, 'staffNoHelp'\)\.card, 'staff card', true\);\s*add\(L\.emergencyBtn, 'emergency', 'danger'\);/.test(mainSrc2()));
        for (const q of W.says) {
          const base = { ...initialState(lang), airport: 'DXB', terminal: 'T3' };
          const r = handle(base, q, data, rates, {});
          check('staff not helping', `[${lang}] "${q}" → the staff-not-helping reply, staff card + Emergency buttons`, r.reply.topic === 'staffnohelp' && r.reply.text === W.text && r.state.expecting === 'nohelpchoice', r.reply.topic + ' ' + r.reply.text);
        }
        // Mid-route: same step after the reply, and Next carries on from it
        let st = { ...initialState(lang), airport: 'DXB', terminal: 'T3' };
        for (const q of ['taxi', 'yes', 'next', 'next']) st = handle(st, q, data, rates, {}).state;
        const step = st.step, mode = st.mode;
        const r = handle(st, W.says[0], data, rates, {});
        const after = handle(r.state, 'next', data, rates, {}).state;
        check('staff not helping', `[${lang}] during a route: reply, route stays at the same step, Next goes on`, mode === 'route' && r.reply.topic === 'staffnohelp' && r.state.mode === 'route' && r.state.step === step && after.step === step + 1, `${mode} ${step} → ${r.state.mode} ${r.state.step} → ${after.step}`);
        // Tapping the buttons: staff card opens; Emergency is the emergency card
        const card = handle(r.state, 'staff card', data, rates, {});
        check('staff not helping', `[${lang}] Show staff card → the staff card`, !!card.reply.staff, card.reply.kind);
        check('staff not helping', `[${lang}] Emergency → the emergency reply`, handle(r.state, 'emergency', data, rates, {}).reply.topic === 'emergency');
      }
      check('staff not helping', 'emergencies still win: "staff not helping, my child is lost" → emergency', handle({ ...initialState('en-IN'), airport: 'DXB' }, 'staff not helping my child is lost', data, rates, {}).reply.topic === 'emergency');
      check('staff not helping', '"nobody is helping, I feel unsafe" → the unsafe reply, not this one', handle({ ...initialState('en-IN'), airport: 'DXB' }, 'nobody is helping, I feel unsafe', data, rates, {}).reply.topic !== 'staffnohelp');
      check('staff not helping', 'about the guide itself stays the rude reply ("you are useless", "मदद नहीं कर रहा")', ['you are useless', 'मदद नहीं कर रहा'].every((q) => handle({ ...initialState('en-IN'), airport: 'DXB' }, q, data, rates, {}).reply.topic === 'rude'));
      check('staff not helping', '"nobody is here" stays the no-staff reply', handle({ ...initialState('en-IN'), airport: 'DXB' }, 'nobody is here', data, rates, {}).reply.topic === 'nostaff');
      const css2 = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
      check('staff not helping', 'one red Emergency: the bottom one is hidden (space kept) when the answer has its own', /if \(text === 'emergency'\) b\.dataset\.emergency = '1';/.test(mainSrc2()) && /\$\('emergBtn'\)\.classList\.toggle\('in-answer', !!box\.querySelector\('\[data-emergency\]'\)\);/.test(mainSrc2()) && /\.emerg-btn\.in-answer \{ visibility: hidden; \}/.test(css2));
    }
    // "Not found" / "can't find": in a route = the Can't find it button; no route = "What can't you find?" + 3 buttons
    {
      const CW = { 'en-IN': { ask: "What can't you find?", btn: ['Money exchange', 'SIM card', 'Taxi'], says: ['not found', "can't find", 'cant find it'] },
        'hi-IN': { ask: 'आपको क्या नहीं मिल रहा?', btn: ['मनी एक्सचेंज', 'सिम कार्ड', 'टैक्सी'], says: ['nahi mila', 'नहीं मिला'] },
        'te-IN': { ask: 'మీకు ఏం దొరకలేదు?', btn: ['మనీ ఎక్స్ఛేంజ్', 'సిమ్ కార్డ్', 'టాక్సీ'], says: ['dorakaledu', 'దొరకలేదు'] } };
      for (const [lang, W] of Object.entries(CW)) {
        check('not found', `[${lang}] question and buttons: Money exchange / SIM card / Taxi`, say(lang, 'cantWhat').ask === W.ask && JSON.stringify(Object.values(say(lang, 'cantWhat').btn)) === JSON.stringify(W.btn));
        const base = { ...initialState(lang), airport: 'DXB', terminal: 'T3' };
        let st = base; for (const q of ['taxi', 'yes', 'next']) st = handle(st, q, data, rates, {}).state;
        const button = handle(st, "can't find", data, rates, {});
        for (const q of W.says) {
          const r = handle(base, q, data, rates, {});
          check('not found', `[${lang}] "${q}" with no route → "${W.ask}"`, r.reply.text === W.ask && r.state.expecting === 'cantchoice', r.reply.text);
          const inRoute = handle(st, q, data, rates, {});
          check('not found', `[${lang}] "${q}" during a route → same as the Can't find it button, same step`, inRoute.reply.kind === 'fallback' && inRoute.reply.text === button.reply.text && inRoute.state.step === st.step && inRoute.state.mode === 'route', inRoute.reply.kind);
        }
        const r = handle(base, W.says[0], data, rates, {});
        for (const [q, dest] of [['change money', 'exchange'], ['sim card', 'sim'], ['taxi', 'taxi']]) {
          const next = handle(r.state, q, data, rates, {});
          check('not found', `[${lang}] then ${dest} → that route (asks to confirm the place)`, next.state.dest === dest && next.reply.kind === 'confirm', next.reply.kind + ' ' + next.state.dest);
        }
      }
      check('not found', 'buttons wired: Money exchange / SIM card / Taxi submit change money / sim card / taxi', /state\.expecting === 'cantchoice'\) \{[\s\S]{0,160}add\(B\.exchange, 'change money'\);\s*add\(B\.sim, 'sim card'\);\s*add\(B\.taxi, 'taxi'\);/.test(mainSrc2()));
      check('not found', '"my bag not found" stays the lost-bag answer', handle({ ...initialState('en-IN'), airport: 'DXB', terminal: 'T3' }, 'my bag not found', data, rates, {}).reply.topic !== 'cantwhat');
    }
    // Offline warning only when offline; "Speak slower"
    {
      const m = mainSrc2(), css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
      for (const [l, want] of [['en-IN', "You're offline. Saved trip still works; voice and live rates need internet."], ['hi-IN', 'आप ऑफ़लाइन हैं। सेव की गई ट्रिप चलेगी; आवाज़ और लाइव रेट के लिए इंटरनेट चाहिए।'], ['te-IN', 'మీరు ఆఫ్‌లైన్‌లో ఉన్నారు. సేవ్ చేసిన ట్రిప్ పనిచేస్తుంది; వాయిస్ మరియు లైవ్ రేట్లకు ఇంటర్నెట్ కావాలి.']]) check('offline', `[${l}] offline banner text`, ui(l).offlineBanner === want, ui(l).offlineBanner);
      check('offline', 'no always-visible offline line: the banner shows only when navigator.onLine is false', /b\.hidden = !\(on && navigator\.onLine === false\);/.test(m) && /id="offlineBanner" role="status" hidden>/.test(readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')));
      check('offline', 'page opens offline: banner shown', /if \(navigator\.onLine === false\) showOfflineBanner\(true\);/.test(m));
      check('offline', '"offline" event: banner + warning', /addEventListener\('offline', \(\) => voiceOffline\(\)\)/.test(m));
      check('offline', '"online" event: banner hides by itself', /addEventListener\('online', \(\) => \{\s*showOfflineBanner\(false\);/.test(m));
      check('offline', 'a speech-service error while online never shows the offline banner', /if \(navigator\.onLine !== false\) \{ showOfflineBanner\(false\); showNotice\(ui\(app\.state\.lang\)\.micAgain\); return; \}/.test(m));
      check('offline', 'mic tapped offline: same banner, the type box opens and the notice says to use the buttons (every tap)', /if \(navigator\.onLine === false\) \{ voiceOffline\(\); return; \}/.test(m) && /openTypePanel\(false\);[^\n]*\n  const msg = say\(app\.state\.lang, 'voiceNeedsNet'\);\n  showNotice\(msg\);[^\n]*\n  if \(offlineWarned\) return;/.test(m));
      check('offline', 'banner sits at the top of the screen, clear contrast', /\.offline-banner \{ position: fixed; top: 0;/.test(css));
      check('slower', 'ON = rate 0.7 of normal, OFF = normal (browser voice and natural voice)', /const SLOWER_RATE = 0\.7;/.test(m) && /return base \* \(\$\('slower'\)\.checked \? SLOWER_RATE : 1\);/.test(m) && /u\.rate = speechRate\(/.test(m) && /playbackRate = speechRate\(1\)/.test(m) && !/0\.75/.test(m));
      check('slower', 'remembered: saved on change, restored on load', /store\.set\('slower', e\.target\.checked \? '1' : '0'\)/.test(m) && /\$\('slower'\)\.checked = store\.get\('slower'\) === '1';/.test(m));
      check('slower', 'switch visibly changes: off dark with grey knob left, on lavender with black knob right; aria-checked follows', /input\[type="checkbox"\] \{ background: #2b2b36; border: 2px solid #9a9aa8;/.test(css) && /input\[type="checkbox"\]:checked \{ background: #c9b8ff;/.test(css) && /setAttribute\('aria-checked', String\(e\.target\.checked\)\)/.test(m));
      check('slower', 'switching while the guide talks: the answer is read again at the new speed', /if \(app\.status === 'speaking' && app\.lastReply\) speak\(app\.lastReply\.text, app\.state\.lang\);/.test(m));
    }
    // Airport dropdown, change question, Previous chat line and footer
    { const m = mainSrc2(), html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
      check('ux', 'one airport dropdown at the top of the answer box; old picker and search box gone',
        /<section class="card talk"[^>]*>\s*<!--[^>]*-->\s*<div class="ap-drop" id="apDrop">\s*<button type="button" class="ap-bar" id="apBtn" aria-haspopup="listbox" aria-expanded="false" aria-controls="apListbox">[\s\S]*?<ul class="ap-listbox" id="apListbox" role="listbox" hidden><\/ul>/.test(html) && !/<select/.test(html) && !/apSearch|apPicker|Change airport/.test(html) && !/apSearch|apPicker/.test(m));
      check('ux', 'choosing an airport = saying its name; same airport does nothing; mid-task asks first',
        /const switchAirport = \(code\) => submit\(app\.data\.airports\[code\]\.name\.en, \{ keepLang: true \}\)/.test(m) && /if \(!code \|\| code === s\.airport\) return;/.test(m) &&
        /if \(s\.airport && \['route', 'confirm', 'lost', 'tips'\]\.includes\(s\.mode\)\) \{[^\n]*\n\s*apPending = code;/.test(m) && /\$\('apNo'\)\.onclick = \(\) => \{ \$\('apConfirm'\)\.hidden = true; apPending = null;/.test(m));
      check('ux', 'in-app airport list: options with roles, current one marked, keyboard and tap-outside close', /li\.setAttribute\('role', 'option'\)/.test(m) && /li\.setAttribute\('aria-selected', String\(code === state\.airport\)\)/.test(m) &&
        /e\.key === 'ArrowDown'/.test(m) && /e\.key === 'Escape'/.test(m) && /!\$\('apDrop'\)\.contains\(e\.target\)\) apOpen\(false\)/.test(m) && /\$\('apBtn'\)\.onclick = \(\) => apOpen\(\$\('apListbox'\)\.hidden\)/.test(m));
    { const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
      const cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
      for (const [what, fg, bg] of [['bar', '#3f2496', '#ece6fb'], ['row', '#3f2496', '#f5f1fe'], ['tapped row', '#ffffff', '#5b3fb8']]) check('ux', `airport list ${what} meets AA contrast`, cr(fg, bg) >= 4.5, cr(fg, bg).toFixed(2)); }
      { const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
        const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
        const cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
        check('ux', 'bottom bar background near-black, its text white (AA)', /\.dock \{ background: #16131f;/.test(css) && /\.dock-toggles, \.dock \.mic-status \{ color: #fff; \}/.test(css) && cr('#ffffff', '#16131f') >= 4.5);
        check('ux', 'wide screens (900 px+): wider centred app, side bar on the app edge, dock same width; phone untouched',
          /@media \(min-width: 900px\) \{[\s\S]*?--app-w: 960px;[\s\S]*?\.dock \{ max-width: var\(--app-w\);[\s\S]*?\.rail, \.rail\.collapsed \{ right: max\(4px, calc\(50vw - var\(--app-w\) \/ 2 \+ 4px\)\); \}/.test(css)); }
      { const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
        check('ux', 'listening: ear with pulsing waves shows only while listening (still under reduce motion)', /<svg class="ear" id="micEar"[^>]*aria-hidden="true" hidden>/.test(html) && /\$\('micEar'\)\.toggleAttribute\('hidden', s !== 'listening'\);/.test(m) && /@keyframes earwave/.test(css) && /prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{ animation: none !important;/.test(css));
        check('ux', 'glass only where blur is supported; solid colours otherwise; none on the answer text', /@supports \(\(backdrop-filter: blur\(1px\)\) or \(-webkit-backdrop-filter: blur\(1px\)\)\) \{[\s\S]*?\.dock \{ background: rgba\(22, 19, 31, \.66\)[\s\S]*?\.mic \{[\s\S]*?\.ap-bar \{/.test(css) && !/\.(reply|step|steps)[^{]*\{[^}]*backdrop-filter/.test(css));
        // Worst case for glass: the page behind is white. Blend and check AA.
        const mix = (fg, a, bg = [255, 255, 255]) => '#' + fg.map((c, i) => Math.round(c * a + bg[i] * (1 - a)).toString(16).padStart(2, '0')).join('');
        const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
        const cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
        for (const [what, fg, bg, al] of [['bottom bar text', '#ffffff', [22, 19, 31], .66], ['airport bar text', '#3f2496', [236, 230, 251], .62]])
          check('ux', `glass ${what} keeps AA contrast`, cr(fg, mix(bg, al)) >= 4.5, cr(fg, mix(bg, al)).toFixed(2));
        check('ux', 'glass mic icon keeps AA for graphics (3:1)', cr('#ffffff', mix([91, 63, 184], .78)) >= 3, cr('#ffffff', mix([91, 63, 184], .78)).toFixed(2)); }
        { const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }; const cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
        for (const [n, fg, bg, min] of [['primary: white on black', '#ffffff', '#111111', 4.5], ['primary hover: white on dark grey', '#ffffff', '#333333', 4.5], ['secondary: dark text on lavender', '#0b1220', '#e9e2ff', 4.5], ['open side-bar icon: dark on lavender', '#0b1220', '#c9b8ff', 3], ['mic: white icon on black', '#ffffff', '#111111', 3], ['mic ring stands out from the dark bar', '#c9b8ff', '#16131f', 3], ['Emergency: white on red', '#ffffff', '#b91c1c', 4.5], ['Save: white on black', '#ffffff', '#111111', 4.5]]) check('ux', 'colours AA: ' + n, cr(fg, bg) >= min, cr(fg, bg).toFixed(2));
        check('ux', 'buttons easier to tap: at least 52 px tall, side-bar icons 48 px, Repeat/Next 58 px', /\.btn, \.chip, \.choices button, \.try, \.staff-btn, \.more-tips, \.clear-chat, \.cant \{ min-height: 52px;/.test(readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8')) && /\.rail-btn \{ width: 48px; height: 48px; \}/.test(readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8')) && /\.side \{ min-height: 58px;/.test(readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8')));
        check('ux', 'mic is the biggest button: 168 x 76, black with a lavender ring', /\.dock \.mic \{ width: 168px; height: 76px; background: var\(--brand\)/.test(readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8')) && /--brand: #111111/.test(readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8'))); }
      { const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
        const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
        const cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
        check('ux', 'header box: full app width like the bottom bar, compact on phones, larger from 900 px',
          /\.top \{ margin: -16px calc\(-16px - var\(--rail-w\)\) 0 -16px;[^}]*background: #e4dcfb;/.test(css) && /\.top h1 \{ font-size: 22px;/.test(css) && /@media \(min-width: 900px\) \{\s*\.top \{ padding: 16px 20px; \}[\s\S]*?\.top h1 \{ font-size: 34px; \}/.test(css));
        check('ux', 'header stays at the top while scrolling, below the side bar and panels', /\.top \{ position: sticky; top: 0; z-index: 4; \}/.test(css) && /html \{ scroll-padding-top: 80px; \}/.test(css));
        { const glass = css.slice(css.lastIndexOf('/* Glass side bar'));
          const mix = (fg, al, bg = [255, 255, 255]) => '#' + fg.map((c, i) => Math.round(c * al + bg[i] * (1 - al)).toString(16).padStart(2, '0')).join('');
          check('ux', 'glass side bar, purple glass buttons (open one saffron) and airport bar, only where blur works',
            /@supports \(\(backdrop-filter: blur\(1px\)\)[^{]*\{\s*\.rail \{ background: rgba\(255, 255, 255, \.6\);/.test(glass) && /\.rail-btn, \.rail-ask \{ background: rgba\(91, 63, 184, \.8\);/.test(glass) && /\.rail-btn\[aria-expanded="true"\] \{ background: #ff9933;/.test(glass) && /\.ap-bar \{ background: rgba\(236, 230, 251, \.55\);/.test(glass));
          check('ux', 'glass side-bar labels keep AA on a white background behind', cr('#ffffff', mix([91, 63, 184], .8)) >= 4.5, cr('#ffffff', mix([91, 63, 184], .8)).toFixed(2));
          check('ux', 'glass airport bar text keeps AA', cr('#3f2496', mix([236, 230, 251], .55)) >= 4.5); }
        for (const l of ['en-IN', 'hi-IN', 'te-IN']) check('ux', `[${l}] Privacy: speech service needs internet; text may go to an AI service; not saved`, ui(l).info.privacy.items[1].length > 20 && /AI/.test(ui(l).info.privacy.items[2]));
        for (const l of ['en-IN', 'hi-IN', 'te-IN']) {
          check('ux', `[${l}] no emergency line under the greeting (the Emergency button is beside Can't find it)`, !/say\(lang, 'tagline'\)/.test(mainSrc2()));
          check('ux', `[${l}] line 2 of the greeting names the airport, or asks for it`, say(l, 'greetAsk').at('London Heathrow') === { 'en-IN': 'What do you need at London Heathrow?', 'hi-IN': 'London Heathrow में आपको क्या चाहिए?', 'te-IN': 'London Heathrow లో మీకు ఏమి కావాలి?' }[l] && say(l, 'greetAsk').none === { 'en-IN': 'Which airport are you at, and what do you need?', 'hi-IN': 'आप किस एयरपोर्ट पर हैं, और आपको क्या चाहिए?', 'te-IN': 'మీరు ఏ విమానాశ్రయంలో ఉన్నారు, మీకు ఏమి కావాలి?' }[l], say(l, 'greetAsk').none);
          const w = ui(l).info.what;
          check('ux', `[${l}] "What is this?" panel: 7 points, Built on JesTiny Guide link`, !!ui(l).whatIs && w.items.length === 7 && w.more[1] === 'jestinyguide.com' && w.more[2] === 'JesTiny Guide' && w.items.some((t) => /5/.test(t)));
        }
        { const page = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
          check('ux', '"What is this?" is the first footer link and opens the in-app panel', /<nav class="foot-links">\s*<button type="button" class="link-btn" id="whatBtn" data-info="what"/.test(page));
          check('ux', 'footer links are at least 44 px tall to tap, larger text', /\.foot-links a, \.foot-links \.link-btn \{ display: inline-flex; align-items: center; min-height: 44px;/.test(css) && /\.foot-links \{ gap: 2px 18px; font-size: 16px;/.test(css)); }
        check('ux', 'header text keeps AA on the lavender box', cr('#4a2fa3', '#e4dcfb') >= 4.5 && cr('#3b2a85', '#e4dcfb') >= 4.5, cr('#3b2a85', '#e4dcfb').toFixed(2)); }
      check('ux', 'every airport change leaves a line in Previous chat', /if \(out\.state\.airport && out\.state\.airport !== before\.airport\)[\s\S]{0,200}airportChanged/.test(m));
      check('ux', 'footer order: Built on JesTiny Guide, Terms, Privacy, About the data; panels in-app (no redirect)',
        /id="siteLink" href="https:\/\/jestinyguide\.com" target="_blank" rel="noopener"[\s\S]*?id="termsBtn" data-info="terms"[\s\S]*?id="privacyBtn" data-info="privacy"[\s\S]*?id="aboutDataBtn" data-info="about"/.test(html) && /<section class="info-panel" id="infoPanel" role="dialog"/.test(html) && /id="infoClose"/.test(html));
      for (const l of ['en-IN', 'hi-IN', 'te-IN']) {
        const I = ui(l).info;
        check('ux', `[${l}] footer panels: Privacy and Terms end with the full-page links (new tab)`, I.privacy.more[1] === 'jestinyguide.com/privacy.html' && I.terms.more[1] === 'jestinyguide.com/terms.html' && I.privacy.items.length >= 5 && I.terms.items.length === 3 && I.about.items.length === 4);
        check('ux', `[${l}] About the data: 30-minute rate refresh and the data date`, I.about.items.some((t) => t.includes('30')) && /2026/.test(ui(l).dataUpdated('2026-11-29a')));
      }
      { const all = JSON.stringify(['en-IN', 'hi-IN', 'te-IN'].map((l) => ui(l).info));
        check('ux', 'footer panels never name sources, tools or providers', !/(openai|anthropic|claude|google|gpt|gemini|vercel|exchangerate|\bapi\b|\.com\/(?!privacy|terms))/i.test(all.replace(/jestinyguide\.com\/(privacy|terms)\.html/g, ''))); }
      for (const l of ['en-IN', 'hi-IN', 'te-IN']) {
        const L = ui(l);
        check('ux', `[${l}] dropdown, question, history line and footer labels`, ['selectAirport', 'privacy', 'terms', 'aboutData', 'closeInfo'].every((k) => L[k] && L[k].length > 3) &&
          L.changeAirportAsk('X').includes('X') && L.airportChanged('Dubai', 'DXB').includes('Dubai') && L.airportChanged('Dubai', 'DXB').includes('(DXB)'));
        let st = handle(initialState(l), 'dubai terminal 3', data, rates, { keepLang: true }).state;
        st = handle(st, 'change money', data, rates, { keepLang: true }).state;
        const o = handle(st, data.airports.LHR.name.en, data, rates, { keepLang: true });
        check('ux', `[${l}] Yes switches airport like the existing change (asks for the terminal)`, o.state.airport === 'LHR' && !o.state.terminal && o.state.lang === l);
      }
      check('ux', 'English airport question reads as given', ui('en-IN').changeAirportAsk('Dubai') === 'Do you want to change the airport to Dubai?' && ui('en-IN').airportChanged('Dubai', 'DXB') === 'Airport changed to Dubai (DXB)' && ui('en-IN').selectAirport === 'Select the airport');
    }
    // Previous chat: Start over keeps it; up to 30 earlier lines; only Clear chat empties it
    { let h = [];
      for (let i = 0; i < 50; i++) h = addToHistory(h, { you: 'q' + i, guide: 'a' + i });
      check('ux', 'Previous chat keeps 30 earlier lines (oldest drop off)', HISTORY_EARLIER === 30 && h.length === 31 && h[0].you === 'q19' && h[30].you === 'q49');
      const m = mainSrc2();
      const after = addToHistory(h, { you: 'start over', guide: 'Starting fresh.' });
      check('ux', 'Start over keeps Previous chat (no clearing on restart)', !/command === 'restart'\) app\.history = \[\]/.test(m) && /app\.history = addToHistory\(app\.history, \{ you: text/.test(m) && after.length === 31 && after[29].you === 'q49');
      check('ux', 'Clear chat empties Previous chat (only the answer on screen stays)', clearHistory(h).length === 1 && clearHistory(h)[0].you === 'q49' && /app\.history = clearHistory\(app\.history\)/.test(m));
      check('ux', 'after Start over the greeting shows again', /command === 'restart'\) app\.lastReply = \{ \.\.\.out\.reply, greet: true \}/.test(m) && /!app\.lastReply\.greet/.test(m));
      for (const [l, want] of [['en-IN', 'Start again? Your airport and route will reset; your previous chat stays.'], ['hi-IN', 'पिछली बातचीत रहेगी'], ['te-IN', 'మునుపటి చాట్ అలాగే ఉంటుంది']])
        check('ux', `[${l}] Start over asks with the new text`, ui(l).restartAsk.includes(want), ui(l).restartAsk);
    }
    // Unclear short sentences: ask with two buttons (in the chosen language); clear ones and emergencies are answered straight away
    const atDelhi = (lang) => { let st = { ...initialState(), lang }; st = handle(st, 'delhi terminal 3', data, rates, { keepLang: true }).state; return { ...st, expecting: null }; };
    const ask = { cardchoice: 'cardAsk', taxichoice: 'taxiAsk', changechoice: 'changeAsk' };
    for (const [lang, t, want] of [['en-IN', 'card', 'cardchoice'], ['hi-IN', 'कार्ड', 'cardchoice'], ['te-IN', 'కార్డ్', 'cardchoice'],
      ['en-IN', 'taxi driver', 'taxichoice'], ['en-IN', 'taxi problem', 'taxichoice'], ['en-IN', 'taxi fare', 'taxichoice'], ['hi-IN', 'टैक्सी ड्राइवर', 'taxichoice'],
      ['hi-IN', 'टैक्सी की समस्या', 'taxichoice'], ['te-IN', 'టాక్సీ డ్రైవర్', 'taxichoice'], ['te-IN', 'టాక్సీ సమస్య', 'taxichoice'],
      ['en-IN', 'change', 'changechoice'], ['en-IN', 'exchange', 'changechoice'], ['hi-IN', 'बदलना है', 'changechoice'], ['hi-IN', 'एक्सचेंज', 'changechoice'],
      ['te-IN', 'మార్చాలి', 'changechoice'], ['te-IN', 'ఎక్స్చేంజ్', 'changechoice']]) {
      const o = handle(atDelhi(lang), t, data, rates, { keepLang: true });
      check('language', `[${lang}] unclear "${t}" asks with two buttons`, o.state.expecting === want && o.reply.text === say(lang, ask[want]), o.reply.text.slice(0, 60));
    }
    for (const [lang, t] of [['en-IN', 'I need a taxi'], ['en-IN', 'show staff card'], ['en-IN', 'I have a forex card'], ['en-IN', 'change 100 dollars'],
      ['en-IN', 'change money'], ['en-IN', 'taxi'], ['en-IN', 'my child is lost'], ['hi-IN', 'मेरा बच्चा खो गया'], ['te-IN', 'మా పిల్లాడు తప్పిపోయాడు'],
      ['hi-IN', 'मुझे टैक्सी चाहिए'], ['te-IN', 'స్టాఫ్ కార్డ్ చూపించు'], ['te-IN', 'డబ్బు మార్చాలి']]) {
      const o = handle(atDelhi(lang), t, data, rates, { keepLang: true });
      check('language', `[${lang}] clear "${t}" is answered with no extra question`, !['cardchoice', 'taxichoice', 'changechoice'].includes(o.state.expecting) && o.reply.topic !== 'clarify', o.reply.text.slice(0, 60));
    }
    { // The buttons carry on: Card tips, Taxi help, Staff card, Yes change money
      const go = (t, b) => { const st = handle(atDelhi('en-IN'), t, data, rates, { keepLang: true }).state; return handle(st, b, data, rates, { keepLang: true }); };
      check('language', 'Card tips button gives the card tips', /^Card tips/.test(go('card', 'card tips').reply.text));
      check('language', 'Staff card button opens the staff card', go('card', 'staff card').reply.kind === 'staff');
      check('language', 'Taxi help button gives the taxi tips', /taxi/i.test(go('taxi driver', 'taxi help').reply.text) && go('taxi driver', 'taxi help').state.expecting !== 'taxichoice');
      { let st = { ...initialState(), lang: 'en-IN' }; st = handle(st, 'delhi terminal 3', data, rates).state;
        check('language', 'after "What do you need first?", "exchange" is a clear answer (no extra question)', handle(st, 'exchange', data, rates).state.expecting !== 'changechoice'); }
      check('language', 'Yes, change money starts the exchange route', go('change', 'change money').state.dest === 'exchange');
    }
    const ph = spokenInOtherScript('క్యా యహా రూపీ బదల్ సక్తే హై');
    check('language', 'phone sentence read as Hinglish words', ph && ph.lang === 'hi-IN' && /kya .*badal sakte hai/.test(ph.text), ph && ph.text);
    // The phone bug, end to end: Hindi chosen at Dubai T3 mid-route, the mic writes Hindi in Telugu letters
    let s = { ...initialState('hi-IN') };
    for (const t of ['dubai terminal 3 paise badalne hai', 'haan']) s = handle(s, t, data, rates, {}).state;
    const o = handle(s, 'క్యా యహా రూపీ బదల్ సక్తే హై', data, rates, {});
    check('language', 'phone bug: answered in Hindi (rupees at Dubai T3), route kept', o.state.lang === 'hi-IN' && /रुपये/.test(o.reply.text) && o.state.mode === 'route', o.reply.kind + ' ' + o.state.lang);
    const n = handle(o.state, 'next', data, rates, {});
    check('language', 'phone bug: "next" then goes to step 2 in Hindi', /2/.test(n.reply.text) && n.state.lang === 'hi-IN', n.reply.text.slice(0, 40));
    // Telugu mic hearing Telugu stays Telugu; a language button tap discards half-heard speech
    const t2 = handle({ ...initialState('te-IN') }, 'నాకు taxi కావాలి', data, rates, {});
    check('language', 'mixed "నాకు taxi కావాలి" replies in Telugu', t2.state.lang === 'te-IN');
    const mainSrc = readFileSync(new URL('../public/main.js', import.meta.url), 'utf8');
    check('language', 'language button throws away half-heard speech (no switch back)', /stopSpeaking\(\); muteMic\(\);/.test(mainSrc));
  }

  // First load: a sentence sent before the airport data is ready waits, then gets answered
  {
    const gate = createReadyGate();
    let st = initialState('en-IN'), loaded = null;
    const replies = [];
    const turn = async (text) => { const o = handle(st, text, loaded, rates, {}); st = o.state; replies.push(o.reply); };
    const ranEarly = gate.run(turn, 'Dubai terminal 3 change money');
    gate.run(turn, 'yes');
    check('first load', 'sentences sent before the data is ready are kept, not run (no error)', !ranEarly && gate.waiting === 2 && replies.length === 0);
    loaded = data;                          // the data arrives
    await gate.open();
    check('first load', 'kept sentences answered in order once ready', replies.length === 2 && replies[0].kind === 'confirm' && replies[1].kind === 'step' && st.airport === 'DXB' && st.terminal === 'T3', replies.map((r) => r.kind).join(','));
    check('first load', 'after that, sentences run straight away', gate.run(turn, 'next') === true && replies.length === 3);
    // A spoken Telugu sentence kept while loading is answered in Telugu
    const g2 = createReadyGate(); let s2 = initialState('en-IN'); let r2 = null;
    g2.run((t) => { const o = handle(s2, t, data, rates, {}); s2 = o.state; r2 = o; }, 'నాకు taxi కావాలి');
    await g2.open();
    check('first load', 'spoken sentence kept while loading is answered in its language', r2 && s2.lang === 'te-IN');
    // A turn that throws doesn't stop the rest
    const g3 = createReadyGate(); const seen = [];
    g3.run(() => { throw new Error('x'); }); g3.run((t) => seen.push(t), 'ok');
    await g3.open();
    check('first load', 'one failed turn does not lose the next', seen[0] === 'ok');
    for (const l of ['en-IN', 'hi-IN', 'te-IN']) {
      const L = ui(l);
      check('first load', `[${l}] "Getting ready…", load failed and Retry labels`, [L.gettingReady, L.loadFailed, L.retry].every((x) => typeof x === 'string' && x.length > 1));
    }
    const mainSrc = readFileSync(new URL('../public/main.js', import.meta.url), 'utf8');
    check('first load', 'the page keeps sentences until ready, marks ready only after all data is in, and offers Retry',
      /if \(!gate\.ready\) \{\s*gate\.run\(submit/.test(mainSrc) && mainSrc.indexOf('app.data = data;') > mainSrc.indexOf('app.rates = saved') && /L\.retry/.test(mainSrc));
    check('first load', 'the waiting code is saved for offline', assets.includes('/js/ready.js'));
  }

  // UX polish: new labels in all three languages; every element main.js uses exists on the page; install name
  {
    for (const l of ['en-IN', 'hi-IN', 'te-IN']) {
      const L = ui(l);
      check('ux', `[${l}] Start over confirm, Previous chat, mic label, "Something else", INR advice`,
        [L.restartAsk, L.previousChat, L.micLabel, L.emergChoice.other, L.inrAdvice, L.yes, L.no].every((x) => typeof x === 'string' && x.length > 1));
      check('ux', `[${l}] INR card label is short (❔ "Not confirmed yet", no advice in it)`, !inrShortLabel(data.inr, 'unconfirmed', l).text.includes(':') && inrShortLabel(data.inr, 'unconfirmed', l).text.length < 25, inrShortLabel(data.inr, 'unconfirmed', l).text);
    }
    const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
    const main = readFileSync(new URL('../public/main.js', import.meta.url), 'utf8');
    const ids = [...new Set([...main.matchAll(/\$\('([A-Za-z0-9]+)'\)/g)].map((m) => m[1]))];
    const missing = ids.filter((id) => !html.includes(`id="${id}"`));
    check('ux', `every element the page script uses exists (${ids.length})`, missing.length === 0, missing.join(', '));
    const type = html.indexOf('id="typeForm"'), cant = html.indexOf('id="staffBtn"'), status = html.indexOf('id="micStatus"'), mic = html.indexOf('id="micBtn"');
    check('ux', 'type box opens in a panel (not fixed in the bottom area); mic label above the mic', type > 0 && type < cant && status < mic && /id="typePanel"[^>]*hidden/.test(html));
    // UX round 2
    check('ux', 'Save for my trip appears once, under the answer beside Previous chat', (html.match(/id="saveBtn"/g) || []).length === 1 && /id="prevChatBtn"[\s\S]{0,120}id="saveBtn"/.test(html));
    // UX round 3
    const talk = html.slice(html.indexOf('class="card talk"'), html.indexOf('</section>', html.indexOf('class="card talk"')));
    check('ux', 'speaker button sits inside the answer box', talk.includes('id="speakBtn"') && talk.includes('id="reply"'));
    const dock = html.slice(html.indexOf('<div class="dock">'), html.indexOf('</div>', html.indexOf('class="dock-top"')));
    check('ux', 'Can\'t find it and a red Emergency (same row, same size) inside the answer box beside the speaker; Ask staff alone at the bottom',
      /<div class="help-row"><button type="button" class="cant" id="cantBtn"><\/button><button type="button" class="cant emerg-btn" id="emergBtn"><\/button><\/div>\s*<button type="button" class="speak-btn" id="speakBtn">/.test(talk) && !/id="qEmergency"/.test(html) && /\.card\.talk \.help-row \.cant \{ position: static; flex: 1 1 0;/.test(readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8')) && /\.emerg-btn \{ background: #b91c1c;/.test(readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8')) && !dock.includes('id="cantBtn"') && dock.includes('id="staffBtn"') && (html.match(/id="cantBtn"/g) || []).length === 1);
    check('ux', 'top row in flag order: Traps (saffron), Money tips (white), Start over (green)',
      html.indexOf('id="trapsBtn"') < html.indexOf('id="tipsBtn"') && html.indexOf('id="tipsBtn"') < html.indexOf('id="restartBtn"') && /class="btn traps-btn" id="trapsBtn"/.test(html) && /class="btn restart-btn" id="restartBtn"/.test(html));
    check('ux', '"Hands-free · please speak slowly" sits at the top of the answer box (under the airport dropdown)', /<section class="card talk"[^>]*>\s*<!--[^>]*-->\s*<div class="ap-drop" id="apDrop">[\s\S]*?<\/ul>\s*<\/div>\s*<div class="confirm ap-confirm"[\s\S]*?<\/div>\s*<\/div>\s*<p class="mic-hint" id="micHint">/.test(html) && (html.match(/id="micHint"/g) || []).length === 1);
    check('ux', 'voice/offline notices sit inside the answer box, just after the answer', /id="reply"><\/p>\s*<p class="notice" id="notice" hidden><\/p>\s*<p class="offline-banner" id="offlineBanner"/.test(html));
    { const dock = html.slice(html.indexOf('<div class="dock">'), html.indexOf('id="repeatBtn"')); const foot = html.slice(html.indexOf('<footer'), html.indexOf('</footer>'));
      check('ux', 'Hands-free / Speak slower switches sit in the bottom bar above Repeat / mic / Next, not in the footer', /id="staffBtn"[\s\S]*id="handsFree" checked[\s\S]*id="slower"/.test(dock) && !foot.includes('handsFree') && (html.match(/id="handsFree"/g) || []).length === 1 && (html.match(/id="slower"/g) || []).length === 1); }
    check('ux', 'Tips on screen: first 3, then More tips (tap again to hide)', /id="tipList"[\s\S]*id="moreTipsBtn"/.test(talk) && /li\.hidden = i >= 3 && !app\.moreTips/.test(mainSrc2()) && /app\.moreTips = !app\.moreTips/.test(mainSrc2()));
    check('ux', 'FAQs button and list sit in the side-bar Tips panel', /id="tipsPanel"[\s\S]*id="tFaq"[\s\S]*id="faqList"[\s\S]*?<\/div>\s*<\/div>/.test(html));
    check('ux', 'an FAQ tap sends the question exactly as typed', /submit\(q, \{ keepLang: true \}\)/.test(mainSrc2()));
    { const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
      const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
      const contrastRatio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
      check('ux', 'side bar: solid white, purple border, shadow; purple toggle', /\.rail \{ background: #fff;[^}]*border: 2px solid var\(--brand\);[^}]*box-shadow/.test(css) && /\.rail-toggle \{ background: var\(--brand\); color: #fff; \}/.test(css));
      check('ux', 'side-bar icons: one purple look, the open one saffron', /\.rail-btn, \.rail-ask \{ background: var\(--brand\); color: #fff; transition: transform \.12s; \}/.test(css) && /\.rail-btn\[aria-expanded="true"\] \{ background: #ff9933; color: #1a1000;/.test(css) && !/\.rail-mic \{ background/.test(css));
      check('ux', 'every side-bar icon has a label', ['railAsk', 'railMic', 'railKeys', 'railQuick', 'railTips'].every((id) => new RegExp(`class="rail-btn rail-[a-z]+" id="${id}"[^>]*>[\\s\\S]*?<span class="rail-label" id="${id}Label"></span></button>`).test(html)));
      for (const l of ['en-IN', 'hi-IN', 'te-IN']) { const RS = say(l, 'railShort'); check('ux', `[${l}] short side-bar labels`, ['mic', 'keys', 'quick', 'tips'].every((k) => RS[k] && RS[k].length <= 9)); }
      for (const [fg, bg, name] of [['#ffffff', '#5b3fb8', 'icons (purple)'], ['#1a1000', '#ff9933', 'open icon (saffron)'], ['#ffffff', '#5b3fb8', 'toggle']])
        check('ux', `side bar ${name}: label contrast ${contrastRatio(fg, bg).toFixed(1)}:1 meets AA`, contrastRatio(fg, bg) >= 4.5); }
    check('ux', 'Previous chat button has no arrow; ▲ close sits at the top of the open panel', !/' ▲' : ' ▼'/.test(mainSrc2()) && /id="history"[^>]*><summary[^>]*><\/summary>\s*<button type="button" class="history-close" id="historyClose">▲<\/button>/.test(html) && /\$\('historyClose'\)\.onclick = \(\) => \{ \$\('history'\)\.open = false;/.test(mainSrc2()));
    for (const l of ['en-IN', 'hi-IN', 'te-IN']) check('ux', `[${l}] close-chat label`, ui(l).closeChat && ui(l).closeChat.length > 3);
    check('ux', 'a new route, tips list or staff card folds Previous chat', /const taskStarts = out\.reply\.kind === 'staff'[\s\S]{0,400}if \(taskStarts\) \$\('history'\)\.open = false;/.test(mainSrc2()));
    check('ux', 'Previous chat has Clear chat with a Yes / No question', /id="history"[\s\S]*id="clearChatBtn"[\s\S]*id="clearConfirm"[\s\S]*id="clearYes"[\s\S]*id="clearNo"[\s\S]*<\/details>/.test(html));
    { const m = mainSrc2(); const y = m.slice(m.indexOf("$('clearYes').onclick"), m.indexOf("$('prevChatBtn').onclick"));
      check('ux', 'Clear chat Yes keeps airport, terminal, route and saved trip (only the history changes)', y.includes('app.history') && !/state\.|submit\(|store\.set|clearTrip|restart/.test(y.replace('rememberTrip()', ''))); }
    for (const l of ['en-IN', 'hi-IN', 'te-IN']) { const L = ui(l); check('ux', `[${l}] says "please speak slowly"; Clear chat labels`, /please speak slowly|कृपया धीरे|దయచేసి నెమ్మదిగా/.test(L.micLabel) && L.clearChat.length > 2 && /\?$/.test(L.clearAsk), L.micLabel); }
    check('ux', 'side bar has its own Ask icon for the staff card', html.includes('id="railAsk"') && /\$\('railAsk'\)\.onclick = \(\) => \{ closePanels\(\); submit\('ask staff'/.test(mainSrc2()));
    check('ux', 'side bar: one panel at a time, same icon closes it (keyboard, quick buttons, tips)',
      /const PANELS = \{ typePanel: 'railKeys', quickPanel: 'railQuick', tipsPanel: 'railTips' \}/.test(mainSrc2()) && /railTips'\)\.onclick = \(\) => togglePanel\('tipsPanel'\)/.test(mainSrc2()) && /railQuick'\)\.onclick = \(\) => togglePanel\('quickPanel'\)/.test(mainSrc2()));
    check('ux', 'Mic, Keyboard and Tips icons never open the staff card (no staff call; stray taps on the bottom buttons ignored)',
      !/railMic'\)\.onclick[^\n]*ask staff/.test(mainSrc2()) && !/railKeys'\)\.onclick[^\n]*ask staff/.test(mainSrc2()) && !/railTips'\)\.onclick[^\n]*ask staff/.test(mainSrc2())
      && /\$\('staffBtn'\)\.onclick = bottomGuard\(/.test(mainSrc2()));
    for (const l of ['en-IN', 'hi-IN', 'te-IN']) check('ux', `[${l}] Ask icon and Tips panel labels`, typeof ui(l).railAsk === 'string' && ui(l).railAsk.length > 1 && typeof ui(l).railTips === 'string');
    check('ux', 'quick-access bar: mic, keyboard, quick buttons, tips, collapse arrow', ['railMic', 'railKeys', 'railQuick', 'railTips', 'railToggle', 'quickPanel', 'typeClose'].every((id) => html.includes(`id="${id}"`)));
    for (const l of ['en-IN', 'hi-IN', 'te-IN']) {
      const L = ui(l);
      check('ux', `[${l}] mic label says speak slowly; speaker and bar labels exist`, /slowly|धीरे|నెమ్మదిగా/.test(L.micLabel) && [L.readAgain, L.stopReading, L.railSpeak, L.railType, L.railQuick, L.railHide, L.railShow, L.closeType].every((x) => typeof x === 'string' && x.length > 1), L.micLabel);
    }
    const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
    const fontFiles = [...css.matchAll(/url\("(fonts\/[^"]+\.woff2)"\)/g)].map((m) => '/' + m[1]);
    check('ux', `one bundled font (${fontFiles.length} files: Latin, Devanagari, Telugu), all saved for offline`, fontFiles.length === 12 && fontFiles.some((f) => /devanagari/.test(f)) && fontFiles.some((f) => /telugu/.test(f))
      && fontFiles.every((f) => assets.includes(f) && existsSync(new URL('../public' + f, import.meta.url))));
    // Flag colours keep WCAG AA contrast (4.5:1)
    const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    for (const [what, fg, bg] of [['Start over (green)', '#ffffff', '#137a0b'], ['Header subtitle', '#3b2a85', '#ece5ff'], ['Header title', '#5b3fb8', '#ece5ff'], ['Speaker button', '#ffffff', '#5b3fb8'], ['Mic hint', '#111111', '#ffffff'], ['Traps (saffron)', '#1a1000', '#ff9933'], ['Money tips (white)', '#000080', '#ffffff'], ['Save (green)', '#ffffff', '#137a0b'], ['Start over', '#111111', '#ffffff'], ['muted text on lavender top', '#4b4560', '#ece5ff'], ['buttons on lavender top', '#5b3fb8', '#ece5ff']]) {
      check('ux', `${what} contrast ≥ 4.5:1`, ratio(fg, bg) >= 4.5, ratio(fg, bg).toFixed(1));
    }
    const man = JSON.parse(readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'));
    check('ux', 'installable as "JesTiny Arrival Guide" with icons', man.name === 'JesTiny Arrival Guide' && man.display === 'standalone' && man.icons.some((i) => i.sizes === '512x512') && man.icons.some((i) => i.sizes === '192x192'));
    check('ux', 'offline list still has the page, styles, data and manifest', ['/index.html', '/styles.css', '/main.js', '/manifest.webmanifest', '/data/inr.json', '/data/airports.json'].every((a) => assets.includes(a)));
  }

  // Which rates the phone uses: the server's sample never replaces live rates saved on the phone
  {
    const liveToday = { source: 'live', date: '2026-12-12', rates: { USD: 1, AED: 3.6725 } };
    const savedLive = { source: 'live', date: '2026-12-05', rates: { USD: 1, AED: 3.6725 } };
    const sample = { source: 'sample', date: '2026-11-26', rates: { USD: 1, AED: 3.6725 } };
    const offlineCopy = { ...sample, source: 'saved' };   // what the offline service worker sends
    const cases = [
      ['live rates from the server → used, with their date', pickRates(liveToday, savedLive), 'live', '2026-12-12'],
      ['live rates, nothing saved → used', pickRates(liveToday, null), 'live', '2026-12-12'],
      ['server sends the sample, phone has saved live rates → the saved ones', pickRates(sample, savedLive), 'saved', '2026-12-05'],
      ['offline copy of a sample, phone has saved live rates → the saved ones', pickRates(offlineCopy, savedLive), 'saved', '2026-12-05'],
      ['server sends the sample, nothing saved → the sample', pickRates(sample, null), 'sample', '2026-11-26'],
      ['broken saved copy (no rates) → the sample', pickRates(sample, { date: '2026-12-01' }), 'sample', '2026-11-26'],
    ];
    for (const [name, got, source, date] of cases) {
      check('rates fallback', name, got && got.source === source && got.date === date, `got ${got && got.source} ${got && got.date}`);
    }
    // The rate answer shows the date of the rates in use
    const st = handle(initialState('en-IN'), 'Dubai terminal 3', data, rates).state;
    const used = pickRates({ ...rates, source: 'sample', date: '2026-11-26' }, { ...rates, source: 'live', date: '2026-12-05' });
    const text = handle(st, 'What is the dollar rate today?', data, used).reply.text;
    check('rates fallback', 'rate answer shows the saved live date, not the sample date', text.includes('5 Dec 2026') && !text.includes('26 Nov'), text);
  }

  return results;
}
