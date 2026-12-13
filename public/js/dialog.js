// dialog.js — the conversation, as a pure function.
// handle(state, sentence, data, rates) -> { state, reply, parsed, unknown? }
// No DOM and no speech here, so the whole flow can be tested in Node.
//
// state.dest      : where the traveller wants to go — 'exchange' | 'sim' | 'taxi' | 'metro'
// state.mode      : 'start' | 'ask' | 'confirm' | 'route' | 'done' | 'lost' | 'info' | 'tips'
// state.expecting : 'airport' | 'terminal' | 'confirm' | 'stage' | null  (the one question we just asked)
// state.confirmed : airport + terminal confirmed by the traveller ("Is that right?" → yes)
// state.lost      : true while we're working out where a lost traveller is
// state.tips      : { key, i, prev: { mode, expecting } } while reading a tip list
// state.tipsGiven : the money tips were already offered after the exchange route

import { parse } from './parser.js';
import { buildRoute, terminalsOf, hasRoute, stepForStage, rankCounters, approxLine } from './decide.js';
import { comparePrice, midRate, roundMoney } from './price.js';
import { say, terminalLabel, tipList, currencyName } from './phrases.js';
import { pick, detectLang } from './text.js';
import { inrAnswer } from './inr.js';

export function initialState(lang = 'hi-IN') {
  return {
    lang, airport: null, terminal: null, dest: null, mode: 'start', step: 0, expecting: null,     // no destination until they choose
    confirmed: false, lost: false, tips: null, tipsGiven: false,
    lastAmount: null,           // { amount, currency } said earlier ("I have 1000 dollars")
    lastPrice: null,            // the last price checked, for "is that okay?"
    lastKind: null,             // the kind of the last reply
    closedIds: [],              // counters they told us are closed
    asks: null,                 // { key, n }: how often the same question was asked again
    prevAirport: null,          // the airport before a "no", so "terminal 3" alone still works
    startStage: null,           // "…, I'm in the arrival hall": start the route there
    pendingQ: null,             // a question we asked the airport or terminal for first ("what is the dollar rate?")
    lastText: null,             // the last reply's words: never the same reply twice in a row
    lastStaff: null,            // the last staff card shown: "Ask staff" opens it again (also offline)
  };
}

const reply = (kind, text, extra = {}) => ({ kind, text, ...extra });

/** "Which terminal at Dubai? 1, 2 or 3?" plus a hint that helps people who don't know ("Emirates uses Terminal 3…"). */
function askTerminal(lang, a, bad = false) {
  const q = say(lang, bad ? 'badTerminal' : 'askTerminal')(pick(a.name, lang), a.terminals);
  return a.terminalHint ? `${q} ${pick(a.terminalHint, lang)}` : q;
}

// Spoken list topics → which tip list they read
const LIST_TOPICS = { tips: 'money', traps: 'traps', atm: 'atm', pickup: 'taxi', cards: 'cards' };
// One-off advice topics
const INFO_TOPICS = ['leftover', 'excessbag', 'transit', 'closed', 'howmuch', 'dcc', 'forex', 'credit', 'debit',
  'wifi', 'battery', 'nodata', 'carddecline', 'lostitem', 'missedflight', 'shortchanged', 'taxiissue', 'unsafe', 'wheelchair', 'trolley', 'visa', 'customs'];
// These answers also open the staff card
const INFO_STAFF = { nodata: null, unsafe: 'help' };
// The sign to look for at each stage
const SIGN = { immigration: 'Immigration', baggage: 'Baggage Claim', customs: 'Exit', arrivals: { exchange: 'Currency Exchange', sim: 'SIM', taxi: 'Taxi' } };

// Words too common to tell steps apart
const STEP_STOP = new Set(['follow', 'signs', 'sign', 'your', 'there', 'after', 'collect', 'from', 'with', 'into', 'look', 'then', 'before',
  'walk', 'take', 'clear', 'here', 'they', 'them', 'this', 'that', 'what', 'when', 'have', 'usually', 'counter', 'counters', 'money', 'change',
  'both', 'some', 'also', 'only', 'large', 'amount', 'neither', 'charge', 'commission', 'board', 'boards', 'level', 'hall', 'arrival', 'arrivals']);
const stepWords = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/)
  .filter((w) => w.length >= 4 && !STEP_STOP.has(w)).map((w) => w.replace(/s$/, ''));
/** The route step (from the current one on) whose English words best match what they said; -1 if none. */
function matchStep(route, norm, from) {
  const said = new Set(stepWords(norm));
  if (!said.size) return -1;
  let best = -1, bestScore = 0;
  route.steps.forEach((st, i) => {
    if (i < from) return;
    const score = stepWords(st.text.en).filter((w) => said.has(w)).length;
    if (score > bestScore) { best = i; bestScore = score; }
  });
  return best;
}

/** The last step is done: closing line, then (once) the money tips. */
function finishRoute(state, route, lang) {
  state.mode = 'done';
  const done = say(lang, 'done')(state.dest === 'exchange' && route.endsAt === 'atm' ? 'atm' : state.dest);
  if (state.dest === 'exchange' && !state.tipsGiven) {
    state.tipsGiven = true;
    return startTips(state, 'money', done);
  }
  return reply('done', done);
}

/** "Tell me both amounts, for example: they give 129 Singapore dollars for 100 US dollars." */
function priceExample(lang, local, rates) {
  if (!local || local === 'USD') return say(lang, 'priceNeedTwo');
  const offered = roundMoney(100 * midRate(rates, 'USD', local) * 0.97);
  return say(lang, 'priceExample')(100, 'USD', offered, local, lang);
}

/** Text for the current step, e.g. "Step 2 of 5. Collect your bags…" */
export function stepText(state, route) {
  const s = route.steps[state.step];
  return say(state.lang, 'step')(state.step + 1, route.steps.length, pick(s.text, state.lang));
}

export function currentRoute(state, data) {
  return state.airport && state.terminal && state.dest ? buildRoute(data, state.airport, state.terminal, state.dest) : null;
}

/** "I can help with … Try …" plus the step commands. */
function capabilities(lang) {
  return say(lang, 'unknown') + ' ' + say(lang, 'commandsHint');
}

/** "Dubai, Terminal 3. Is that right?" */
function confirmQuestion(state, data) {
  const a = data.airports[state.airport];
  const t = state.terminal === 'MAIN' ? null : terminalLabel(state.terminal, state.lang);
  return say(state.lang, 'confirmAsk')(pick(a.name, state.lang), t);
}

/** Line i of a tip list, with the "Tip 2 of 3." prefix. */
function tipText(state) {
  const list = tipList(state.tips.key, state.lang);
  return say(state.lang, 'tipLine')(state.tips.i + 1, list.length, list[state.tips.i]);
}

/** Start reading a tip list; remember where we were so we can go back. */
function startTips(state, key, lead = '') {
  state.tips = { key, i: 0, prev: { mode: state.mode, expecting: state.expecting } };
  state.mode = 'tips';
  state.expecting = null;
  const head = say(state.lang, 'tipHeader')[key];
  return reply('tips', (lead ? lead + ' ' : '') + head + ' ' + tipText(state) + say(state.lang, 'tipMore'), { tips: { key, i: 0 } });
}

/** Leave the tip list and say how to get back to what they were doing. */
function endTips(state, data) {
  const { prev } = state.tips;
  state.tips = null;
  state.mode = prev.mode;
  state.expecting = prev.expecting;
  let tail = '';
  if (prev.mode === 'route') tail = say(state.lang, 'backToRoute');
  else if (prev.expecting === 'confirm') tail = ' ' + confirmQuestion(state, data);
  else if (prev.expecting === 'airport') tail = ' ' + say(state.lang, 'askAirport');
  else if (prev.expecting === 'terminal') {
    const a = data.airports[state.airport];
    tail = ' ' + askTerminal(state.lang, a);
  }
  return reply('tips', say(state.lang, 'tipsDone') + tail);
}

/**
 * One turn. `opts.parsed` lets the optional AI fill in what was said (same shape as parse());
 * the answer always comes from our data.
 */
// Questions that are answered once the airport (or terminal) is known; a request (taxi, SIM…) carries on by itself
const RETURN_TO = (p) => p && !p.intent && (p.rateAsk || p.amountQuery || p.priceCheck || (p.amounts && p.amounts.length === 1) ||
  (p.topic && !['greet', 'rude', 'staffnohelp', 'destination', 'carask', 'emergency', 'unsafe'].includes(p.topic)));

export function handle(prev, sentence, data, rates, opts = {}) {
  return keepCard(prev, noRepeat(prev, handleOnce(prev, sentence, data, rates, opts)));
}

// Remember the last staff card (a new route forgets it), so "Ask staff" opens that card again.
function keepCard(prev, r) {
  if (!r.state || !r.reply) return r;
  if (r.state.dest !== prev.dest || r.state.lastStaff === undefined) r.state.lastStaff = r.state.dest !== prev.dest ? null : (prev.lastStaff || null);
  if (r.reply.staff) r.state.lastStaff = { intent: r.reply.staff.intent, airport: r.reply.staff.airport || null };
  return r;
}

/**
 * After the emergency card is closed: back to the guide with "What's happening?" and four buttons
 * (lost passport, medical, lost child, feel unsafe). Pure, so it's tested in all three languages.
 */
/** The Emergency button: "Don't worry, you're not alone…" with Baggage lost / Child lost / Other. Pure. */
export function emergencyMenu(prev) {
  const state = { ...prev, expecting: 'emergmenu' };
  const text = say(state.lang, 'emergMenu').ask;
  state.lastText = text;
  return { state, reply: reply('ask', text, { topic: 'emergmenu' }) };
}
/** One of the three Emergency buttons. "other" opens the staff card "I need help, please" (local language + English). */
export function emergencyPick(prev, which) {
  const state = { ...prev, expecting: null };
  const M = say(state.lang, 'emergMenu');
  const text = M[which] || M.other;
  state.lastText = text;
  if (which === 'baggage' || which === 'child') return { state, reply: reply('info', text, { topic: 'emerg' + which }) };
  return { state, reply: reply('staff', text, { topic: 'emergother', staff: { intent: 'needhelp', airport: state.airport } }) };
}

export function afterEmergencyCard(prev) {
  const state = { ...prev, mode: 'ask', expecting: 'emergchoice' };
  const text = say(state.lang, 'whatHappening');
  state.lastText = text;
  return { state, reply: reply('ask', text, { topic: 'whathappening' }) };
}

// Never the exact same reply twice in a row: say it another way, with the buttons and "ask staff" (and the staff card).
// Not for "repeat" (they asked for it) or the emergency replies (safety first, word for word).
function noRepeat(prev, r) {
  if (!r.state || !r.reply) return r;
  const st = r.state, lang = st.lang;
  const exempt = (r.parsed && r.parsed.command === 'repeat') || ['emergency', 'unsafe', 'lostitem'].includes(r.reply.topic);
  if (prev.lastText && r.reply.text === prev.lastText && !exempt) {
    if (!['airport', 'terminal', 'confirm', 'need', 'helpchoice', 'emergchoice'].includes(st.expecting) && st.mode !== 'route' && st.mode !== 'tips') {
      Object.assign(st, { mode: 'ask', expecting: !st.airport ? 'airport' : (st.terminal ? 'need' : 'terminal') });
    }
    const staff = { intent: 'help', airport: st.airport };
    const first = say(lang, 'sameAgain'), second = say(lang, 'sameAgain2');
    // An answer (a step, an amount, a tip, information) keeps the answer and adds the buttons and "ask staff"
    const withHelp = ['step', 'amount', 'price', 'tips', 'info', 'fallback', 'done', 'staff'].includes(r.reply.kind) ? r.reply.text + ' ' + say(lang, 'stillNotSure') : null;
    if (withHelp && withHelp !== prev.lastText) r.reply = { ...r.reply, text: withHelp, staff: r.reply.staff || staff };
    else { r.reply = { kind: 'ask', text: prev.lastText === first ? second : first, topic: 'sameagain', staff }; st.lastKind = 'ask'; }
  }
  st.lastText = r.reply.text;
  return r;
}

function handleOnce(prev, sentence, data, rates, opts = {}) {
  const r = handleTurn(prev, sentence, data, rates, opts);
  if (!r.state) return r;
  const asking = ['airport', 'terminal'].includes(r.state.expecting) && r.reply && r.reply.kind === 'ask';
  // The airport (or terminal) we asked for is now known: answer the question they asked first
  const q = prev.pendingQ;
  if (q && r.state.airport && (r.state.airport !== prev.airport || r.state.terminal !== prev.terminal)) {
    const again = handleTurn({ ...r.state, pendingQ: null }, q, data, rates, { keepLang: true });
    if (again.state && again.reply && !again.unknown) {
      // It may still need the terminal (the best counters): then keep the question for the next answer
      const still = ['airport', 'terminal'].includes(again.state.expecting) && again.reply.kind === 'ask';
      again.state.pendingQ = still ? q : null;
      return again;
    }
  }
  // We asked for the airport or terminal instead of answering: remember the question
  r.state.pendingQ = asking && RETURN_TO(r.parsed) && r.parsed.topic !== 'termunsure' ? sentence : (asking && q ? q : null);   // "not sure of the terminal" is not a question to replay
  return r;
}

// Short sentences that could mean two things (asked about, never guessed)
const CLARIFY_FILLER = ['the', 'a', 'an', 'my', 'please', 'pls', 'hai', 'ki', 'ka', 'है', 'की', 'का', 'जी', 'ji'];
const CLARIFY_CARD = ['card', 'cards', 'कार्ड', 'కార్డ్', 'కార్డు'];
const CLARIFY_TAXI = ['taxi', 'cab', 'टैक्सी', 'कैब', 'టాక్సీ', 'ట్యాక్సీ', 'క్యాబ్'];
const CLARIFY_TAXI_TROUBLE = ['driver', 'problem', 'fare', 'issue', 'ड्राइवर', 'समस्या', 'प्रॉब्लम', 'किराया', 'ड्राइवर', 'డ్రైవర్', 'సమస్య', 'ప్రాబ్లమ్', 'ఛార్జీ', 'కిరాయి', 'ఫేర్'];
const CLARIFY_CHANGE = ['change', 'exchange', 'badalna', 'बदलना', 'बदलो', 'एक्सचेंज', 'चेंज', 'మార్చాలి', 'మార్చు', 'ఎక్స్చేంజ్', 'ఛేంజ్'];

function handleTurn(prev, sentence, data, rates, opts = {}) {
  const state = { ...initialState(prev.lang), ...prev };
  // Reply in the language of this sentence (Telugu / Hindi script, Hinglish, or English); the place and step stay
  if (!opts.keepLang) state.lang = detectLang(sentence, state.lang);
  const lang = state.lang;
  const choiceWas = state.expecting;
  if (['helpchoice', 'nohelpchoice', 'cantchoice', 'emergchoice', 'emergmenu', 'cardchoice', 'taxichoice', 'changechoice', 'taxchoice'].includes(state.expecting)) state.expecting = null;   // the choice buttons are for one turn
  // Answers to our "which did you mean?" buttons
  const BUTTON = { cardchoice: { 'card tips': 'card' }, taxichoice: { 'taxi help': 'taxi driver' } }[choiceWas];
  if (BUTTON && BUTTON[String(sentence).trim().toLowerCase()]) return handleTurn(state, BUTTON[String(sentence).trim().toLowerCase()], data, rates, { keepLang: true, noAsk: true });
  // Every reply remembers its kind, so "is that okay?" right after a price verdict can be answered
  const out = (st, r, extra = {}) => {
    st.lastKind = r.kind;
    // "Hello, this is Syam": "Hi Syam!" first (instead of our own hello), then the normal reply. The name isn't kept.
    if (p.name && !['emergency', 'unsafe', 'personal', 'lostitem'].includes(r.topic)) {
      let t = r.text;
      const back = say(lang, 'greetBack');
      if (t.startsWith(back)) t = t.slice(back.length).trim();
      else if (t === say(lang, 'greet')) t = t.replace(/^[^!]*!\s*/, '');
      r = { ...r, text: say(lang, 'hiName')(p.name) + ' ' + t };
    }
    return { state: st, reply: r, parsed: p, ...extra };
  };
  const localCurrency = state.airport ? data.airports[state.airport].currency : null;
  const p = opts.parsed || parse(sentence, { expecting: state.expecting, localCurrency, airport: state.airport });
  // Never ask the same question a third time: count re-asks, reset on any other turn
  const prevAsks = state.asks;
  state.asks = null;
  const askedAgain = (key) => {
    const n = prevAsks && prevAsks.key === key ? prevAsks.n + 1 : 1;
    state.asks = { key, n };
    return n;                     // 1 = asking a second time, 2+ = would be the third
  };
  const nameHere = () => {
    const a = state.airport ? data.airports[state.airport] : null;
    return a ? pick(a.name, lang) + (state.terminal && state.terminal !== 'MAIN' ? ' ' + terminalLabel(state.terminal, lang) : '') : null;
  };

  // 0. Emergencies first, whatever else is going on: safety reply and the help card, no questions
  if (p.topic === 'emergency' || p.topic === 'unsafe' || p.urgent === 'lostitem') {
    const text = p.topic === 'emergency' ? say(lang, 'emergency') : say(lang, 'info')[p.topic === 'unsafe' ? 'unsafe' : 'lostitem'];
    return out(state, reply('info', text, { topic: p.topic, staff: { intent: 'help', airport: p.airport || state.airport } }));
  }

  // 0b. OTP, PIN, CVV, card or passport number, bank account: never share it (and never read it back)
  if (p.topic === 'personal') return out(state, reply('info', say(lang, 'personal'), { topic: 'personal' }));

  // 0b2. A taxi or SIM price question. On the route (or at its end): the approximate price at once, the route stays.
  // Otherwise the route as usual, opening with "I'll take you there first; the approximate price comes at the last step".
  const priceDest = p.priceQ ? (['sim', 'taxi'].includes(p.intent) ? p.intent : (!p.intent && ['sim', 'taxi'].includes(state.dest) ? state.dest : null)) : null;
  if (priceDest && state.mode === 'route' && state.airport) {
    const line = approxLine(data, state.airport, priceDest, lang);
    if (line) return out(state, reply('info', line, { topic: 'approx' }));
  }
  if (priceDest) state.priceAsk = priceDest;
  else if (p.intent) state.priceAsk = null;

  // "tax" alone: a taxi, or tax-free shopping? Two buttons, never the duty-free card on a guess
  if (p.topic === 'taxask') { state.expecting = 'taxchoice'; return out(state, reply('ask', say(lang, 'taxAsk'), { topic: 'clarify' })); }

  // 0c. A short sentence that could mean two things: ask with two buttons instead of guessing
  if (!opts.noAsk && !p.urgent && p.command !== 'staff' && p.command !== 'restart') {
    const words = String(sentence).toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w && !CLARIFY_FILLER.includes(w));
    const has = (list) => words.some((w) => list.includes(w));
    if (words.length === 1 && has(CLARIFY_CARD) && p.topic === 'cards') {
      state.expecting = 'cardchoice'; return out(state, reply('ask', say(lang, 'cardAsk'), { topic: 'clarify' }));
    }
    if (words.length === 2 && has(CLARIFY_TAXI) && has(CLARIFY_TAXI_TROUBLE)) {
      state.expecting = 'taxichoice'; return out(state, reply('ask', say(lang, 'taxiAsk'), { topic: 'clarify' }));
    }
    if (words.length === 1 && has(CLARIFY_CHANGE) && choiceWas !== 'need' && !(state.mode === 'route' && state.dest === 'exchange')) {
      state.expecting = 'changechoice'; return out(state, reply('ask', say(lang, 'changeAsk'), { topic: 'clarify' }));
    }
  }

  // 1. Start over
  if (p.command === 'restart') {
    return out({ ...initialState(lang), mode: 'ask', expecting: 'airport' }, reply('ask', say(lang, 'restart')));
  }

  // "Is that okay?" / "1700 ok?" right after a price: the verdict in one line, amounts kept
  if (p.priceFollow && !p.price && !p.amountQuery && !p.topic && !p.intent) {
    const n = p.amounts.length === 1 ? p.amounts[0].amount : (p.amounts.length === 0 && p.numbers.length === 1 ? p.numbers[0] : null);
    if (n !== null && state.lastAmount) p.offered = true;                         // "1700 ok?" → check 1700 against the amount said earlier
    else if (prev.lastKind === 'price' && state.lastPrice) {
      const c = comparePrice(state.lastPrice, rates);
      if (c && c.diffPct <= 20 && c.diffPct >= -50) return out(state, reply('price', say(lang, 'verdictLine')(c), { price: c, followUp: true }));
    }
  }

  // 2. Reading a tip list: next / repeat / back move through it; anything else leaves it
  if (state.mode === 'tips' && state.tips && (p.progress || p.atPlace)) {
    const { prev: back } = state.tips;
    if (back.mode === 'route') Object.assign(state, { tips: null, mode: 'route', expecting: null });
    else return out(state, endTips(state, data));
  }
  if (state.mode === 'tips' && state.tips) {
    const n = tipList(state.tips.key, lang).length;
    if (p.command === 'next' || p.yesno === 'yes') {
      if (state.tips.i + 1 >= n) return out(state, endTips(state, data));
      state.tips = { ...state.tips, i: state.tips.i + 1 };
      return out(state, reply('tips', tipText(state), { tips: { key: state.tips.key, i: state.tips.i } }));
    }
    if (p.command === 'repeat') return out(state, reply('tips', tipText(state), { tips: { key: state.tips.key, i: state.tips.i } }));
    if (p.command === 'back') {
      state.tips = { ...state.tips, i: Math.max(0, state.tips.i - 1) };
      return out(state, reply('tips', tipText(state), { tips: { key: state.tips.key, i: state.tips.i } }));
    }
    const { prev: back } = state.tips;          // moved on: drop the list quietly and carry on below
    Object.assign(state, { tips: null, mode: back.mode, expecting: back.expecting });
  }

  // Hello / నమస్తే / नमस्ते: greet, then ask for the airport, or carry on with the route
  if (p.topic === 'greet') {
    const r = state.mode === 'route' ? currentRoute(state, data) : null;
    if (r) return out(state, reply('step', say(lang, 'greetBack') + ' ' + stepText(state, r)));
    if (!state.airport) {
      Object.assign(state, { mode: 'ask', expecting: 'airport' });
      return out(state, reply('ask', say(lang, 'greet')));
    }
    return out(state, reply('help', say(lang, 'greetBack') + ' ' + capabilities(lang)));
  }
  // "I don't understand, there are two ways": same step, simpler, with the sign to follow. Never moves the step.
  if (p.topic === 'confused' && state.expecting !== 'stage') {
    const r = state.mode === 'route' ? currentRoute(state, data) : null;
    if (r) {
      const st = r.steps[state.step];
      const first = String(pick(st.text, lang)).split(/(?<=[.।?!])\s/)[0];
      const sign = st.stage === 'arrivals' ? SIGN.arrivals[state.dest] || SIGN.arrivals.exchange : SIGN[st.stage];
      return out(state, reply('step', say(lang, 'confused')(first, sign), { confused: true }));
    }
    return out(state, reply('help', say(lang, 'confusedNoRoute')));
  }

  // A side question that names an airport or terminal ("Delhi T1, where is the ATM?")
  // switches to that place first, so the answer is about where they really are.
  const switchContext = () => {
    let changed = false;
    if (p.airport && p.airport !== state.airport) { state.airport = p.airport; state.terminal = p.terminal || null; changed = true; }
    if (p.terminal && p.terminal !== state.terminal) { state.terminal = p.terminal; changed = true; }
    if (!changed) return;
    const terms = state.airport ? terminalsOf(data, state.airport) : [];
    if (terms.length === 1) state.terminal = terms[0];
    if (state.airport && state.terminal && !terms.includes(state.terminal)) state.terminal = null;
    Object.assign(state, { confirmed: false, step: 0, expecting: null, tips: null, lost: false,
      mode: ['route', 'done', 'tips'].includes(state.mode) ? 'info' : state.mode });
  };
  const sideTopic = p.topic === 'nostaff' || p.topic === 'apphelp' || p.topic === 'atmwhere' || p.topic === 'counters' || p.topic === 'inrask' ||
    p.topic === 'latenight' || p.topic === 'beforeafter' || !!p.amountQuery || !!p.rateAsk || p.topic === 'destination' || p.topic === 'immigration' ||
    !!p.offtopic || (p.topic && (INFO_TOPICS.includes(p.topic) || LIST_TOPICS[p.topic]));
  if (sideTopic && (p.airport || p.terminal) && !p.intent) switchContext();

  // "What should I do first?" → the order of things, then what they need
  if (p.topic === 'overview') {
    if (state.mode !== 'route') Object.assign(state, { mode: 'ask', expecting: state.airport && state.terminal ? 'need' : state.expecting });
    return out(state, reply('ask', say(lang, 'overview'), { topic: 'overview' }));
  }
  // Hotels: we can't book; a bare "hotel" gets one short question instead of a guess
  if (p.topic === 'hotelbook') return out(state, reply('info', say(lang, 'hotelbook'), { topic: 'hotelbook' }));
  if (p.topic === 'hotelask') {
    Object.assign(state, { mode: 'ask', expecting: 'need' });
    return out(state, reply('ask', say(lang, 'hotelask'), { topic: 'hotelask' }));
  }
  // Going on to Pattaya / the city: taxi or bus, ask the info desk; never a route, never a new airport
  if (p.topic === 'onward') {
    const where = /pattaya|पटाया|పట్ట/i.test(sentence) ? 'pattaya' : 'city';
    if (state.airport && state.terminal && state.mode !== 'route') Object.assign(state, { mode: 'ask', expecting: 'need' });
    return out(state, reply('info', say(lang, 'onward')(say(lang, 'onwardPlace')[where]), { topic: 'onward', staff: { intent: 'bus', airport: state.airport } }));
  }
  // Pharmacy, hospital or medicine: the information desk or any staff, with the help card (urgent ones get the emergency reply)
  // "Can I change rupees here?": only from the checked INR file, for this airport (and terminal); the route stays
  if (p.topic === 'inrask') {
    if (!state.airport) {
      Object.assign(state, { mode: 'ask', expecting: 'airport' });
      return out(state, reply('ask', say(lang, 'askAirport'), { topic: 'inrask' }));
    }
    const terms = terminalsOf(data, state.airport);
    const term = state.terminal || (terms.length === 1 ? terms[0] : null);
    return out(state, reply('info', inrAnswer(data.inr, data, state.airport, term, lang, nameHere()), { topic: 'inrask' }));
  }
  if (p.topic === 'medhelp') return out(state, reply('info', say(lang, 'medHelp'), { topic: 'medhelp', staff: { intent: 'help', airport: state.airport } }));
  // "I need help" said once: emergency, or money exchange, a SIM or a taxi? (buttons; "help help" is the emergency reply)
  if (p.topic === 'helpask') { state.expecting = 'helpchoice'; return out(state, reply('ask', say(lang, 'helpAsk'), { topic: 'helpask' })); }
  // "Help" on its own: what the guide does, and the help card
  if (p.topic === 'helpword') return out(state, reply('help', capabilities(lang), { topic: 'helpword', staff: { intent: 'help', airport: state.airport } }));

  // "Where is my next flight?" → no live flight times: screens, airline app, Transfer signs, and a card
  // "I'm at immigration": the arrival order in one short reply, then what they need (mid-route or "what do you see?": the step)
  if (p.topic === 'immigration') {
    // In a route: "I want to pass" gets the arrival order and the route stays; other immigration words are route progress
    if ((state.mode === 'route' || state.expecting === 'stage' || state.lost) && p.immAsk) return out(state, reply('info', say(lang, 'immigration'), { topic: 'immigration' }));
    if (state.mode === 'route' || state.expecting === 'stage' || state.lost) p.topic = null;
    else {
      if (state.airport && state.terminal) Object.assign(state, { mode: 'ask', expecting: 'need' });
      return out(state, reply('ask', say(lang, 'immigration'), { topic: 'immigration' }));
    }
  }
  if (p.topic === 'flightinfo') return out(state, reply('info', say(lang, 'flightinfo'), { topic: 'flightinfo', staff: { intent: 'flight', airport: state.airport } }));
  // "You're useless": never argue; say what we do and ask what's missing
  if (p.topic === 'rude') {
    if (!state.airport) Object.assign(state, { mode: 'ask', expecting: 'airport' });
    else if (state.terminal && state.mode !== 'route') Object.assign(state, { mode: 'ask', expecting: 'need' });
    return out(state, reply('ask', say(lang, 'rude'), { topic: 'rude' }));
  }
  // Staff won't help: info desk or other staff, show the staff card; Emergency if unsafe. A running route stays at its step.
  if (p.topic === 'staffnohelp') {
    state.expecting = 'nohelpchoice';
    return out(state, reply('ask', say(lang, 'staffNoHelp').text, { topic: 'staffnohelp' }));
  }
  // "I want a car" → "Do you need a taxi?" (yes → taxi, no → what we do)
  if (p.topic === 'carask') {
    Object.assign(state, { mode: state.mode === 'route' ? 'route' : 'ask', expecting: 'taxiyes' });
    return out(state, reply('ask', say(lang, 'carAsk'), { topic: 'carask' }));
  }
  // "I want to go to Burj Khalifa / my hotel / the city" → the taxi stand, after money or a SIM if they need one
  if (p.topic === 'destination') {
    Object.assign(state, { dest: 'taxi', mode: 'ask', expecting: 'beforetaxi', step: 0 });
    return out(state, reply('ask', say(lang, 'destination'), { topic: 'destination' }));
  }

  // "How much is a taxi?" → we have no fares: how to pay a fair one. Never a route.
  if (p.topic === 'taxicost') return out(state, reply('info', say(lang, 'taxicost'), { topic: 'taxicost' }));
  // "Translate 'I need help' into Arabic" → our checked card, not a free translation
  if (p.topic === 'translate') {
    const cardAirport = /arab|अरब|అరబ/i.test(sentence) ? 'DXB' : /thai|थाई|థాయ్/i.test(sentence) ? 'BKK' : state.airport;
    const intent = p.intent && ['exchange', 'sim', 'taxi', 'metro'].includes(p.intent) ? p.intent : 'help';
    return out(state, reply('staff', say(lang, 'translate'), { topic: 'translate', staff: { intent, airport: cardAirport } }));
  }
  // Out of scope: the AI's short answer (already checked) plus what the guide does; without AI, a polite line
  if (p.topic === 'outofscope') {
    const text = say(lang, 'sorry') + ' ' + (p.aiAnswer || say(lang, 'outOfScopeTail'));
    const extra = p.card ? { staff: { intent: p.card, airport: state.airport } } : {};
    return out(state, reply('info', text, { topic: 'outofscope', ai: !!p.aiAnswer, ...extra }));
  }

  // 3. Nobody to ask: info desk signs plus the card to show anyone in uniform
  if (p.topic === 'nostaff') {
    const staff = { intent: p.offtopic || state.dest || 'exchange', airport: state.airport };
    return out(state, reply('info', say(lang, 'info').nostaff, { topic: 'nostaff', staff }));
  }

  // Ask-staff card: works at any point
  if (p.command === 'staff') {
    const last = state.lastStaff;
    const staff = { intent: p.offtopic || p.intent || (last && last.intent) || state.dest || 'exchange', airport: p.airport || state.airport || (last && last.airport) || null };
    return out(state, reply('staff', say(lang, 'staffIntro'), { staff }));
  }

  // Bug 1: "Where do I get the best rate?" → the counters we list + an honest tip, then offer the steps
  if (p.topic === 'bestvalue' || p.topic === 'taxivalue') {
    if (p.airport && p.airport !== state.airport) { state.airport = p.airport; state.terminal = p.terminal || null; }
    if (p.terminal) state.terminal = p.terminal;
    const a = state.airport ? data.airports[state.airport] : null;
    if (a && terminalsOf(data, state.airport).length === 1) state.terminal = terminalsOf(data, state.airport)[0];
    if (p.topic === 'taxivalue') {
      // Bug 8: no checked taxi prices → say so, give the safe tip, then offer the taxi route
      state.dest = 'taxi';
      let text = say(lang, 'taxiValue');
      if (a && state.terminal && hasRoute(data, state.airport, 'taxi')) {
        Object.assign(state, { mode: 'confirm', expecting: 'confirm', confirmed: false, step: 0 });
        text += ' ' + say(lang, 'taxiValueOffer');
      } else if (!a) {
        Object.assign(state, { mode: 'ask', expecting: 'airport' });
        text += ' ' + say(lang, 'askAirport');
      }
      return out(state, reply('info', text, { topic: 'taxivalue' }));
    }
    state.dest = 'exchange';
    if (!a) { Object.assign(state, { mode: 'ask', expecting: 'airport' }); return out(state, reply('ask', say(lang, 'askAirport'), { topic: 'bestvalue' })); }
    if (!state.terminal) { Object.assign(state, { mode: 'ask', expecting: 'terminal' }); return out(state, reply('ask', askTerminal(lang, a), { topic: 'bestvalue' })); }
    const items = rankCounters(a, state.terminal).filter((c) => !(state.closedIds || []).includes(c.id))
      .map((c) => ({ name: pick(c.name, lang), location: pick(c.location, lang) }));
    if (!items.length) return out(state, reply('info', say(lang, 'bestValueNone')(nameHere()), { topic: 'bestvalue' }));
    if (state.mode !== 'route') Object.assign(state, { mode: 'confirm', expecting: 'confirm', confirmed: false, step: 0 });
    return out(state, reply('info', say(lang, 'bestValue')(nameHere(), items), { topic: 'bestvalue', counters: items }));
  }
  // Bug 2: "Al Ansari is closed" → sorry, the next counter we list at this terminal (or say there is none)
  if (p.topic === 'closed' && state.airport && state.terminal) {
    const a = data.airports[state.airport];
    const list = rankCounters(a, state.terminal);
    const said = list.find((c) => {
      const words = [c.name.en, c.name.hi, c.name.te].map((w) => String(w || '').toLowerCase().split(/[ (),]+/).filter((x) => x.length >= 4));
      return words.some((ws) => ws.some((w) => p.norm.includes(w)));
    });
    const r = currentRoute(state, data);
    const closed = said || (r && r.counter) || list[0];
    state.closedIds = [...new Set([...(state.closedIds || []), ...(closed ? [closed.id] : [])])];
    const next = list.find((c) => !state.closedIds.includes(c.id));
    if (next) {
      return out(state, reply('info', say(lang, 'closedNext')({ name: pick(next.name, lang), location: pick(next.location, lang), side: next.side }), { topic: 'closed' }));
    }
    return out(state, reply('info', say(lang, 'closedNone')(nameHere()), { topic: 'closed', staff: { intent: 'exchange', airport: state.airport } }));
  }
  // Bug 5: "from Terminal 1 to Terminal 3" → a transfer: never set the location to the other terminal
  // Doesn't know the airport: never repeat the question; boarding pass, signs or staff, then the 5 airport buttons
  if (p.topic === 'airportunsure') {
    Object.assign(state, { mode: 'ask', expecting: 'airport' });
    return out(state, reply('ask', say(lang, 'airportUnsure'), { topic: 'airportunsure' }));
  }
  // Unsure of the terminal: never pick one; look at the signs or ask staff, then say the number
  if (p.topic === 'termunsure') {
    if (p.airport && p.airport !== state.airport) state.airport = p.airport;
    state.terminal = null;
    Object.assign(state, state.airport ? { mode: 'ask', expecting: 'terminal' } : { mode: 'ask', expecting: 'airport' });
    return out(state, reply('ask', say(lang, 'termUnsure') + (state.airport ? '' : ' ' + say(lang, 'askAirport')), { topic: 'termunsure' }));
  }
  if (p.topic === 'termtransfer') {
    if (p.airport && !state.airport) state.airport = p.airport;
    const a = state.airport ? data.airports[state.airport] : null;
    const t = p.transfer || {};
    const note = a && a.transfers && (a.transfers[t.from] || a.transfers[t.to]);
    const staff = { intent: 'transfer', airport: state.airport };
    if (note) return out(state, reply('info', say(lang, 'transferData')(pick(note, lang)), { topic: 'termtransfer', staff }));
    return out(state, reply('info', say(lang, 'transferNone')(t.to), { topic: 'termtransfer', staff }));
  }

  // 4. Price check works at any point in the flow
  const local = state.airport ? data.airports[state.airport].currency : null;
  const offerAmount = p.amounts.length === 1 ? p.amounts[0] : (p.amounts.length === 0 && p.numbers.length === 1 ? { amount: p.numbers[0], currency: null } : null);
  // Numbers no real counter would offer (a mishearing or a mix-up): ask again, never show an impossible percentage
  const sane = (c) => c.diffPct <= 20 && c.diffPct >= -50;
  // Several currencies to add up: the total at the mid-market rate, in the currency asked for (else the airport's, else rupees)
  if (p.total) {
    const to = p.total.to || local || 'INR';
    let sum = 0;
    for (const x of p.total.parts) { const r = x.currency === to ? 1 : midRate(rates, x.currency, to); if (!r) { sum = null; break; } sum += x.amount * r; }
    if (sum !== null) return out(state, reply('amount', say(lang, 'totalFair')(p.total.parts, roundMoney(sum), to, lang), { topic: 'total' }));
  }
  if (p.price) {
    // A fee said with the offer is counted in the check (taken off what they give, or added to what you hand over)
    const offer = { given: { ...p.price.given }, received: { ...p.price.received } };
    if (p.fee) {
      if (p.fee.currency === offer.received.currency) offer.received.amount -= p.fee.amount;
      else if (p.fee.currency === offer.given.currency) offer.given.amount += p.fee.amount;
      else { const r = midRate(rates, p.fee.currency, offer.received.currency); if (r) offer.received.amount -= p.fee.amount * r; }
    }
    state.lastAmount = { ...p.price.given };
    if (p.fee && offer.received.amount <= 0) return out(state, reply('ask', say(lang, 'feeAsk')(p.fee, null, lang)));
    const c = comparePrice(offer, rates);
    state.lastPrice = offer;
    if (c && !sane(c)) return out(state, reply('ask', say(lang, 'priceRepeat')));
    if (c) return out(state, reply('price', (p.fee ? say(lang, 'feeLead') : '') + say(lang, 'price')(c, lang), { price: c }));
  } else if (p.fee && p.amounts.length === 1) {
    // "20 SGD fee for exchanging 100 euros": how much they give back after the fee
    state.lastAmount = { amount: p.amounts[0].amount, currency: p.amounts[0].currency };
    return out(state, reply('ask', say(lang, 'feeAsk')(p.fee, state.lastAmount, lang)));
  } else if (p.offered && offerAmount && state.lastAmount && !p.amountQuery) {
    // "They're giving only 1500" → 1500 in the airport's currency for the amount said earlier
    const given = state.lastAmount;
    const cur = offerAmount.currency && offerAmount.currency !== given.currency ? offerAmount.currency
      : (local && local !== given.currency ? local : null);
    if (cur) {
      state.lastPrice = { given: { ...given }, received: { amount: offerAmount.amount, currency: cur } };
      const c = comparePrice(state.lastPrice, rates);
      if (c && !sane(c)) return out(state, reply('ask', say(lang, 'priceRepeat')));
      if (c) return out(state, reply('price', say(lang, 'price')(c, lang), { price: c }));
    }
    return out(state, reply('ask', say(lang, 'amountNeed')));
  } else if (p.offered && offerAmount && offerAmount.currency && !state.lastAmount && local && offerAmount.currency !== local) {
    // One foreign amount and nothing said before: tell them the fair amount for it
    const fair = roundMoney(offerAmount.amount * midRate(rates, offerAmount.currency, local));
    state.lastAmount = { amount: offerAmount.amount, currency: offerAmount.currency };
    return out(state, reply('amount', say(lang, 'amountFair')(offerAmount.amount, offerAmount.currency, fair, local, lang), { amount: { amount: offerAmount.amount, from: offerAmount.currency, to: local, fair } }));
  } else if (p.amountQuery) {
    // "How many dirhams for 500 dollars?" → the fair amount at the mid-market rate
    const q = p.amountQuery;
    const to = q.to || (local && local !== q.from ? local : null);
    const from = q.from || (to && to !== 'INR' ? 'INR' : null);
    const rate = from && to && from !== to ? midRate(rates, from, to) : null;
    if (!rate) return out(state, reply('ask', say(lang, 'amountNeed')));
    const fair = roundMoney(q.amount * rate);
    state.lastAmount = { amount: q.amount, currency: from };
    return out(state, reply('amount', say(lang, 'amountFair')(q.amount, from, fair, to, lang), { amount: { amount: q.amount, from, to, fair } }));
  } else if (p.rateAsk) {
    // "What is the dollar rate today?" → the mid-market rate into the airport's currency, with its date, then the price check
    const from = p.rateAsk.from;
    const to = p.rateAsk.to || (local ? (local !== from ? local : (from !== 'INR' ? 'INR' : 'USD')) : null);
    if (!to) { Object.assign(state, { mode: 'ask', expecting: 'airport' }); return out(state, reply('ask', say(lang, 'askAirport'), { topic: 'rate' })); }
    const rate = midRate(rates, from, to);
    if (!rate || from === to) return out(state, reply('ask', say(lang, 'amountNeed')));
    let unit = 1;
    while (rate * unit < 1 && unit < 10000) unit *= 10;
    return out(state, reply('amount', say(lang, 'rateToday')(unit, from, roundMoney(rate * unit), to, rates.date, lang), { topic: 'rate' }));
  } else if ((p.priceCheck && !p.airport && !p.command) ||
    (p.amounts.length === 1 && !p.airport && !p.terminal && !p.command && !p.topic)) {
    // Ask for what's missing, with an example in this airport's currency
    if (p.amounts.length === 1) state.lastAmount = { amount: p.amounts[0].amount, currency: p.amounts[0].currency };
    // Only an amount, no offer ("$100", "5000 rupees"): the fair amount for it, so the same question is never asked twice
    const only = p.amounts.length === 1 && !p.priceCheck ? state.lastAmount : null;
    // (no airport yet: in rupees, so the airport question isn't asked twice)
    const to = only && (local && local !== only.currency ? local : (only.currency !== 'INR' ? 'INR' : null));
    if (only && to) {
      const fair = roundMoney(only.amount * midRate(rates, only.currency, to));
      return out(state, reply('amount', say(lang, 'amountFair')(only.amount, only.currency, fair, to, lang), { amount: { amount: only.amount, from: only.currency, to, fair } }));
    }
    if (only && !local && state.expecting !== 'airport') { Object.assign(state, { mode: 'ask', expecting: 'airport' }); return out(state, reply('ask', say(lang, 'askAirport'))); }
    if (state.lastAmount && local && local !== state.lastAmount.currency) {
      return out(state, reply('ask', say(lang, 'askOffer')(state.lastAmount, local, lang)));
    }
    return out(state, reply('ask', priceExample(lang, local, rates)));
  }

  // 5. Outside our scope: say what we do, and hand the question to staff (never guess a location)
  if (p.offtopic && ((p.offtopic === 'lostbag' && p.bagTrouble) || !(p.stage && (state.expecting === 'stage' || p.progress || p.atPlace)))) {   // a lost or broken bag is never route progress
    const where = p.airport || state.airport;
    // "Where is my luggage?": general guidance (no airport facts) and the baggage card; the place is kept
    if (p.offtopic === 'lostbag') return out(state, reply('offtopic', say(lang, p.bagTrouble ? 'bagTrouble' : 'luggage'), { staff: { intent: 'lostbag', airport: where } }));
    if (!where) {
      // At the very start: apologise, then ask which airport (a card needs the airport's language)
      Object.assign(state, { mode: 'ask', expecting: 'airport' });
      return out(state, reply('offtopic', say(lang, 'offtopicStart')));
    }
    const staff = { intent: p.offtopic, airport: where };
    return out(state, reply('offtopic', say(lang, 'offtopic'), { staff }));
  }

  // "How many / which exchange counters are here?" → every counter we list for this terminal
  if (p.topic === 'counters') {
    state.dest = 'exchange';
    if (!state.airport) {
      Object.assign(state, { mode: 'ask', expecting: 'airport' });
      return out(state, reply('ask', say(lang, 'askAirport')));
    }
    const a = data.airports[state.airport];
    const terms = terminalsOf(data, state.airport);
    if (terms.length === 1) state.terminal = terms[0];
    if (!state.terminal) {
      Object.assign(state, { mode: 'ask', expecting: 'terminal' });
      return out(state, reply('ask', askTerminal(lang, a)));
    }
    const list = rankCounters(a, state.terminal);
    const items = list.map((c) => ({ name: pick(c.name, lang), location: pick(c.location, lang), quality: c.quality }));
    if (!items.length) return out(state, reply('info', say(lang, 'countersNone')(nameHere()), { topic: 'counters', counters: [] }));
    let text = say(lang, 'countersList')(nameHere(), items);
    if (state.mode !== 'route') {
      // Offer to guide them to the first one
      Object.assign(state, { mode: 'confirm', expecting: 'confirm', confirmed: false, step: 0 });
      text += ' ' + say(lang, 'countersGuide')(items[0].name);
    }
    return out(state, reply('info', text, { topic: 'counters', counters: items }));
  }

  // 6. "Where is the ATM?": the place, from our data only; otherwise the safe answer and a card
  if (p.topic === 'atmwhere') {
    const a = state.airport ? data.airports[state.airport] : null;
    const here = a && state.terminal && a.atms && a.atms[state.terminal];
    if (here) return out(state, reply('info', say(lang, 'atmHere')(pick(here, lang)), { topic: 'atmwhere' }));
    const name = a ? pick(a.name, lang) + (state.terminal && state.terminal !== 'MAIN' ? ' ' + terminalLabel(state.terminal, lang) : '') : null;
    return out(state, reply('info', say(lang, 'atmUnknown')(name), { topic: 'atmwhere', staff: { intent: 'atm', airport: state.airport } }));
  }
  if (p.topic === 'apphelp') return out(state, reply('info', say(lang, 'info').apphelp, { topic: 'apphelp' }));

  // "It's 2 am, is a counter open?": the 24-hour counters we list for this terminal, else the safe answer
  if (p.topic === 'latenight') {
    const a = state.airport ? data.airports[state.airport] : null;
    const open = a && state.terminal ? a.counters.filter((c) => c.terminal === state.terminal && c.open24) : [];
    if (open.length) return out(state, reply('info', say(lang, 'latenight24')([...new Set(open.map((c) => pick(c.name, lang)))].join(', ')), { topic: 'latenight' }));
    return out(state, reply('info', say(lang, 'info').latenight, { topic: 'latenight' }));
  }
  // "Is this counter before or after immigration?": landside / airside from our data, per counter
  if (p.topic === 'beforeafter') {
    const a = state.airport ? data.airports[state.airport] : null;
    if (!a || !state.terminal) return out(state, reply('ask', say(lang, 'beforeAfterNoTerm'), { topic: 'beforeafter' }));
    const items = rankCounters(a, state.terminal).slice(0, 3).map((c) => ({ name: pick(c.name, lang), side: c.side }));
    if (!items.length) return out(state, reply('info', say(lang, 'countersNone')(nameHere()), { topic: 'beforeafter' }));
    return out(state, reply('info', say(lang, 'beforeAfter')(items), { topic: 'beforeafter' }));
  }

  // Advice topics: one-off answers keep the current flow; lists are read one tip at a time
  if (p.topic && INFO_TOPICS.includes(p.topic)) {
    if (p.topic in INFO_STAFF) {
      const staff = { intent: INFO_STAFF[p.topic] || state.dest || 'exchange', airport: state.airport };
      return out(state, reply('info', say(lang, 'info')[p.topic], { topic: p.topic, staff }));
    }
    // Official things (visa): apologise first, then point to the official source
    const lead = p.topic === 'visa' || p.topic === 'customs' ? say(lang, 'sorry') + ' ' : '';
    return out(state, reply('info', lead + say(lang, 'info')[p.topic], { topic: p.topic }));
  }
  if (p.topic && LIST_TOPICS[p.topic]) {
    return out(state, startTips(state, LIST_TOPICS[p.topic]));
  }

  // Answer to "Do you need a taxi?" (after "I want a car") or "Anything before that?" (after "go to my hotel")
  if (state.expecting === 'taxiyes' || state.expecting === 'beforetaxi') {
    const asked = state.expecting;
    state.expecting = null;
    const yes = p.yesno === 'yes' || p.command === 'next';
    if (!p.intent && !p.airport && !p.terminal && (yes || p.yesno === 'no')) {
      if ((asked === 'taxiyes' && yes) || (asked === 'beforetaxi' && p.yesno === 'no')) {
        p.intent = 'taxi'; p.command = null;                   // on to the taxi flow below
      } else {
        const place = state.airport && state.terminal;
        Object.assign(state, { dest: null, mode: 'ask', expecting: place ? 'need' : (state.airport ? 'terminal' : 'airport') });
        if (asked === 'taxiyes') return out(state, reply('ask', say(lang, 'carNo')));
        return out(state, reply('ask', say(lang, 'askNeedShort')));
      }
    }
  }

  // 7. Answer to "Is that right?"
  let confirmedNow = false;
  if (state.expecting === 'confirm' && !p.airport && !p.terminal) {
    if (p.yesno === 'yes' || p.command === 'next') {
      Object.assign(state, { confirmed: true, expecting: null });
      confirmedNow = true;
    } else if (p.yesno === 'no') {
      Object.assign(state, { prevAirport: state.airport, airport: null, terminal: null, confirmed: false, mode: 'ask', expecting: 'airport', startStage: null });
      return out(state, reply('ask', say(lang, 'confirmNo')));
    } else if (!p.intent && !p.command && !(p.stage && (p.atPlace || p.progress))) {
      if (askedAgain('confirm') >= 2) return out(state, reply('confirm', say(lang, 'tapButtons').confirm), { unknown: true });
      return out(state, reply('confirm', confirmQuestion(state, data)), { unknown: true });
    } else if (p.stage && (p.atPlace || p.progress)) {
      Object.assign(state, { confirmed: true, expecting: null });   // "I'm already in the hall" answers "is that right?"
    }
  }

  // 8. "I don't know where I am" → find airport, terminal, then ask what they can see
  if (p.command === 'lost') {
    state.lost = true;
    if (p.airport) state.airport = p.airport;
    if (p.terminal) state.terminal = p.terminal;
    if (!hasRoute(data, state.airport, state.dest)) state.dest = 'exit';      // lost with no destination: guide them out
  }
  if (state.expecting === 'stage') {
    if (p.stage) {
      const r = currentRoute(state, data);
      const i = r ? stepForStage(r, p.stage) : -1;
      if (r && i >= 0) {
        Object.assign(state, { mode: 'route', step: i, expecting: null, lost: false });
        return out(state, reply('step', say(lang, 'lostFound')(p.stage) + ' ' + stepText(state, r)));
      }
    }
    if (!p.airport && !p.terminal && !p.intent && p.command !== 'next') {
      if (askedAgain('stage') >= 2) {
        // Still can't tell: point to the signs and hand over to staff, instead of asking again
        Object.assign(state, { expecting: null, lost: false, mode: 'info' });
        return out(state, reply('info', say(lang, 'lostGiveUp'), { staff: { intent: 'lost', airport: state.airport } }), { unknown: true });
      }
      return out(state, reply('ask', say(lang, 'lostAskAgain')), { unknown: !p.command });
    }
    // A new airport or terminal ("actually I'm in Dubai") keeps the lost flow going;
    // a new destination or a command means they've moved on.
    state.expecting = null;
    if (p.intent || p.command) state.lost = false;
  }

  if (state.mode !== 'route' && state.airport && state.terminal && p.stage && (p.atPlace || p.progress) &&
      !p.intent && !p.airport && state.expecting !== 'airport' && state.expecting !== 'terminal') {
    const r = currentRoute(state, data);
    let i = r ? stepForStage(r, p.stage) : -1;
    if (r && i >= 0 && p.progress && !p.atPlace) {
      const last = r.steps.map((st) => st.stage).lastIndexOf(p.stage);
      i = Math.min(last + 1, r.steps.length - 1);
      Object.assign(state, { mode: 'route', step: i, expecting: null, lost: false, confirmed: true });
      return out(state, reply('step', say(lang, 'doneAck') + ' ' + stepText(state, r)));
    }
    if (r && i >= 0) {
      Object.assign(state, { mode: 'route', step: i, expecting: null, lost: false, confirmed: true });
      return out(state, reply('step', say(lang, 'lostFound')(p.stage) + ' ' + stepText(state, r)));
    }
  }

  // 9. Step commands while guiding
  const route = currentRoute(state, data);
  // "I'm at the Train to City signs" during a route is a place, not a request for the metro
  const placeNotMetro = p.intent === 'metro' && p.placeTalk && state.mode === 'route';
  const changed = (p.airport && p.airport !== state.airport) || (p.terminal && p.terminal !== state.terminal) ||
    (p.intent && p.intent !== state.dest && !placeNotMetro);
  if (state.mode === 'route' && route && !changed && !state.lost) {
    if (Number.isInteger(p.jumpStep) && p.jumpStep >= 0 && p.jumpStep < route.steps.length) {
      // The AI matched "I'm past the escalators" to one of our steps
      state.step = p.jumpStep;
      return out(state, reply('step', say(lang, 'doneAck') + ' ' + stepText(state, route)));
    }
    if (p.stage && p.atPlace) {
      // "I'm in the hall", "I can see the belts" → carry on from that step.
      // A described place that would send them back ("escalator") loses to a later step that names it.
      let i = stepForStage(route, p.stage);
      const later = i < state.step ? matchStep(route, p.norm, state.step) : -1;
      if (later >= 0) i = later;
      if (i >= 0) {
        state.step = i;
        const lead = later >= 0 ? say(lang, 'doneAck') : say(lang, 'lostFound')(p.stage);
        return out(state, reply('step', lead + ' ' + stepText(state, route)));
      }
    }
    if (!p.command && p.placeTalk && !p.progress && !p.stage && (!p.intent || p.intent === 'metro')) {
      // "I'm at the Train to City signs", "going down the escalator to the basement": match the step's own words
      const i = matchStep(route, p.norm, state.step);
      if (i >= 0 && i !== state.step) {
        state.step = i;
        return out(state, reply('step', say(lang, 'doneAck') + ' ' + stepText(state, route)));
      }
    }
    if (p.progress && p.command !== 'back' && p.command !== 'repeat') {
      // "Taken", "done", "బ్యాగ్ తీసుకున్నాను" → that step is done; give the next one
      let next = state.step + 1;
      if (p.stage) {
        const last = route.steps.map((st) => st.stage).lastIndexOf(p.stage);
        if (last >= 0) next = Math.max(next, last + 1);
      }
      if (next >= route.steps.length) return out(state, finishRoute(state, route, lang));
      state.step = next;
      return out(state, reply('step', say(lang, 'doneAck') + ' ' + stepText(state, route)));
    }
    if (p.command === 'cantfind') {
      return out(state, reply('fallback', say(lang, 'cantFind')(pick(route.fallback, lang))));
    }
    if (p.command === 'repeat') return out(state, reply('step', stepText(state, route)));
    if (p.command === 'back') {
      if (state.step === 0) return out(state, reply('step', say(lang, 'atStart') + ' ' + stepText(state, route)));
      state.step -= 1;
      return out(state, reply('step', stepText(state, route)));
    }
    if (p.command === 'next') {
      if (state.step + 1 >= route.steps.length) return out(state, finishRoute(state, route, lang));
      state.step += 1;
      return out(state, reply('step', stepText(state, route)));
    }
    if (!p.airport && !p.terminal && !p.intent) {
      return out(state, reply('help', capabilities(lang)), { unknown: true });
    }
  }
  if (state.mode === 'done' && (p.command === 'repeat' || p.command === 'back') && route) {
    state.mode = 'route';
    state.step = route.steps.length - 1;
    return out(state, reply('step', stepText(state, route)));
  }

  // "Not found" / "can't find" with no route running: what can't they find? (Money exchange / SIM card / Taxi)
  if (p.command === 'cantfind' && state.mode !== 'route' && !p.airport && !p.terminal && !p.intent && !p.offtopic) {
    state.expecting = 'cantchoice';
    return out(state, reply('ask', say(lang, 'cantWhat').ask, { topic: 'cantwhat' }));
  }

  // 10. Fill in airport, terminal and destination
  const understood = p.airport || p.terminal || p.intent || state.lost || confirmedNow;
  if (!understood && state.expecting === 'need') {
    if (askedAgain('need') >= 2) return out(state, reply('ask', say(lang, 'tapButtons').need), { unknown: true });
    return out(state, reply('ask', say(lang, 'askNeedShort')), { unknown: true });
  }
  if (!understood) {
    if (state.expecting === 'airport') {
      if (askedAgain('airport') >= 2) return out(state, reply('ask', say(lang, 'tapButtons').airport), { unknown: true });
      return out(state, reply('ask', say(lang, 'unknown') + ' ' + say(lang, 'askAirport')), { unknown: true });
    }
    if (state.expecting === 'terminal') {
      const a = data.airports[state.airport];
      if (askedAgain('terminal') >= 2) return out(state, reply('ask', say(lang, 'tapButtons').terminal), { unknown: true });
      return out(state, reply('ask', askTerminal(lang, a)), { unknown: true });
    }
    return out(state, reply('unknown', capabilities(lang)), { unknown: true });
  }

  if (p.airport && p.airport !== state.airport) {
    // A different airport makes the old terminal meaningless — unless the user
    // gave the terminal first ("terminal 1 paise" … "Dubai").
    if (state.airport) state.terminal = null;
    state.airport = p.airport;
    state.confirmed = false;
  }
  if (p.terminal && p.terminal !== state.terminal) { state.terminal = p.terminal; state.confirmed = false; }
  if (p.intent) state.dest = p.intent;
  if (p.intent && p.stage && p.atPlace) state.startStage = p.stage;   // "…exchange, I'm in the arrival hall"
  state.step = 0;

  if (!state.airport && p.terminal && state.prevAirport && terminalsOf(data, state.prevAirport).includes(p.terminal)) {
    state.airport = state.prevAirport;           // "No" → "terminal 3": same airport, other terminal
  }
  if (!state.airport) {
    Object.assign(state, { mode: 'ask', expecting: 'airport' });
    return out(state, reply('ask', state.lost ? say(lang, 'lostAskAirport') : say(lang, 'askAirport')));
  }
  const airport = data.airports[state.airport];
  const name = pick(airport.name, lang);

  // SIM / taxi / metro where we have no step-by-step route: short safe answer + staff card
  if (state.dest && !hasRoute(data, state.airport, state.dest)) {
    Object.assign(state, { mode: 'info', expecting: null });
    const approx = approxLine(data, state.airport, state.dest, lang);
    return out(state, reply('info', say(lang, 'noRouteDest')(state.dest, name) + (approx ? ' ' + approx : ''), { staff: { intent: state.dest, airport: state.airport } }));
  }

  const terms = terminalsOf(data, state.airport);
  if (terms.length === 1) state.terminal = terms[0];
  if (state.terminal && !terms.includes(state.terminal)) {
    Object.assign(state, { terminal: null, mode: 'ask', expecting: 'terminal' });
    return out(state, reply('ask', askTerminal(lang, airport, true)));
  }
  if (!state.terminal) {
    const again = prev.expecting === 'terminal' && prev.airport === state.airport;
    Object.assign(state, { mode: 'ask', expecting: 'terminal' });
    if (again && askedAgain('terminal') >= 2) return out(state, reply('ask', say(lang, 'tapButtons').terminal));
    return out(state, reply('ask', askTerminal(lang, airport)));
  }

  // No destination yet ("I landed in Dubai", "T3", "yes"): ask what they need first, never assume money exchange
  if (!state.dest && !state.lost) {
    const place = pick(airport.name, lang) + (state.terminal !== 'MAIN' ? ', ' + terminalLabel(state.terminal, lang) : '');
    Object.assign(state, { mode: 'ask', expecting: 'need', confirmed: true });
    return out(state, reply('ask', say(lang, 'askNeed')(place)));
  }

  // Before guiding anyone anywhere: "Dubai, Terminal 3. Is that right?"
  if (!state.confirmed) {
    // Same place asked about again and again: point to the buttons instead of a third time
    const again = prev.expecting === 'confirm' && prev.airport === state.airport && prev.terminal === state.terminal;
    Object.assign(state, { mode: 'confirm', expecting: 'confirm' });
    if (again && askedAgain('confirm') >= 2) return out(state, reply('confirm', say(lang, 'tapButtons').confirm));
    return out(state, reply('confirm', confirmQuestion(state, data)));
  }

  // Lost: airport and terminal known, now one question about what they can see
  if (state.lost) {
    Object.assign(state, { mode: 'lost', expecting: 'stage' });
    return out(state, reply('ask', say(lang, 'lostAsk')));
  }

  // 11. Everything known: build the route and read the first step
  const r = buildRoute(data, state.airport, state.terminal, state.dest);
  if (!r) {
    state.mode = 'ask';
    return out(state, reply('ask', say(lang, 'noRoute')));
  }
  Object.assign(state, { mode: 'route', expecting: null });
  // A terminal with no listed counter still gets its route: ATM or the other terminal
  const intro = say(lang, r.counter || state.dest !== 'exchange' ? 'intro' : 'introPlain')(r, lang);   // (exit: "Route to the way out")
  // They said where they already are: start there, not at step 1
  let found = '';
  if (state.startStage) {
    const i = stepForStage(r, state.startStage);
    if (i > 0) { state.step = i; found = ' ' + say(lang, 'lostFound')(state.startStage); }
    state.startStage = null;
  }
  const safety = state.dest === 'taxi' ? ' ' + say(lang, 'taxiSafety') : '';
  // Asked for the price: the route first, the approximate price at its last step
  const priceFirst = state.priceAsk && state.priceAsk === state.dest ? say(lang, 'priceFirst')[state.dest] + ' ' : '';
  state.priceAsk = null;
  return out(state, reply('step', priceFirst + intro + safety + found + ' ' + stepText(state, r), { intro }));
}

export { terminalLabel };

/** What to keep on the phone so a refresh carries on where they were. */
export function snapshot(state) {
  return {
    v: 1, at: Date.now(), lang: state.lang, airport: state.airport, terminal: state.terminal, dest: state.dest,
    mode: state.mode, step: state.step, confirmed: state.confirmed, lastAmount: state.lastAmount || null, expecting: state.expecting || null,
    lastStaff: state.lastStaff || null,
  };
}

/**
 * After a refresh: the saved trip (if recent and valid) and, mid-route, "Continuing from step X. …".
 * Returns null when there's nothing to restore.
 */
export function restore(saved, data, now = Date.now()) {
  if (!saved || saved.v !== 1 || !saved.airport || !data.airports[saved.airport]) return null;
  if (!(now - saved.at < 12 * 60 * 60 * 1000)) return null;                 // older than 12 hours: start fresh
  const state = { ...initialState(saved.lang || 'hi-IN'), airport: saved.airport, dest: saved.dest || null, lastAmount: saved.lastAmount || null,
    lastStaff: saved.lastStaff && typeof saved.lastStaff.intent === 'string' ? { intent: saved.lastStaff.intent, airport: data.airports[saved.lastStaff.airport] ? saved.lastStaff.airport : null } : null };
  if (saved.terminal && terminalsOf(data, saved.airport).includes(saved.terminal)) state.terminal = saved.terminal;
  const r = state.terminal ? buildRoute(data, state.airport, state.terminal, state.dest) : null;
  if (r && saved.mode === 'route' && saved.confirmed) {
    Object.assign(state, { mode: 'route', confirmed: true, step: Math.max(0, Math.min(r.steps.length - 1, saved.step | 0)) });
    return { state, reply: reply('step', say(state.lang, 'resumeAll') + ' ' + say(state.lang, 'resumeLead')(state.step + 1) + ' ' + stepText(state, r)) };
  }
  if (state.terminal && saved.confirmed) state.confirmed = true;
  // Waiting for an answer (what they need, terminal, yes/no): ask it again after the refresh
  if (['need', 'terminal', 'confirm'].includes(saved.expecting) && (saved.expecting !== 'need' || state.terminal)) {
    Object.assign(state, { mode: saved.mode || 'ask', expecting: saved.expecting });
  }
  return { state, reply: null };
}

/**
 * FAQ questions with a real answer here: each is tried on a copy of the state (nothing changes).
 * Hidden if the guide would not understand it, or would only say "no directions yet" (SIM / taxi without a route).
 * No airport yet: all are shown (the guide asks which airport first).
 */
export function faqFor(state, questions, data, rates) {
  if (!state.airport) return questions.slice();
  return questions.filter((q) => {
    const o = handle({ ...state, expecting: null, mode: state.mode === 'tips' ? 'info' : state.mode }, q, data, rates, { keepLang: true });
    const noDirections = o.reply.kind === 'info' && o.reply.staff && ['sim', 'taxi'].includes(o.reply.staff.intent) && o.state.mode !== 'route' &&
      o.reply.text.startsWith(say(o.state.lang, 'noRouteDest')(o.reply.staff.intent, pick(data.airports[state.airport].name, o.state.lang)));
    return !['unknown', 'offtopic'].includes(o.reply.kind) && !noDirections;
  });
}

// ---------- Previous chat ----------
// Up to 30 earlier lines (plus the answer on screen now); Start over keeps them, only Clear chat empties them.
export const HISTORY_EARLIER = 30;
export const addToHistory = (history, entry) => (history || []).concat(entry).slice(-(HISTORY_EARLIER + 1));
export const clearHistory = (history) => (history || []).slice(-1);   // keeps only the answer on screen now

