// main.js — the screen, the microphone ("Hear") and the voice ("Speak back").
// The thinking lives in js/dialog.js; this file only wires it to the page.

import { handle, initialState, currentRoute, stepText, snapshot, restore, afterEmergencyCard, emergencyMenu, emergencyPick, faqFor, addToHistory, clearHistory, HISTORY_EARLIER } from './js/dialog.js';
import { parse, score } from './js/parser.js';
import { ui, say, terminalLabel, currencyName, staffLines, STAFF_VOICE, STAFF_DIR, speakable, LANG_TIP, tipList, spokenName } from './js/phrases.js';
import { formatMoney, pickRates } from './js/price.js';
import { pick, short } from './js/text.js';
import { createListener, relistenDelayMs, listenAgainAfterSilence, MAX_SILENT_ROUNDS } from './js/listen.js';
import { formToParsed, buildContext } from './js/understand.js';
import { buildRoute } from './js/decide.js';
import { inrLines, inrShortLabel } from './js/inr.js';
import { createReadyGate } from './js/ready.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

const app = {
  state: initialState(store.get('lang') || 'hi-IN'),
  data: null,
  rates: null,
  config: { naturalVoice: false, aiUnderstanding: false },
  lastReply: null,
  lastPrice: null,
  heard: '',
  status: 'idle',           // idle | listening | speaking | thinking
  loadFailed: false,
};
// Sentences that arrive before the airport data has loaded wait here and are answered once it is ready
const gate = createReadyGate();

// ---------- Loading: data, rates (live with silent fallback), upgrades ----------
async function getJSON(url, ms = 4000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

async function load() {
  // The guide's own data: allow a slow first visit up to 15 s (rates and upgrades keep their short limits)
  const data = await getJSON('data/airports.json', 15000);
  try { data.inr = await getJSON('data/inr.json', 15000); } catch { data.inr = null; }   // no file: every counter shows ❔
  try {
    const live = await getJSON('/api/rates');
    if (!live || !live.rates || !live.rates.AED) throw new Error('bad rates');
    let saved = null;
    try { saved = JSON.parse(store.get('rates') || 'null'); } catch { /* ignore */ }
    app.rates = pickRates(live, saved);   // the server's sample never replaces newer live rates saved here
    if (live.source === 'live') store.set('rates', JSON.stringify(live));   // newest rates stay on the phone
  } catch {
    // Offline or no server: the last live rates this phone saw, else the bundled sample
    let saved = null;
    try { saved = JSON.parse(store.get('rates') || 'null'); } catch { /* ignore */ }
    app.rates = saved && saved.rates ? { ...saved, source: 'saved' } : { ...(await getJSON('data/rates-sample.json')), source: 'sample' };
  }
  app.data = data;            // only now is the guide ready (airports, counters and rates all loaded)
  try { app.config = await getJSON('/api/config', 2500); } catch { /* no server: no upgrades */ }
  // Which commit this deploy came from (build.json is written at deploy time; absent when run locally)
  getJSON('build.json', 2500).then((b) => { if (b && b.commit) $('build').textContent = 'build ' + b.commit; }).catch(() => {});
  // Warm the AI route up now, so the first sentence isn't slow (no AI call is made)
  if (app.config.aiUnderstanding && navigator.onLine !== false) {
    fetch('/api/understand', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"warmup":true}' }).catch(() => {});
  }
}

// ---------- Speak back ----------
const synth = window.speechSynthesis;
let voices = [];
function loadVoices() { voices = synth ? synth.getVoices() : []; }
if (synth) { loadVoices(); synth.onvoiceschanged = loadVoices; }

/** Best installed voice for "hi-IN": exact match, then same language, prefer Google voices. */
function voiceFor(lang) {
  const l = short(lang);
  const exact = voices.filter((v) => v.lang.replace('_', '-').toLowerCase() === lang.toLowerCase());
  const same = voices.filter((v) => v.lang.toLowerCase().startsWith(l));
  const list = exact.length ? exact : same;
  return list.find((v) => /google/i.test(v.name)) || list[0] || null;
}

let audioEl = null;
let speakToken = 0;

function stopSpeaking() {
  speakToken++;
  if (synth) synth.cancel();
  if (audioEl) { audioEl.pause(); audioEl = null; }
}

/** "Speak slower" on: 0.7 of the normal rate; off: normal. */
const SLOWER_RATE = 0.7;
function speechRate(base) { return base * ($('slower').checked ? SLOWER_RATE : 1); }

/** Speak text in the chosen language, a sentence at a time (long utterances get cut off in Chrome). */
async function speak(text, lang, { keepNotice = false } = {}) {
  // The mic is always off while the guide talks, so it never hears itself.
  muteMic();
  stopSpeaking();
  const token = ++speakToken;
  text = spokenName(text, lang);   // "JesTiny" is said "Jes-tiny"; the screen keeps the real spelling
  setStatus('speaking');
  const done = () => { if (token === speakToken) { setStatus('idle'); afterSpeaking(text, true); } };

  // Optional upgrade: natural voice from the server, if its key is set.
  if (app.config.naturalVoice) {
    try {
      const r = await fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, lang }) });
      if (r.ok) {
        const { audio } = await r.json();
        if (token !== speakToken) return;
        audioEl = new Audio('data:audio/wav;base64,' + audio);
        audioEl.playbackRate = speechRate(1);
        audioEl.onended = done; audioEl.onerror = done;
        await audioEl.play();
        return;
      }
    } catch { /* fall back to the browser voice */ }
  }

  // Chrome loads its voice list a moment after the page opens.
  if (synth && !voices.length) {   // wait for the voice list, at most 0.8 s (usually much less)
    await new Promise((r) => { const t = setTimeout(r, 800); synth.addEventListener('voiceschanged', () => { clearTimeout(t); r(); }, { once: true }); });
    loadVoices();
  }
  if (token !== speakToken) return;
  const voice = voiceFor(lang);
  if (!synth || !voice) {
    showNotice(ui(lang).noVoiceOut);
    setStatus('idle');
    afterSpeaking(text, false);     // no voice: hands-free waits the reading time (1 s per 15 words, at least 4 s) + 3 s
    return;
  }
  if (!keepNotice) showNotice('');
  const parts = text.split(/(?<=[.!?।])\s+/).filter(Boolean);
  parts.forEach((part, i) => {
    const u = new SpeechSynthesisUtterance(part);
    u.lang = voice.lang; u.voice = voice;
    u.rate = speechRate(short(lang) === 'en' ? 1 : 0.95);   // "Speak slower": 0.7 of the normal rate
    if (i === parts.length - 1) { u.onend = done; u.onerror = done; }
    synth.speak(u);
  });
}

// ---------- Hear ----------
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;

/**
 * Speech recognition runs online. Without a connection, say so ONCE (spoken + shown), then only
 * the small offline banner: a later mic tap flashes it, nothing is spoken again.
 */
let offlineWarned = false;
function showOfflineBanner(on, flash = false) {
  const b = $('offlineBanner');
  b.textContent = ui(app.state.lang).offlineBanner;
  b.hidden = !(on && navigator.onLine === false);   // only when the phone is really offline
  if (on && flash) { b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash'); }
}
function voiceOffline() {
  // The speech service failed but the phone is online: no offline warning, just try again
  if (navigator.onLine !== false) { showOfflineBanner(false); showNotice(ui(app.state.lang).micAgain); return; }
  showOfflineBanner(true, offlineWarned);
  openTypePanel(false);              // offline: typing still works
  const msg = say(app.state.lang, 'voiceNeedsNet');
  showNotice(msg);                   // every mic tap offline: the warning + use the buttons or type
  if (offlineWarned) return;
  offlineWarned = true;
  speak(msg, app.state.lang, { keepNotice: true });
}

const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
/** Bring the answer box into view (after Money tips / Traps to avoid). */
function showAnswer() { document.querySelector('.talk').scrollIntoView({ block: 'start', behavior: smooth() }); }
/** The type box panel above the bottom buttons. */
// Side-bar panels: only one open at a time; tapping the same icon again closes it
const PANELS = { typePanel: 'railKeys', quickPanel: 'railQuick', tipsPanel: 'railTips' };
function closePanels(except) {
  if (except !== 'tipsPanel') { $('faqList').hidden = true; $('tFaq').setAttribute('aria-expanded', 'false'); }
  for (const [panel, icon] of Object.entries(PANELS)) {
    if (panel === except) continue;
    $(panel).hidden = true; $(icon).setAttribute('aria-expanded', 'false');
  }
}
function togglePanel(panel) {
  const open = $(panel).hidden;
  closePanels(open ? panel : null);
  $(panel).hidden = !open; $(PANELS[panel]).setAttribute('aria-expanded', String(open));
  return open;
}
function openTypePanel(focus = true) {
  closePanels('typePanel');
  $('typePanel').hidden = false; $('railKeys').setAttribute('aria-expanded', 'true');
  if (focus) $('typeInput').focus();
}
function closeTypePanel() { $('typePanel').hidden = true; $('railKeys').setAttribute('aria-expanded', 'false'); }
// A side-bar tap can scroll the page and make the phone's address bar slide in, which moves the bottom
// buttons under the finger: ignore taps on the bottom buttons for a moment after a side-bar tap.
let railTapAt = 0;
const bottomGuard = (fn) => (e) => { if (Date.now() - railTapAt < 700) { e.preventDefault(); return; } fn(e); };

function startListening(auto = false) {
  if (!Recognition) { showNotice(ui(app.state.lang).noVoiceIn); return; }
  if (navigator.onLine === false) { voiceOffline(); return; }
  stopSpeaking();                 // a tap on the mic interrupts the guide
  muteMic();
  showNotice('');
  if (app.config.aiUnderstanding) fetch('/api/health').catch(() => {});   // wake the server while they talk
  // One tap = one session: waits up to 8 s for the first word, stops 2 s after the
  // last one (1 s when it's already a complete request), restarts the engine when Android cuts it short. Second tap = done.
  const l = createListener({
    Recognition,
    lang: app.state.lang,
    onState: (st) => { if (st === 'listening') setStatus('listening'); else if (app.status === 'listening') setStatus('idle'); },
    onInterim: (text) => { if (app.status === 'listening') showHeard(text, true); },
    isComplete: (text) => rulesUnderstood(handle(app.state, text, app.data, app.rates, {}), text),   // a complete request: 1 s of quiet is enough
    onDone: (alts, info) => {
      if (rec === l) rec = null;
      if (info && info.error === 'denied') showNotice(ui(app.state.lang).noVoiceIn);
      if (info && info.error === 'network') { setTimeout(voiceOffline, 0); return; }
      if (alts) { app.silentRounds = 0; submit(bestAlternative(alts)); return; }   // heard: the answer shows as soon as it's ready
      if (info && info.error) return;
      // Heard nothing: stop quietly (never the help card). Hands-free tries one more round, then waits for a tap.
      app.silentRounds = (app.silentRounds || 0) + 1;
      if (auto && $('handsFree').checked && listenAgainAfterSilence(app.silentRounds)) { relisten(400); return; }
      showNotice(ui(app.state.lang).micAgain);
    },
  });
  rec = l;
  l.start();
}

/** Hands-free: open the mic by itself after ms (a tap anywhere cancels the wait). */
function relisten(ms) {
  clearTimeout(relistenTimer);
  relistenTimer = setTimeout(() => { if (app.status === 'idle' && !rec) startListening(true); }, ms);
}

/** Second tap: stop now and keep what was heard. */
function stopListening() { if (rec) rec.finish(); }

/** Switch the mic off and throw away anything half-heard (used before the guide speaks). */
let relistenTimer = null;
function muteMic() {
  clearTimeout(relistenTimer);
  if (!rec) return;
  const r = rec;
  rec = null;
  r.cancel();
  if (app.status === 'listening') setStatus('idle');
}

/** The speech engine offers a few guesses; keep the one we understand best. */
function bestAlternative(alts) {
  const ctx = { expecting: app.state.expecting };
  let best = alts[0], bestScore = -1;
  for (const a of alts) {
    const s = score(parse(a, ctx));
    if (s > bestScore) { best = a; bestScore = s; }
  }
  return best;
}

/** Hands-free: after the guide finishes talking, listen for "next / repeat / can't find". */
function afterSpeaking(text = '', readAloud = true) {
  if (!$('staffCard').hidden) return;      // the card is open: someone is reading it, don't listen
  if (app.listenAfter) {                   // "What's happening?" after the emergency card: the mic is ready
    app.listenAfter = false;
    if (navigator.onLine !== false && Recognition && app.micUsed) {
      clearTimeout(relistenTimer);
      relistenTimer = setTimeout(() => { if (app.status === 'idle' && !rec) startListening(); }, 400);
    }
    else $('micBtn').focus();
    return;
  }
  if (navigator.onLine === false) return;  // offline: no hands-free mic (it would only hit the offline warning)
  const waiting = ['route', 'ask', 'lost', 'confirm', 'tips'].includes(app.state.mode);
  if (!($('handsFree').checked && waiting && Recognition && app.micUsed)) return;
  if ((app.silentRounds || 0) >= MAX_SILENT_ROUNDS) return;   // 2 silent rounds in a row: wait for a tap
  // Reading time: 3 s after the answer is read (or after its reading time when there is no voice)
  relisten(relistenDelayMs(text, readAloud ? Date.now() - (app.shownAt || 0) : 0));
}

// ---------- Keep the trip on the phone, so a refresh carries on (start over clears it) ----------
function rememberTrip() {
  try {
    if (!app.state.airport && !(app.history || []).length) store.set('trip', '');
    else store.set('trip', JSON.stringify({ ...snapshot(app.state), history: app.history || [] }));
  } catch { /* private mode: nothing saved */ }
}

// ---------- One turn: text in → reply out ----------
/**
 * The rules understood the sentence: a real answer, not the generic menu or "say it another way".
 * A long sentence (over 5 words) that the rules can only answer with a question back still goes
 * to the AI ("I only want to change half a dollar", "terminal 3 to terminal 1").
 */
function rulesUnderstood(out, text = '') {
  if (!out || !out.reply || out.unknown || ['unknown', 'fallback'].includes(out.reply.kind) || out.reply.topic === 'sameagain') return false;
  return !(out.reply.kind === 'ask' && String(text).trim().split(/\s+/).length > 5);
}

async function submit(text, opts = {}) {
  app.silentRounds = 0;                                       // the person is back: hands-free may listen again
  text = String(text || '').trim();
  if (!text) return;
  // Still loading: keep the sentence, show "Getting ready…", answer it as soon as the data is ready
  if (!gate.ready) {
    gate.run(submit, text, opts);
    app.heard = text;
    render();
    showHeard(text, false);
    return;
  }
  app.listenAfter = false;
  app.heard = text;
  showHeard(text, false);
  const before = app.state;
  const greetShown = !app.lastReply || !!app.lastReply.greet;
  const keepLang = !!opts.keepLang;                           // a button press keeps the language; speech or typing sets it
  let out = handle(before, text, app.data, app.rates, { keepLang });   // the rules: always ready, also offline

  // The rules understood it: answer straight away (no AI call, no wait).
  // Otherwise, with an AI key, the AI fills in our fixed form with the conversation so far;
  // the answer still comes from our own data via the same dialog.
  // No key, offline, or no answer within 2.5 seconds: the rules' reply stands.
  if (app.config.aiUnderstanding && navigator.onLine !== false && !rulesUnderstood(out, text)) {
    setStatus('thinking');
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 2500);
      const r = await fetch('/api/understand', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl.signal,
        body: JSON.stringify({ text, lang: out.state.lang, context: buildContext(before, app.data, app.lastReply, buildRoute) }),
      });
      clearTimeout(timer);
      if (r.ok) {
        const { form } = await r.json();
        const parsed = formToParsed(form, out.parsed, before);
        if (parsed) {
          const ai = handle(before, text, app.data, app.rates, { parsed, keepLang });
          if (!ai.unknown) out = ai;
        }
      }
    } catch { /* timeout or offline: keep the rules' reply */ }
    if (app.status === 'thinking') setStatus('idle');
  }
  // A task starts (a route, a tips list or the staff card): fold Previous chat away; the arrow reopens it
  const taskStarts = out.reply.kind === 'staff' || (out.state.mode === 'route' && (before.mode !== 'route' || before.dest !== out.state.dest)) ||
    (out.state.mode === 'tips' && out.state.tips && (before.mode !== 'tips' || !before.tips || before.tips.key !== out.state.tips.key));
  if (taskStarts) $('history').open = false;
  app.state = out.state;
  app.lastReply = out.reply;
  if (out.state.lang !== before.lang) store.set('lang', out.state.lang);   // the reply follows the language they used
  // The conversation, kept for a refresh (last 20 turns)
  // The conversation, kept for a refresh: up to 30 earlier lines. Start over keeps it (only Clear chat empties it).
  app.history = addToHistory(app.history, { you: text, guide: out.reply.text });
  // Every airport change (dropdown, voice or typed) leaves a short line in Previous chat
  if (out.state.airport && out.state.airport !== before.airport) {
    const a = app.data.airports[out.state.airport], last = app.history[app.history.length - 1];
    app.history = addToHistory(app.history.slice(0, -1), { note: ui(out.state.lang).airportChanged(pick(a.name, out.state.lang), out.state.airport) }).concat(last);
  }
  // After Start over, the greeting shows again above the reply
  if (out.parsed && out.parsed.command === 'restart') app.lastReply = { ...out.reply, greet: true };
  // Choosing an airport while the greeting shows keeps it, and line 2 names the new airport
  else if (greetShown && out.state.airport && out.state.airport !== before.airport && out.state.mode === 'ask') app.lastReply = { ...out.reply, greet: true };
  rememberTrip();
  if (out.reply.kind === 'price') app.lastPrice = out.reply.price;
  if (out.parsed && out.parsed.command === 'restart') app.lastPrice = null;

  render();
  app.shownAt = Date.now();                                   // the reading time counts from here
  if (app.lastReply.staff) {
    // "ask staff": read the card out. A "not available here" answer: speak it, card opens quietly.
    openStaffCard(app.lastReply.staff, app.lastReply.kind === 'staff');
    if (app.lastReply.kind === 'staff') return;
  }
  speak(app.lastReply.text, app.state.lang);
}

/** Show (and say) a reply made here, not from words: the Emergency menu and its buttons. */
function showLocal(r) {
  app.state = r.state; app.lastReply = r.reply;
  app.history = addToHistory(app.history, { you: '', guide: r.reply.text });
  rememberTrip();
  render();
  if (r.reply.staff) { openStaffCard(r.reply.staff, r.reply.kind === 'staff'); if (r.reply.kind === 'staff') return; }
  speak(r.reply.text, app.state.lang);
}

// ---------- Ask-staff card ----------
let staffShown = null;          // { intent, airport }

function openStaffCard(staff, readAloud) {
  staffShown = { ...staff };
  renderStaffCard();
  $('staffCard').hidden = false;
  $('staffClose').focus();
  if (readAloud) speakStaff();
}

function staffCardLines() {
  const airportLang = staffShown.airport ? app.data.airports[staffShown.airport].staffLanguage : null;
  return staffLines(staffShown.intent, airportLang, app.state.lang);
}

function renderStaffCard() {
  if (!staffShown) return;
  const L = ui(app.state.lang);
  const lines = staffCardLines();
  const local = lines.length > 1 ? lines[0] : null;
  const en = lines[lines.length - 1];
  $('staffCardTitle').textContent = L.staffTitle;
  $('staffLocal').hidden = !local;
  if (local) {
    $('staffLocal').textContent = local.text;
    $('staffLocal').lang = local.lang;
    $('staffLocal').dir = STAFF_DIR[local.lang] || 'ltr';
  }
  $('staffEn').textContent = en.text;
  $('staffEn').lang = 'en';
  $('staffSpeak').textContent = L.readAloud;
  $('staffClose').textContent = L.close;
  $('staffSaved').textContent = L.staffSaved;
  $('staffTip').textContent = L.langTipTitle + ' ' + (LANG_TIP[short(app.state.lang)] || LANG_TIP.en);
  const tabs = $('staffTabs');
  tabs.innerHTML = '';
  // The three main questions, plus whatever else they asked about (toilet, metro, missing bag …)
  const topics = ['exchange', 'sim', 'taxi'];
  if (!topics.includes(staffShown.intent)) topics.push(staffShown.intent);
  topics.forEach((d) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = L.dest[d];
    b.setAttribute('aria-pressed', String(d === staffShown.intent));
    b.onclick = () => { staffShown.intent = d; renderStaffCard(); speakStaff(); };
    tabs.append(b);
  });
}

/** Read the card in the local language if this device has that voice, else in English. */
function speakStaff() {
  if (!staffShown) return;
  const lines = staffCardLines();
  const withVoice = lines.find((l) => voiceFor(STAFF_VOICE[l.lang])) || lines[lines.length - 1];
  speak(speakable(withVoice.text), STAFF_VOICE[withVoice.lang]);
}

function closeStaffCard() {
  const fromEmergency = !$('staffCard').hidden && app.lastReply && app.lastReply.topic === 'emergency';
  $('staffCard').hidden = true;
  staffShown = null;
  stopSpeaking();
  setStatus('idle');
  $('staffBtn').focus();
  if (fromEmergency) {
    // Back to the guide: "What's happening?" with four buttons, and the mic ready
    const r = afterEmergencyCard(app.state);
    app.state = r.state; app.lastReply = r.reply;
    app.history = addToHistory(app.history, { you: '', guide: r.reply.text });
    rememberTrip();
    render();
    app.listenAfter = true;
    speak(r.reply.text, app.state.lang);
  }
}

// ---------- Screen ----------
// Footer panel text (Terms / Privacy / About the data), in the chosen language
function fillInfo(kind) {
  const L = ui(app.state.lang), p = L.info[kind];
  $('infoTitle').textContent = p.title; $('infoClose').setAttribute('aria-label', L.closeInfo);
  const list = $('infoList'); list.innerHTML = '';
  const items = kind === 'about' ? p.items.concat(L.dataUpdated(app.data && app.data.version)) : p.items;
  for (const t of items) { const li = document.createElement('li'); li.textContent = t; list.append(li); }
  const more = $('infoMore'); more.innerHTML = '';
  if (p.more) { const a = document.createElement('a'); a.href = 'https://' + p.more[1]; a.target = '_blank'; a.rel = 'noopener'; a.textContent = p.more[2] || p.more[1]; more.append(p.more[0] ? p.more[0] + ' ' : '', a, p.more[3] || ''); }
}

function setStatus(s) {
  app.status = s;
  const L = ui(app.state.lang);
  const mic = $('micBtn');
  mic.classList.toggle('listening', s === 'listening');
  mic.classList.toggle('speaking', s === 'speaking');
  $('micEar').toggleAttribute('hidden', s !== 'listening');   // (an SVG: use the attribute) the ear shows only while listening, and stops with it
  $('micStatus').textContent = { idle: '', listening: L.listening, speaking: L.speaking, thinking: L.thinking }[s];
  mic.setAttribute('aria-label', $('micStatus').textContent || L.micLabel);
  const sp = $('speakBtn');
  if (sp) { sp.textContent = s === 'speaking' ? '⏹' : '🔊'; sp.classList.toggle('on', s === 'speaking'); sp.setAttribute('aria-label', s === 'speaking' ? L.stopReading : L.readAgain); sp.title = sp.getAttribute('aria-label'); }
}

function showHeard(text, interim) {
  $('heard').hidden = !text;
  $('heardText').textContent = '“' + text + '”' + (interim ? '…' : '');
}

function showNotice(msg) { $('notice').hidden = !msg; $('notice').textContent = msg || ''; }

/** "2026-10" → "October 2026"; "2026-11-27" → "27 Nov 2026", in the app language. */
function checkedDate(value, lang) {
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d || 1);
  return date.toLocaleDateString(lang, d ? { day: 'numeric', month: 'short', year: 'numeric' } : { month: 'long', year: 'numeric' });
}

function render() {
  const { state, data } = app;
  const lang = state.lang;
  const L = ui(lang);
  document.documentElement.lang = short(lang);
  $('offlineBanner').textContent = L.offlineBanner;

  // Earlier in this conversation (also restored after a refresh)
  const hist = (app.history || []).slice(0, -1);
  $('history').hidden = !hist.length;
  $('historyTitle').textContent = L.historyTitle + ' (' + hist.length + ')';
  const hl = $('historyList');
  hl.innerHTML = '';
  for (const h of hist) {
    const li = document.createElement('li');
    if (h.note) { const n = document.createElement('p'); n.className = 'note'; n.textContent = h.note; li.append(n); hl.append(li); continue; }   // e.g. "Airport changed to Dubai (DXB)"
    const you = document.createElement('p'); you.className = 'you'; you.textContent = h.you;
    const guide = document.createElement('p'); guide.className = 'guide'; guide.textContent = h.guide;
    li.append(you, guide); hl.append(li);
  }

  // Language chips
  document.querySelectorAll('#langs .chip').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));

  // Static labels
  $('restartBtn').textContent = L.restart;
  $('restartAsk').textContent = L.restartAsk;
  $('restartYes').textContent = L.yes;
  $('restartNo').textContent = L.no;
  $('prevChatBtn').textContent = L.previousChat + (hist.length ? ' (' + hist.length + ')' : '');
  $('historyClose').setAttribute('aria-label', L.closeChat); $('historyClose').title = L.closeChat;
  $('prevChatBtn').setAttribute('aria-expanded', String($('history').open));
  $('prevChatBtn').disabled = !hist.length;
  $('speakBtn').setAttribute('aria-label', app.status === 'speaking' ? L.stopReading : L.readAgain);
  $('speakBtn').title = $('speakBtn').getAttribute('aria-label');
  $('railAskLabel').textContent = L.railAsk; $('micHint').textContent = L.micLabel;
  { const RS = say(lang, 'railShort'); $('railMicLabel').textContent = RS.mic; $('railKeysLabel').textContent = RS.keys; $('railQuickLabel').textContent = RS.quick; $('railTipsLabel').textContent = RS.tips; }
  $('clearChatBtn').textContent = L.clearChat; $('clearAsk').textContent = L.clearAsk;
  $('clearYes').textContent = L.yes; $('clearNo').textContent = L.no;
  $('tTips').textContent = L.tipsBtn; $('tTraps').textContent = L.trapsBtn;
  // FAQs (side bar): the 8 questions in the chosen language
  const F = say(lang, 'faq');
  $('tFaq').textContent = F.title;
  const fl = $('faqList'); fl.innerHTML = '';
  // Only questions with a real answer at this airport (never "no directions yet")
  for (const q of (app.data ? faqFor(state, F.q, app.data, app.rates) : F.q)) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn faq-q'; b.textContent = q;
    b.onclick = () => { closePanels(); submit(q, { keepLang: true }); showAnswer(); };
    fl.append(b);
  }
  // The tips on screen: first 3, then "More tips" shows the rest (tap again to hide)
  const tl = $('tipList'); tl.innerHTML = '';
  const tipsOn = state.mode === 'tips' && state.tips && state.tips.key;
  if (tipsOn && app.tipsKey !== state.tips.key) { app.tipsKey = state.tips.key; app.moreTips = false; }   // a new list starts folded
  if (!tipsOn) app.tipsKey = null;
  const allTips = tipsOn ? tipList(state.tips.key, lang) : [];
  tl.hidden = !allTips.length;
  allTips.forEach((t, i) => { const li = document.createElement('li'); li.textContent = t; if (i >= 3) li.className = 'extra'; li.hidden = i >= 3 && !app.moreTips; tl.append(li); });
  $('moreTipsBtn').hidden = allTips.length <= 3;
  $('moreTipsBtn').textContent = app.moreTips ? F.fewer : F.more;
  $('moreTipsBtn').setAttribute('aria-expanded', String(!!app.moreTips));
  for (const [id, label] of [['railMic', L.railSpeak], ['railKeys', L.railType], ['railQuick', L.railQuick], ['railTips', L.railTips], ['railAsk', L.askStaff], ['typeClose', L.closeType]]) { $(id).setAttribute('aria-label', label); $(id).title = label; }
  $('railToggle').setAttribute('aria-label', $('rail').classList.contains('collapsed') ? L.railShow : L.railHide);
  $('qExchange').textContent = L.dest.exchange; $('qSim').textContent = L.dest.sim; $('qTaxi').textContent = L.dest.taxi; $('emergBtn').textContent = L.emergencyBtn;
  $('repeatBtn').textContent = L.repeat;
  $('nextBtn').textContent = L.next;
  $('cantBtn').textContent = L.cantFind;
  $('staffBtn').textContent = L.askStaff;
  // Step buttons only make sense while a route or a tip list is being read out
  $('nextBtn').disabled = !['route', 'tips'].includes(state.mode);
  $('cantBtn').disabled = state.mode !== 'route';
  $('repeatBtn').disabled = !['route', 'done', 'tips'].includes(state.mode);
  $('tipsBtn').textContent = L.tipsBtn;
  $('trapsBtn').textContent = L.trapsBtn;
  $('saveBtn').textContent = L.saveBtn;
  $('slowerLabel').textContent = L.slower;
  $('langTipTitle').textContent = L.langTipTitle;
  $('langTip').textContent = LANG_TIP[short(lang)] || LANG_TIP.en;
  $('installBtn').textContent = L.install;
  renderSaved();
  renderChoices();
  $('sendBtn').textContent = L.send;
  $('typeInput').placeholder = L.typeHere;
  $('youSaidLabel').textContent = L.youSaid + ':';
  $('stepsTitle').textContent = L.steps + ' · ' + L.dest[state.dest || 'exchange'];
  $('tryTitle').textContent = L.tryTitle;
  $('priceTitle').textContent = L.priceTitle;
  $('offeredLabel').textContent = L.offered;
  $('fairLabel').textContent = L.fairAmt;
  $('handsFreeLabel').textContent = L.handsFree;
  setStatus(app.status);

  // Data not loaded yet: "Getting ready…", or a clear message with Retry if loading failed
  if (!data) {
    $('reply').textContent = app.loadFailed ? L.loadFailed : L.gettingReady;
    $('stepsCard').hidden = true; $('priceCard').hidden = true;
    const box = $('choices');
    box.innerHTML = '';
    if (app.loadFailed) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'primary'; b.textContent = L.retry;
      b.onclick = async () => { if (await boot()) await gate.open(); };
      box.append(b);
    }
    return;
  }

  // Where you are
  const place = $('place');
  place.innerHTML = '';
  const pill = (txt, empty) => { const s = document.createElement('span'); s.className = 'pill' + (empty ? ' empty' : ''); s.textContent = txt; place.append(s); };
  if (state.airport) {
    pill(pick(data.airports[state.airport].name, lang) + ' · ' + state.airport);
    if (state.terminal) pill(terminalLabel(state.terminal, lang));
  }
  place.hidden = !state.airport;
  // The airport dropdown: "Select the airport" until one is chosen, then the chosen one
  // (an in-app list: lavender rows, the current airport marked)
  const apName = (code) => pick(data.airports[code].name, lang) + ' (' + code + ')';
  $('apBtnText').textContent = state.airport ? apName(state.airport) : L.selectAirport;
  $('apBtn').setAttribute('aria-label', L.selectAirport + (state.airport ? ': ' + apName(state.airport) : ''));
  $('apListbox').setAttribute('aria-label', L.selectAirport);
  const lb = $('apListbox'); lb.innerHTML = '';
  // Dropdown order: Delhi last (any airport not named here follows)
  const AP_ORDER = ['DXB', 'LHR', 'SIN', 'BKK', 'DEL'];
  const codes = AP_ORDER.filter((c) => data.airports[c]).concat(Object.keys(data.airports).filter((c) => !AP_ORDER.includes(c)));
  for (const code of codes) {
    const li = document.createElement('li'); li.role = 'option'; li.setAttribute('role', 'option'); li.id = 'ap-' + code; li.dataset.code = code; li.tabIndex = -1;
    li.className = 'ap-opt' + (code === state.airport ? ' current' : ''); li.setAttribute('aria-selected', String(code === state.airport));
    li.textContent = apName(code); lb.append(li);
  }
  $('apYes').textContent = L.yes; $('apNo').textContent = L.no;
  // Footer
  $('builtPre').textContent = L.builtOn[0]; $('builtPost').textContent = L.builtOn[1];
  $('privacyBtn').textContent = L.privacy; $('termsBtn').textContent = L.terms; $('aboutDataBtn').textContent = L.aboutData; $('whatBtn').textContent = L.whatIs;
  if (!$('infoPanel').hidden) fillInfo(app.infoKind);   // follows a language change

  // Reply
  // First message: the greeting, then the usual first instructions on the next line
  // (and again after Start over, above its reply)
  if (app.lastReply && !app.lastReply.greet) $('reply').textContent = app.lastReply.text;
  else { $('reply').textContent = ''; const g = document.createElement('span'); g.className = 'greeting'; g.textContent = say(lang, 'greeting'); const ask = say(lang, 'greetAsk'); const q = document.createElement('span'); q.className = 'greetq'; q.textContent = ' ' + (state.airport ? ask.at(pick(data.airports[state.airport].name, lang)) : ask.none); g.append(q);
    $('reply').append(g, document.createTextNode(app.lastReply ? app.lastReply.text : say(lang, 'hello'))); }

  // Route
  const route = currentRoute(state, data);
  const showRoute = route && (state.mode === 'route' || state.mode === 'done');
  $('stepsCard').hidden = !showRoute;
  if (showRoute) {
    $('best').innerHTML = '';
    $('best').hidden = !route.counter;          // SIM and taxi routes have no counter to rate
    if (route.counter) {
      const b = document.createElement('div');
      const unmeasured = route.counter.quality === 'unknown';   // rate not compared yet: don't call it "best"
      b.textContent = (unmeasured ? L.counter : L.best) + ': ' + pick(route.counter.name, lang);
      const loc = document.createElement('span');
      loc.textContent = pick(route.counter.location, lang);
      b.append(loc);
      if (unmeasured) { const n = document.createElement('span'); n.textContent = L.notMeasured; b.append(n); }
      // Accepts INR? One line per company, from the checked file only (not in the file: ❔), with its source and date
      const inrList = inrLines(data.inr, state.airport, route.counter);
      for (const ln of inrList) {
        const lab = inrShortLabel(data.inr, ln.status, lang);
        const row = document.createElement('span');
        row.className = 'inr inr-' + ln.status;
        row.textContent = `${lab.icon} ${ln.name ? pick(ln.name, lang) + ': ' : ''}${lab.text}` +
          (ln.detail && ln.status !== 'unconfirmed' ? ` · ${pick(ln.detail, lang)}` : '');
        b.append(row);
        if (ln.source || ln.checked) {
          const src = document.createElement('span');
          src.className = 'inr-source';
          src.textContent = [ln.source, ln.checked ? checkedDate(ln.checked, lang) : ''].filter(Boolean).join(', ');
          b.append(src);
        }
      }
      // The "ask at the counter, carry US dollars or a card" advice once per card
      if (inrList.some((ln) => ln.status === 'unconfirmed')) {
        const adv = document.createElement('span');
        adv.className = 'inr-advice';
        adv.textContent = L.inrAdvice;
        b.append(adv);
      }
      $('best').append(b);
    }
    $('checked').textContent = route.pendingData ? L.pending
      : route.lastChecked ? `${L.lastChecked}: ${checkedDate(route.lastChecked, lang)}` : '';

    const ol = $('steps');
    ol.innerHTML = '';
    route.steps.forEach((s, i) => {
      const li = document.createElement('li');
      li.textContent = pick(s.text, lang);
      if (state.mode === 'done' || i < state.step) li.className = 'done';
      else if (i === state.step) { li.className = 'current'; li.setAttribute('aria-current', 'step'); }
      ol.append(li);
    });
    const warn = $('warnings');
    warn.innerHTML = '';
    route.avoid.forEach((c) => {
      const li = document.createElement('li'); li.className = 'avoid';
      li.textContent = `${L.avoid}: ${pick(c.name, lang)} (${pick(c.location, lang)})`;
      warn.append(li);
    });
    route.warnings.forEach((w) => { const li = document.createElement('li'); li.textContent = pick(w, lang); warn.append(li); });
    const cur = ol.querySelector('.current');
    const routeKey = [state.airport, state.terminal, state.dest].join('|');
    // A new route: bring the current step into view; later steps: just keep it visible
    if (cur && app.lastReply && app.lastReply.kind === 'step') cur.scrollIntoView({ block: app.shownRoute !== routeKey ? 'center' : 'nearest', behavior: smooth() });
    app.shownRoute = routeKey;
  }

  // Price check
  const c = app.lastPrice;
  $('priceCard').hidden = !c;
  if (c) {
    const rc = currencyName(c.received.currency, lang);
    $('offeredVal').textContent = `${formatMoney(c.offered)} ${rc}`;
    $('fairVal').textContent = `${formatMoney(c.fair)} ${rc}`;
    const badge = $('priceBadge');
    badge.className = 'badge ' + c.verdict;
    const sign = c.diffPct < 0 ? '−' : '+';
    badge.textContent = `${sign}${Math.abs(c.diffPct).toFixed(1)}% · ${say(lang, 'verdict')[c.verdict]}`;
    $('priceRate').textContent =
      `${formatMoney(c.given.amount)} ${currencyName(c.given.currency, lang)} → ${L.midRate}: 1 ${c.given.currency} = ${c.marketRate.toFixed(4)} ${c.received.currency}, ` +
      `offer: ${c.offeredRate.toFixed(4)}`;
  }

  // Try saying
  const tries = $('tries');
  tries.innerHTML = '';
  L.tries.forEach((t) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'try'; b.textContent = t;
    b.onclick = () => submit(t);
    tries.append(b);
  });

  // Footer: rates and upgrades
  const r = app.rates;
  const when = r.date || (r.updated ? r.updated.slice(0, 10) : '');
  $('ratesInfo').textContent = `${r.source === 'live' ? L.ratesLive : r.source === 'saved' ? L.ratesSaved : L.ratesSample} · ${when}`;
  const st = (on) => (on ? L.on : L.keyNotSet);
  $('upgrades').textContent = `${L.natural}: ${st(app.config.naturalVoice)} · ${L.askAny}: ${st(app.config.aiUnderstanding)}`;
  $('upgrades').hidden = true;   // not useful to travellers
}

/** Big tap targets for the question just asked, so the guide works without voice (or offline). */
function renderChoices() {
  const { state, data } = app;
  const L = ui(state.lang);
  const box = $('choices');
  box.innerHTML = '';
  const add = (label, text, primary) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label;
    if (primary) b.className = primary === 'danger' ? 'danger' : 'primary';
    if (text === 'emergency') b.dataset.emergency = '1';
    b.onclick = () => submit(text, { keepLang: true });
    box.append(b);
  };
  if (state.expecting === 'airport') {
    for (const [code, a] of Object.entries(data.airports)) add(pick(a.name, state.lang), a.name.en);
  } else if (state.expecting === 'terminal' && state.airport) {
    for (const t of data.airports[state.airport].terminals) add(terminalLabel(t, state.lang), 'terminal ' + t.slice(1));
  } else if (state.expecting === 'need') {
    // "What do you need first?" — nothing is chosen for them
    add(L.dest.exchange, 'change money', true);
    add(L.dest.sim, 'sim card');
    add(L.dest.taxi, 'taxi');
    add(L.dest.exit, 'guide me out');
  } else if (state.expecting === 'helpchoice') {
    // "I need help": Emergency (red) first, then the three needs
    add(L.emergencyBtn, 'emergency', 'danger');
    add(L.dest.exchange, 'change money');
    add(L.dest.sim, 'sim card');
    add(L.dest.taxi, 'taxi');
  } else if (state.expecting === 'cantchoice') {
    // "What can't you find?" — Money exchange / SIM card / Taxi
    const B = say(state.lang, 'cantWhat').btn;
    add(B.exchange, 'change money');
    add(B.sim, 'sim card');
    add(B.taxi, 'taxi');
  } else if (state.expecting === 'nohelpchoice') {
    // Staff won't help: the staff card, and Emergency (red)
    add(say(state.lang, 'staffNoHelp').card, 'staff card', true);
    add(L.emergencyBtn, 'emergency', 'danger');
  } else if (state.expecting === 'emergchoice') {
    // After the emergency card: what's happening? (each label is understood in its own language)
    const E = L.emergChoice;
    add(E.passport, E.passport, 'danger');
    add(E.medical, E.medical, 'danger');
    add(E.child, E.child, 'danger');
    add(E.unsafe, E.unsafe, 'danger');
    // "Something else": their own words. Mic used in this conversation (and online) → listen; otherwise the type box
    const other = document.createElement('button');
    other.type = 'button'; other.textContent = E.other; other.className = 'outline-danger';
    other.onclick = () => {
      if (app.micUsed && Recognition && navigator.onLine !== false) startListening();
      else openTypePanel();
    };
    box.append(other);
  } else if (state.expecting === 'emergmenu') {
    // Emergency: Baggage lost / Child lost / Other (red)
    const E = say(state.lang, 'emergMenu').btn;
    for (const k of ['baggage', 'child', 'other']) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = E[k]; b.className = 'danger';
      b.onclick = () => showLocal(emergencyPick(app.state, k));
      box.append(b);
    }
  } else if (state.expecting === 'taxchoice') {
    // "tax": a taxi, or tax-free shopping?
    const C = say(state.lang, 'taxChoice');
    add(C.taxi, 'taxi', true);
    add(C.taxFree, 'tax free shopping');
  } else if (['cardchoice', 'taxichoice', 'changechoice'].includes(state.expecting)) {
    // "Which did you mean?" — two buttons in the chosen language
    const C = say(state.lang, 'clarifyChoice');
    if (state.expecting === 'cardchoice') { add(C.staffCard, 'staff card', true); add(C.cardTips, 'card tips'); }
    else if (state.expecting === 'taxichoice') { add(C.taxiStand, 'taxi', true); add(C.taxiHelp, 'taxi help'); }
    else {
      add(C.changeMoney, 'change money', true);
      const other = document.createElement('button');
      other.type = 'button'; other.textContent = C.other;
      other.onclick = () => openTypePanel();
      box.append(other);
    }
  } else if (state.expecting === 'confirm') {
    add(L.yes, 'yes', true);
    add(L.no, 'no');
  } else if (state.mode === 'tips') {
    add(L.next, 'next', true);
    add(L.repeat, 'repeat');
  }
  // Only one red Emergency on screen: when this answer has its own, the one beside "Can't find it" steps aside (keeps its space)
  $('emergBtn').classList.toggle('in-answer', !!box.querySelector('[data-emergency]'));
}

// ---------- Save for my trip (offline) ----------
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; renderSaved(); });

function renderSaved() {
  const L = ui(app.state.lang);
  const savedAt = store.get('savedAt');
  const panel = $('savePanel');
  if (app.saveState === 'saving') { panel.hidden = false; $('saveStatus').textContent = L.saving; }
  else if (app.saveState === 'failed') { panel.hidden = false; $('saveStatus').textContent = L.saveFailed; }
  else if (savedAt) {
    panel.hidden = !app.saveOpen;
    const d = new Date(savedAt).toLocaleDateString(app.state.lang, { day: 'numeric', month: 'short' });
    $('saveStatus').textContent = L.saved(d, store.get('savedRatesDate') || (app.rates && app.rates.date) || '');
  } else panel.hidden = true;
  $('installBtn').hidden = !installPrompt;
}

async function saveTrip() {
  app.saveOpen = true;
  app.saveState = 'saving';
  renderSaved();
  try {
    if (!('serviceWorker' in navigator)) throw new Error('no offline support');
    const reg = await navigator.serviceWorker.ready;
    const ok = await new Promise((resolve) => {
      const onMsg = (e) => { if (e.data && e.data.type === 'trip-saved') { navigator.serviceWorker.removeEventListener('message', onMsg); resolve(e.data.ok); } };
      navigator.serviceWorker.addEventListener('message', onMsg);
      reg.active.postMessage({ type: 'save-trip', rates: app.rates });
      setTimeout(() => resolve(false), 15000);
    });
    if (!ok) throw new Error('not saved');
    store.set('savedAt', new Date().toISOString());
    store.set('savedRatesDate', app.rates.date || '');
    if (app.rates) store.set('rates', JSON.stringify(app.rates));
    app.saveState = 'saved';
  } catch {
    app.saveState = 'failed';
  }
  renderSaved();
}

// ---------- Events ----------
function bind() {
  document.querySelectorAll('#langs .chip').forEach((b) => {
    b.onclick = () => {
      app.state = { ...app.state, lang: b.dataset.lang };
      store.set('lang', b.dataset.lang);
      // Throw away anything half-heard by the mic in the old language: keeping it would switch the language straight back
      stopSpeaking(); muteMic();
      showNotice('');
      renderStaffCard();
      // Re-say the current step (or the greeting) in the new language
      const route = currentRoute(app.state, app.data);
      if (app.state.mode === 'route' && route) {
        app.lastReply = { kind: 'step', text: stepText(app.state, route) };
        render();
        speak(app.lastReply.text, app.state.lang);
      } else { app.lastReply = null; render(); }
    };
  });

  // Any tap on the screen (or a key) cancels the wait before the mic opens by itself
  document.addEventListener('pointerdown', () => clearTimeout(relistenTimer), true);
  document.addEventListener('keydown', () => clearTimeout(relistenTimer), true);
  $('micBtn').onclick = (e) => {
    if (e && e.isTrusted && Date.now() - railTapAt < 700) return;   // a stray tap right after a side-bar tap
    app.micUsed = true;
    if (app.status === 'listening') stopListening();
    else startListening();                  // also interrupts speech
  };
  $('nextBtn').onclick = bottomGuard(() => submit('next', { keepLang: true }));
  $('repeatBtn').onclick = bottomGuard(() => submit('repeat', { keepLang: true }));
  $('cantBtn').onclick = () => submit("can't find", { keepLang: true });
  // Emergency (beside Can't find it): a calm line and three choices, said and shown
  $('emergBtn').onclick = () => showLocal(emergencyMenu(app.state));
  $('staffBtn').onclick = bottomGuard(() => submit('ask staff', { keepLang: true }));
  $('staffSpeak').onclick = () => speakStaff();
  $('staffClose').onclick = () => closeStaffCard();
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('staffCard').hidden) closeStaffCard(); });
  // Start over asks first, so an accidental tap doesn't lose the trip
  $('restartBtn').onclick = () => { $('restartConfirm').hidden = false; $('restartNo').focus(); };
  $('restartNo').onclick = () => { $('restartConfirm').hidden = true; $('restartBtn').focus(); };
  $('restartYes').onclick = () => { $('restartConfirm').hidden = true; app.lastPrice = null; submit('start over', { keepLang: true }); };
  // Previous chat: open or close the earlier conversation
  // Clear chat: asks first; Yes clears only the earlier conversation (airport, terminal, route and saved trip stay)
  $('clearChatBtn').onclick = () => { $('clearConfirm').hidden = false; $('clearNo').focus(); };
  $('clearNo').onclick = () => { $('clearConfirm').hidden = true; $('clearChatBtn').focus(); };
  $('clearYes').onclick = () => {
    $('clearConfirm').hidden = true;
    app.history = clearHistory(app.history);   // keep only the answer on screen now
    $('history').open = false;
    rememberTrip(); render();
  };
  $('prevChatBtn').onclick = () => { const h = $('history'); h.open = !h.open; render(); if (h.open) h.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
  // ▲ at the top right of the open panel closes it
  // Airport dropdown: choosing one works exactly like saying its name; mid-task a different airport asks first
  let apPending = null;
  const switchAirport = (code) => submit(app.data.airports[code].name.en, { keepLang: true });
  const apOpen = (open) => {
    $('apListbox').hidden = !open; $('apBtn').setAttribute('aria-expanded', String(open));
    if (open) { const f = $('apListbox').querySelector('.current') || $('apListbox').firstElementChild; if (f) f.focus(); }
  };
  $('apBtn').onclick = () => apOpen($('apListbox').hidden);   // tap the bar again: closes
  document.addEventListener('pointerdown', (e) => { if (!$('apListbox').hidden && !$('apDrop').contains(e.target)) apOpen(false); });   // tap outside: closes
  $('apListbox').onclick = (e) => { const li = e.target.closest('.ap-opt'); if (li) { apOpen(false); $('apBtn').focus(); chooseAirport(li.dataset.code); } };
  $('apListbox').onkeydown = (e) => {
    const opts = [...$('apListbox').children], i = opts.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); opts[(i + (e.key === 'ArrowDown' ? 1 : opts.length - 1)) % opts.length].focus(); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); opts[e.key === 'Home' ? 0 : opts.length - 1].focus(); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (opts[i]) opts[i].click(); }
    else if (e.key === 'Escape' || e.key === 'Tab') { apOpen(false); $('apBtn').focus(); }
  };
  const chooseAirport = (code) => {
    const s = app.state;
    if (!code || code === s.airport) return;   // same airport: nothing happens
    if (s.airport && ['route', 'confirm', 'lost', 'tips'].includes(s.mode)) {   // a route (or its start), lost help or a tips list
      apPending = code;
      $('apAsk').textContent = ui(s.lang).changeAirportAsk(pick(app.data.airports[code].name, s.lang));
      $('apConfirm').hidden = false; $('apYes').focus();
      return;
    }
    switchAirport(code);
  };
  $('apYes').onclick = () => { $('apConfirm').hidden = true; const c = apPending; apPending = null; if (c) switchAirport(c); };
  $('apNo').onclick = () => { $('apConfirm').hidden = true; apPending = null; };
  // Footer: "About the data" shows one sentence
  // Footer: Terms, Privacy and About the data open one panel at the bottom (no redirect); ✕ closes it
  document.querySelectorAll('.foot-links [data-info]').forEach((b) => { b.onclick = () => { app.infoKind = b.dataset.info; fillInfo(b.dataset.info); $('infoPanel').hidden = false; $('infoClose').focus(); }; });
  $('infoClose').onclick = () => { $('infoPanel').hidden = true; const b = document.querySelector(`.foot-links [data-info="${app.infoKind}"]`); if (b) b.focus(); };
  $('historyClose').onclick = () => { $('history').open = false; render(); $('prevChatBtn').focus(); };
  // Read the current answer aloud again (the phone's own voice works offline); tap again to stop
  $('speakBtn').onclick = () => {
    if (app.status === 'speaking') { stopSpeaking(); setStatus('idle'); return; }
    const g = $('reply').querySelector('.greeting');
    const text = g ? g.textContent + ' ' + $('reply').textContent.slice(g.textContent.length) : $('reply').textContent;
    if (text) speak(text, app.state.lang);
  };
  // Quick-access bar
  $('railToggle').onclick = () => {
    const c = $('rail').classList.toggle('collapsed');
    document.body.classList.toggle('rail-collapsed', c);
    $('railToggle').setAttribute('aria-expanded', String(!c)); $('railToggle').textContent = c ? '‹' : '›';
    if (c) closePanels();
    render();
  };
  // Each icon does only its own job
  $('rail').addEventListener('click', () => { railTapAt = Date.now(); }, true);
  $('railMic').onclick = () => { closePanels(); if (app.status === 'listening') stopListening(); else { app.micUsed = true; startListening(); } };
  $('railKeys').onclick = () => { if (togglePanel('typePanel')) $('typeInput').focus(); };
  $('railQuick').onclick = () => togglePanel('quickPanel');
  $('railTips').onclick = () => togglePanel('tipsPanel');
  $('railAsk').onclick = () => { closePanels(); submit('ask staff', { keepLang: true }); };
  $('tTips').onclick = () => { closePanels(); $('tipsBtn').click(); };
  $('tFaq').onclick = () => { const l = $('faqList'); l.hidden = !l.hidden; $('tFaq').setAttribute('aria-expanded', String(!l.hidden)); };
  $('moreTipsBtn').onclick = () => { app.moreTips = !app.moreTips; render(); };
  $('tTraps').onclick = () => { closePanels(); $('trapsBtn').click(); };
  const quick = (text) => () => { closePanels(); submit(text, { keepLang: true }); };
  $('qExchange').onclick = quick('change money'); $('qSim').onclick = quick('sim card'); $('qTaxi').onclick = quick('taxi');
  $('typeClose').onclick = () => closeTypePanel();
  // Tips and traps: scroll so the answer with the tip is in view
  $('tipsBtn').onclick = async () => { await submit('tips', { keepLang: true }); showAnswer(); };
  $('trapsBtn').onclick = async () => { await submit('traps', { keepLang: true }); showAnswer(); };
  $('saveBtn').onclick = () => saveTrip();
  $('installBtn').onclick = async () => { if (installPrompt) { installPrompt.prompt(); installPrompt = null; renderSaved(); } };
  $('slower').checked = store.get('slower') === '1';
  $('slower').setAttribute('aria-checked', String($('slower').checked));
  $('slower').onchange = (e) => {
    store.set('slower', e.target.checked ? '1' : '0');   // remembered on this phone
    e.target.setAttribute('aria-checked', String(e.target.checked));
    if (app.status === 'speaking' && app.lastReply) speak(app.lastReply.text, app.state.lang);   // the new speed at once
  };
  $('typeForm').onsubmit = (e) => {
    e.preventDefault();
    const v = $('typeInput').value;
    $('typeInput').value = '';
    submit(v);
  };
  $('handsFree').checked = store.get('handsFree') !== '0';
  $('handsFree').onchange = (e) => store.set('handsFree', e.target.checked ? '1' : '0');
}

// ---------- Start ----------
(async function start() {
  bind();
  // Offline support: the service worker stores the guide on the phone (see sw.js)
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* still works online */ });
  }
  // Handy for testing and demos: window.arrival.submit("next")
  window.arrival = { submit, get state() { return app.state; }, get rates() { return app.rates; }, get reply() { return app.lastReply; },
    get status() { return app.status; }, get micOn() { return !!rec; }, get ready() { return gate.ready; },
    get staff() { return $('staffCard').hidden ? null : { ...staffShown, local: $('staffLocal').hidden ? null : $('staffLocal').textContent, en: $('staffEn').textContent }; } };
  render();                     // "Getting ready…" until the data is in
  if (await boot()) await gate.open();
})();

/** Load the guide's data. Fails: say so clearly, with a Retry button. Returns true when ready. */
let booted = false;
async function boot() {
  app.loadFailed = false;
  render();
  try { await load(); } catch {
    app.loadFailed = true;
    render();
    return false;
  }
  if (!booted) { booted = true; afterLoad(); }
  return true;
}

function afterLoad() {
  if (!Recognition) showNotice(ui(app.state.lang).noVoiceIn);
  // Going offline: the warning once, then the banner. Back online: the banner goes, quietly.
  if (navigator.onLine === false) showOfflineBanner(true);
  window.addEventListener('offline', () => voiceOffline());
  window.addEventListener('online', () => {
    showOfflineBanner(false);
    if ($('notice').textContent === say(app.state.lang, 'voiceNeedsNet')) showNotice('');
    offlineWarned = false;
  });
  // After a refresh: carry on from the saved airport, terminal and step ("Continuing from step 3")
  let resumed = null, savedTrip = null;
  try { savedTrip = JSON.parse(store.get('trip') || 'null'); resumed = restore(savedTrip, app.data); } catch { resumed = null; }
  if (resumed) {
    app.state = resumed.state;
    app.history = Array.isArray(savedTrip.history) ? savedTrip.history.slice(-(HISTORY_EARLIER + 1)) : [];
    store.set('lang', app.state.lang);
    const last = app.history.length ? app.history[app.history.length - 1].guide : '';
    app.lastReply = resumed.reply || { kind: 'resume', text: say(app.state.lang, 'resumeAll') + (last ? ' ' + last : '') };
  }
  render();
}
