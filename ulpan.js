// Ulpan, verb drills, verb lookup, listening and progress.
// Loaded after the main script and verbs.js; uses their globals (Storage, cards, el, escapeHtml...).

// Address of the Pealim relay (a small server function). Empty means "not set up":
// lookups then use the built-in verb tables and offer to open Pealim.
const RELAY_URL = 'https://waugtmxltrixiddfdkip.supabase.co/functions/v1/pealim';

const PACK_KEY = 'hebrew-ulpan-pack-v1';
const VSTATS_KEY = 'hebrew-verb-stats-v1';
const QUIZ_KEY = 'hebrew-quiz-scores-v1';
const ACT_KEY = 'hebrew-activity-v1';
const GOAL_KEY = 'hebrew-daily-goal-v1';
const LOOKUP_CACHE_KEY = 'hebrew-lookup-cache-v1';
const MY_VERBS_KEY = 'hebrew-my-verbs-v1';
const STUDY_KEY_KEY = 'hebrew-study-key-v1';
let encPack = null; // the booklet, encrypted, as shipped with the app
let myVerbs = []; // verbs added from Pealim, same shape as VERBS plus {custom: true, url}

let pack = null;
let verbStats = { binyan: {}, verb: {} };
let quizScores = {};
let activity = {};
let dailyGoal = 30;
let lookupCache = {};
let currentView = 'cards';

const PERSON_KEYS = ['ani', 'ata', 'at', 'hu', 'hi', 'anachnu', 'atem', 'aten', 'hem'];
const PERSON_HE = { ani: 'אני', ata: 'אתה', at: 'את', hu: 'הוא', hi: 'היא', anachnu: 'אנחנו', atem: 'אתם', aten: 'אתן', hem: 'הם/הן' };
const PRESENT_KEYS = ['ms', 'fs', 'mp', 'fp'];
const PRESENT_HE = { ms: 'הוא (ms)', fs: 'היא (fs)', mp: 'הם (mp)', fp: 'הן (fp)' };
const BINYAN_ORDER = ['paal', 'piel', 'hifil', 'nifal', 'hitpael'];

// ---------- helpers ----------
const FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
// Compares Hebrew by its letters only. NFKC turns presentation forms (e.g. U+FB2A שׁ) into plain
// letters; then vowel points, invisible direction marks (U+200E/U+200F/U+202A-202E/U+2066-2069),
// zero-width characters, punctuation and anything else that isn't a Hebrew letter are dropped.
// Final letters count as their ordinary forms, and spaces of any kind collapse to one.
function normHe(s) {
  return String(s || '')
    .normalize('NFKC')
    .replace(/[֑-ׇ]/g, '')
    .replace(/[ךםןףץ]/g, (c) => FINALS[c])
    .replace(/[^א-ת\s]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function normEn(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}
function hasHebrew(s) { return /[֐-׿]/.test(s); }
// Escapes text and isolates each Hebrew run, so Hebrew inside English sentences keeps its order.
function bidi(s) {
  return escapeHtml(s).replace(/[֐-׿](?:[֐-׿"'״׳\-־ ]*[֐-׿])?/g, (m) => `<bdi>${m}</bdi>`);
}
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}
async function loadJson(key, fallback) {
  try { const raw = await Storage.get(key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
}
async function saveJson(key, value) { try { return await Storage.set(key, JSON.stringify(value)); } catch (e) { return false; } }

function speak(text, rate) {
  if (!('speechSynthesis' in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/[֑-ׇ]/g, ''));
    u.lang = 'he-IL';
    if (typeof hebrewVoice !== 'undefined' && hebrewVoice) u.voice = hebrewVoice;
    u.rate = rate || 0.95;
    window.speechSynthesis.speak(u);
  } catch (e) { /* no speech on this device */ }
}
const ICON_SPEAK = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const ICON_SEARCH = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15.5 15.5L20 20" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const speakBtn = (text) => `<button class="icon-btn" data-say="${escapeHtml(text)}" aria-label="Play">${ICON_SPEAK}</button>`;
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-say]');
  if (b) { e.stopPropagation(); speak(b.getAttribute('data-say')); }
  const l = e.target.closest('[data-lookup]');
  if (l) { e.preventDefault(); e.stopPropagation(); openLookup(l.getAttribute('data-lookup'), l.hasAttribute('data-exact')); }
});

// ---------- bring results into view ----------
// After an answer: close the keyboard (it would cover the result), then glide the feedback and
// the Next button into view, clear of the tab bar. Respects "reduce motion".
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function revealIntoView(node, focusSel) {
  if (!node) return;
  const ae = document.activeElement;
  const typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA');
  if (typing) ae.blur();
  const inSheet = !!node.closest('.sheet');
  node.style.scrollMarginBottom = inSheet ? '24px' : 'calc(104px + env(safe-area-inset-bottom))';
  node.style.scrollMarginTop = '16px';
  setTimeout(() => {
    node.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
    const f = focusSel && node.querySelector(focusSel);
    if (f) f.focus({ preventScroll: true });
  }, typing ? 320 : 30);
}

// ---------- activity, goal, streak ----------
async function logActivity(kind, correct) {
  const k = dayKey();
  const d = activity[k] || { n: 0, ok: 0 };
  d.n++; if (correct) d.ok++;
  d[kind] = (d[kind] || 0) + 1;
  activity[k] = d;
  updateStreakChip();
  await saveJson(ACT_KEY, activity);
}
function streakDays() {
  let n = 0;
  const d = new Date();
  if (!(activity[dayKey(d)] && activity[dayKey(d)].n)) d.setDate(d.getDate() - 1); // today not started yet
  while (activity[dayKey(d)] && activity[dayKey(d)].n > 0) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

// Main flashcards: after a reveal, bring the Conjugate and grade buttons into view.
el('card').addEventListener('click', () => setTimeout(() => {
  if (typeof revealed !== 'undefined' && revealed && !editingCard) revealIntoView(document.querySelector('#view-cards .btn-row'));
}, 0));

// ---------- menu and streak ----------
function openMenu() { el('menuOverlay').hidden = false; }
function closeMenu() { el('menuOverlay').hidden = true; }
el('menuBtn').addEventListener('click', openMenu);
el('menuClose').addEventListener('click', closeMenu);
el('menuOverlay').addEventListener('click', (e) => {
  if (e.target === el('menuOverlay')) return closeMenu();
  const row = e.target.closest('.menu-row');
  if (row && row.id !== 'themeToggle') closeMenu(); // each row opens its own sheet
});
function updateStreakChip() {
  const n = streakDays();
  const chip = el('streakChip');
  chip.hidden = n < 1;
  chip.textContent = n === 1 ? '1 day' : `${n} days`;
  chip.setAttribute('aria-label', `${n}-day streak. Open progress`);
}
el('streakChip').addEventListener('click', () => showView('stats'));

// ---------- tabs ----------
function showView(name) {
  currentView = name;
  document.body.dataset.view = name;
  if (typeof hideSuggestions === 'function') hideSuggestions();
  document.querySelectorAll('.view').forEach((v) => { v.hidden = v.id !== 'view-' + name; });
  document.querySelectorAll('#tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  if (name === 'ulpan') renderUlpan();
  if (name === 'verbs') renderVerbs();
  if (name === 'listen') renderListen();
  if (name === 'stats') renderStats();
  window.scrollTo(0, 0);
}
el('tabbar').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-view]');
  if (b) showView(b.dataset.view);
});

// ---------- ulpan pack ----------
function applyPack() {
  packUnitLabels = {};
  packCards = [];
  if (pack) {
    pack.units.forEach((u) => {
      if (!u.words || !u.words.length) return;
      packUnitLabels['U:' + u.id] = u.en;
      u.words.forEach((w, i) => {
        packCards.push({ id: `p:${pack.id}:${u.id}:${i}`, lesson: 'U:' + u.id, heb: w.he, eng: w.en });
      });
    });
  }
  rebuildCardPool();
  if (!currentCard) showNextCard();
}

async function loadPackData(data) {
  if (!data || data.format !== 'hebrew-ulpan-pack' || !Array.isArray(data.units)) {
    alert('That is not an ulpan pack file.');
    return false;
  }
  if (pack && pack.id !== data.id && !confirm(`Replace "${pack.title}" with "${data.title}"? Your study progress is kept.`)) return false;
  const ok = await verifiedSave(PACK_KEY, JSON.stringify(data));
  if (!ok) { alert('⚠️ The pack could not be saved on this device. Try again.'); return false; }
  pack = data;
  applyPack();
  showView('ulpan');
  toast(`Loaded ${data.title}: ${data.units.length} units`);
  return true;
}
// ---------- the built-in (encrypted) booklet ----------
const fromB64 = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
async function decryptPack(enc, studyKey) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(studyKey.trim().toLowerCase()), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: fromB64(enc.kdf.salt), iterations: enc.kdf.iterations, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(enc.cipher.iv) }, key, fromB64(enc.data));
  return JSON.parse(new TextDecoder().decode(plain));
}
// Unlocks the booklet with the study key and keeps it (and the key, for later booklet updates) on this phone.
async function unlockPack(studyKey, quiet) {
  if (!encPack) return false;
  let data;
  try { data = await decryptPack(encPack, studyKey); } catch (e) { return false; }
  if (!(await verifiedSave(PACK_KEY, JSON.stringify(data)))) { if (!quiet) toast('⚠️ Could not save the booklet on this phone. Try again.'); return false; }
  await saveJson(STUDY_KEY_KEY, studyKey.trim().toLowerCase());
  carryKeyToHomeScreen(studyKey);
  pack = data;
  applyPack();
  if (!quiet) toast(`Unlocked ${data.title}`);
  return true;
}
// Keeps the key in this page's address and in the web-app manifest's start address, so that
// "Add to Home Screen" saves an icon that opens the app already unlocked (iPhones give Home Screen
// apps their own storage, separate from Safari's).
async function carryKeyToHomeScreen(key) {
  const k = String(key).trim().toLowerCase();
  if (!/^[a-z0-9-]+$/.test(k)) return;
  const here = location.origin + location.pathname;
  if (!location.hash.includes('key=' + k)) window.history.replaceState(null, '', location.pathname + location.search + '#key=' + k);
  try {
    const base = await (await fetch('manifest.json', { cache: 'no-cache' })).json();
    const abs = (u) => new URL(u, here).href;
    const m = { ...base, start_url: here + '#key=' + k, scope: here, id: here,
      icons: (base.icons || []).map((i) => ({ ...i, src: abs(i.src) })) };
    const link = document.querySelector('link[rel=manifest]');
    if (link) link.href = 'data:application/manifest+json,' + encodeURIComponent(JSON.stringify(m));
  } catch (e) { /* offline: the address still carries the key */ }
}
async function loadBuiltInPack() {
  try {
    const res = await fetch('ulpan-pack.enc.json', { cache: 'no-cache' });
    if (!res.ok) return;
    encPack = await res.json();
  } catch (e) { return; }
  // A key in the link (…/#key=xxxx-xxxx-xxxx) unlocks it; the part after # is never sent to the server.
  const m = location.hash.match(/key=([a-z0-9-]+)/i);
  const savedKey = m ? m[1] : await loadJson(STUDY_KEY_KEY, null);
  if (savedKey) carryKeyToHomeScreen(savedKey);
  const outdated = !pack || pack.id !== encPack.id || (pack.version || 0) < (encPack.version || 0) || (pack.made || '') < (encPack.made || '');
  if (savedKey && outdated) await unlockPack(savedKey, !m);
  if (currentView === 'ulpan') renderUlpan();
}

el('packInput').addEventListener('change', async (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try { await loadPackData(JSON.parse(await f.text())); } catch (err) { alert('That file could not be read.'); }
});

let ulpanTab = 'grammar';
function renderUlpan() {
  const v = el('view-ulpan');
  if (!pack) {
    v.innerHTML = encPack ? `<div class="panel">
      <h3>Unlock your booklet</h3>
      <p class="muted">Your ulpan booklet is built into the app, locked so that only you can read it. Enter your study key once; this phone remembers it.</p>
      <form id="unlockForm" autocomplete="off"><input class="search-in" id="unlockKey" placeholder="Study key, e.g. abcd-efgh-jkmn" autocapitalize="off" autocorrect="off" spellcheck="false" style="direction:ltr;font-size:18px">
      <button class="btn wide" id="unlockBtn">Unlock booklet</button></form>
      <p class="muted small" id="unlockMsg" style="margin:10px 0 0"></p>
    </div>` : `<div class="panel"><h3>Your ulpan course</h3>
      <p class="muted">Couldn't load the booklet. Check your connection and open this tab again.</p></div>`;
    if (el('unlockForm')) el('unlockForm').onsubmit = async (e) => {
      e.preventDefault();
      const k = el('unlockKey').value;
      if (!k.trim()) return;
      el('unlockBtn').disabled = true; el('unlockMsg').textContent = 'Unlocking…';
      const ok = await unlockPack(k);
      if (ok) renderUlpan();
      else { el('unlockBtn').disabled = false; el('unlockMsg').textContent = "That key didn't unlock the booklet. Check it and try again."; }
    };
    return;
  }
  const units = pack.units.filter((u) => u.kind === ulpanTab);
  v.innerHTML = `
    <div class="panel" style="padding:12px 16px">
      <div style="display:flex;align-items:center;gap:10px">
        <div style="flex:1"><h3>${escapeHtml(pack.title)}</h3><div class="muted">Level ${escapeHtml(pack.level || '')} · ${pack.units.length} units</div></div>
      </div>
    </div>
    <div class="seg" id="ulpanSeg">
      <button data-t="grammar" class="${ulpanTab === 'grammar' ? 'on' : ''}">Grammar</button>
      <button data-t="topic" class="${ulpanTab === 'topic' ? 'on' : ''}">Topics &amp; words</button>
    </div>
    <div class="panel" style="padding:4px 14px">
      ${units.map((u) => {
        const s = quizScores[u.id];
        const badge = s ? `<span class="badge ${s.best >= 80 ? 'good' : ''}">${s.best}%</span>` : '';
        const meta = u.words && u.words.length ? `${u.words.length} words` : `p. ${u.pages[0]}`;
        return `<div class="unit-row" data-unit="${escapeHtml(u.id)}">
          <div class="u-text"><div class="u-en">${bidi(u.en)}</div>
          <div class="u-he">${escapeHtml(u.he)} <span class="small">· ${meta}</span></div></div>
          ${badge}<span class="caret">›</span></div>`;
      }).join('')}
    </div>`;
  el('ulpanSeg').onclick = (e) => { const b = e.target.closest('button'); if (b) { ulpanTab = b.dataset.t; renderUlpan(); } };
  v.querySelectorAll('.unit-row').forEach((r) => r.onclick = () => openUnit(r.dataset.unit));
}

function unitVerbs(u) {
  if (!u.verbs) return [];
  if (u.verbs.inf) return u.verbs.inf.map((i) => VERBS.find((v) => v.inf === i)).filter(Boolean);
  if (u.verbs.binyan) return VERBS.filter((v) => u.verbs.binyan.includes(v.binyan));
  return [];
}

function openUnit(id) {
  const u = pack.units.find((x) => x.id === id);
  if (!u) return;
  const s = el('unitSheet');
  const vs = unitVerbs(u);
  const quizCount = buildQuiz(u).length;
  s.innerHTML = `<div class="sheet-inner">
    <div class="sheet-top"><button class="back-btn" id="sheetBack">‹ Back</button></div>
    <p class="unit-title-he">${escapeHtml(u.he)}</p>
    <p class="unit-title-en">${bidi(u.en)} · booklet p. ${u.pages[0]}${u.pages[1] > u.pages[0] ? '–' + u.pages[1] : ''}</p>
    ${quizCount ? `<button class="btn wide" id="startQuiz">Quiz: ${quizCount} questions</button>` : ''}
    ${u.explain && u.explain.length ? `<div class="label">Explanation</div><div class="panel explain">${u.explain.map((p) => `<p>${bidi(p)}</p>`).join('')}</div>` : ''}
    ${u.table ? `<div class="label">${escapeHtml(u.table.title)}</div><div class="panel" style="padding:6px 14px"><table class="ftable">${u.table.rows.map((r) => `<tr><td class="k">${escapeHtml(r[0])}</td><td class="v">${escapeHtml(r[1])}</td></tr>`).join('')}</table></div>` : ''}
    ${vs.length ? `<div class="label">Verbs in this unit (${vs.length})</div><div class="panel" style="padding:4px 14px">
        <button class="btn ghost wide" id="drillUnit" style="margin:8px 0">Drill these verbs</button>
        ${vs.slice(0, 40).map((v) => `<div class="verb-li" data-lookup="${escapeHtml(v.inf)}"><span class="vl-he">${escapeHtml(v.inf)}</span><span class="vl-en">${escapeHtml(v.eng)}<br><span class="he">${escapeHtml(v.past.hu)} · ${escapeHtml(v.present.ms)}</span></span><span class="caret">›</span></div>`).join('')}
      </div>` : ''}
    ${u.phrases && u.phrases.length ? `<div class="label">Expressions</div><div class="panel" style="padding:4px 14px">${u.phrases.map((p) => `<div class="word-li"><div class="wl-text"><div class="wl-he">${escapeHtml(p[0])}</div><div class="wl-en">${escapeHtml(p[1])}</div></div>${speakBtn(p[0])}</div>`).join('')}</div>` : ''}
    ${u.examples && u.examples.length ? `<div class="label">Examples</div><div class="panel" style="padding:4px 14px">${u.examples.map((x) => `<div class="ex"><div class="ex-text"><div class="ex-he">${escapeHtml(x[0])}</div><div class="ex-en">${escapeHtml(x[1])}</div></div>${speakBtn(x[0])}</div>`).join('')}</div>` : ''}
    ${u.words && u.words.length ? `<div class="label">Words (${u.words.length})</div><div class="panel" style="padding:4px 14px">
        <button class="btn ghost wide" id="studyWords" style="margin:8px 0">Study these as flashcards</button>
        ${u.words.map((w) => `<div class="word-li"><div class="wl-text"><div class="wl-he">${escapeHtml(w.he)}</div><div class="wl-en">${escapeHtml(w.en)}${w.forms ? ' · ' + escapeHtml(w.forms) : ''}</div>${w.note ? `<div class="wl-note">${escapeHtml(w.note)}</div>` : ''}</div>${speakBtn(w.he)}<button class="icon-btn" data-lookup="${escapeHtml(w.he)}" aria-label="Look up">${ICON_SEARCH}</button></div>`).join('')}
      </div>` : ''}
  </div>`;
  s.hidden = false;
  s.scrollTop = 0;
  el('sheetBack').onclick = closeSheet;
  if (el('startQuiz')) el('startQuiz').onclick = () => startQuiz(u);
  if (el('drillUnit')) el('drillUnit').onclick = () => { closeSheet(); drillFilter = { label: u.en, inf: vs.map((v) => v.inf), tense: u.verbs.tense || 'past' }; drill.tenses = [drillFilter.tense]; newDrillQuestion(); showView('verbs'); };
  if (el('studyWords')) el('studyWords').onclick = () => {
    closeSheet();
    el('lessonFilter').value = 'U:' + u.id;
    el('lessonFilter').dispatchEvent(new Event('change'));
    showView('cards');
    if (typeof openDeck === 'function') openDeck(true);
  };
}
function closeSheet() { el('unitSheet').hidden = true; el('unitSheet').innerHTML = ''; if (currentView === 'ulpan') renderUlpan(); }

// ---------- quizzes ----------
const PREP_UNITS = ['al', 'be', 'etsel', 'el', 'mi', 'biglal', 'bein'];
function tableQuestions(u, n) {
  const base = u.he.split(' ')[0];
  return shuffle(u.table.rows).slice(0, n).map((r) => {
    const forms = r[1].split(' / ');
    return { t: 'type', q: `${base} + ${r[0]} = ?`, a: forms[0], alt: forms.slice(1) };
  });
}
function verbQuestion(v, tense) {
  if (tense === 'present') {
    const k = pick(PRESENT_KEYS);
    return { t: 'type', q: `${v.inf} (${v.eng}) · present · ${PRESENT_HE[k]}`, a: v.present[k], verb: v };
  }
  const k = pick(PERSON_KEYS);
  return { t: 'type', q: `${v.inf} (${v.eng}) · past · ${PERSON_HE[k]}`, a: v.past[k], alt: pielAlt(v, v.past[k]), verb: v };
}
// Pi'el past is often written without the י after the first letter (דברתי for דיברתי).
function pielAlt(v, form) {
  return v.binyan === 'piel' && form[1] === 'י' ? [form[0] + form.slice(2)] : [];
}
function buildQuiz(u) {
  let qs = (u.quiz || []).slice();
  if (u.table && !u.table.noquiz) qs = qs.concat(tableQuestions(u, 5));
  const vs = unitVerbs(u);
  if (vs.length) for (let i = 0; i < 6; i++) qs.push(verbQuestion(pick(vs), u.verbs.tense || 'past'));
  if (u.auto === 'binyan-id') {
    shuffle(VERBS).slice(0, 4).forEach((v) => qs.push({ t: 'mc', q: `Which binyan is ${v.inf} (${v.past.hu})?`, a: VERB_BINYANIM[v.binyan], o: BINYAN_ORDER.map((b) => VERB_BINYANIM[b]) }));
  }
  if (u.auto === 'prep-mix' && pack) {
    PREP_UNITS.forEach((pid) => { const pu = pack.units.find((x) => x.id === pid); if (pu) qs = qs.concat(tableQuestions(pu, 2)); });
  }
  if (u.words && u.words.length >= 4) {
    shuffle(u.words).slice(0, 6).forEach((w) => {
      const wrong = shuffle(u.words.filter((x) => x.en !== w.en)).slice(0, 3).map((x) => x.en);
      qs.push({ t: 'mc', q: `What does ${w.he} mean?`, a: w.en, o: shuffle([w.en, ...wrong]) });
    });
    shuffle(u.words).slice(0, 2).forEach((w) => qs.push({ t: 'type', q: `In Hebrew: ${w.en}`, a: w.he.split(' (')[0], alt: w.he.includes('-') ? w.he.split('-') : [] }));
  }
  return shuffle(qs).slice(0, 12);
}

function checkTyped(input, q) {
  const n = normHe(input);
  return [q.a, ...(q.alt || [])].some((a) => normHe(a) === n);
}

let quiz = null;
function startQuiz(u) {
  quiz = { u, qs: buildQuiz(u), i: 0, right: 0, answered: false };
  renderQuizQ();
}
function renderQuizQ() {
  const s = el('unitSheet');
  const { u, qs, i } = quiz;
  if (i >= qs.length) return renderQuizEnd();
  const q = qs[i];
  quiz.answered = false;
  s.innerHTML = `<div class="sheet-inner">
    <div class="sheet-top"><button class="back-btn" id="quizBack">‹ ${escapeHtml(u.en)}</button></div>
    <div class="q-progress"><div style="width:${Math.round(i / qs.length * 100)}%"></div></div>
    <div class="muted small" style="margin-bottom:6px">Question ${i + 1} of ${qs.length}</div>
    <div class="q-text">${bidi(q.q)}</div>
    ${q.t === 'mc'
      ? `<div class="q-opts">${q.o.map((o) => `<button class="q-opt" data-o="${escapeHtml(o)}">${escapeHtml(o)}</button>`).join('')}</div>`
      : `<form id="qForm" autocomplete="off"><input class="q-input" id="qIn" lang="he" dir="rtl" placeholder="Type in Hebrew" autocapitalize="off" autocorrect="off" spellcheck="false"><button class="btn wide" style="margin-top:10px">Check</button></form>`}
    <div id="qFb"></div>
  </div>`;
  el('quizBack').onclick = () => openUnit(u.id);
  if (q.t === 'mc') {
    s.querySelectorAll('.q-opt').forEach((b) => b.onclick = () => answerQuiz(b.dataset.o === q.a, b));
  } else {
    el('qForm').onsubmit = (e) => { e.preventDefault(); if (!quiz.answered) answerQuiz(checkTyped(el('qIn').value, q)); };
    setTimeout(() => el('qIn') && el('qIn').focus(), 50);
  }
}
function answerQuiz(ok, btn) {
  if (quiz.answered) return;
  quiz.answered = true;
  const q = quiz.qs[quiz.i];
  if (ok) quiz.right++;
  logActivity('quiz', ok);
  if (q.verb) recordVerb(q.verb, ok);
  if (btn) {
    el('unitSheet').querySelectorAll('.q-opt').forEach((b) => {
      if (b.dataset.o === q.a) b.classList.add('right'); else if (b === btn) b.classList.add('wrong');
      b.disabled = true;
    });
  }
  const showAns = !ok || q.t === 'type';
  el('qFb').innerHTML = `<div class="feedback ${ok ? 'ok' : 'no'}">
      <div class="fb-title">${ok ? 'Correct' : 'Not quite'}</div>
      ${showAns ? `<div class="fb-ans">${escapeHtml(q.a)} ${hasHebrew(q.a) ? speakBtn(q.a) : ''}</div>` : ''}
    </div>
    <button class="btn wide" id="qNext" style="margin-top:12px">${quiz.i + 1 < quiz.qs.length ? 'Next' : 'See score'}</button>`;
  el('qNext').onclick = () => { quiz.i++; renderQuizQ(); };
  revealIntoView(el('qFb'), '#qNext');
}
async function renderQuizEnd() {
  const { u, qs, right } = quiz;
  const pct = Math.round(right / qs.length * 100);
  const prev = quizScores[u.id];
  quizScores[u.id] = { best: Math.max(pct, prev ? prev.best : 0), last: pct, ts: Date.now() };
  await saveJson(QUIZ_KEY, quizScores);
  el('unitSheet').innerHTML = `<div class="sheet-inner">
    <div class="sheet-top"><button class="back-btn" id="quizBack">‹ ${escapeHtml(u.en)}</button></div>
    <div class="panel" style="text-align:center">
      <div class="score-big">${pct}%</div>
      <p class="muted">${right} of ${qs.length} right${prev ? ` · best ${quizScores[u.id].best}%` : ''}</p>
      <div class="btn-row2"><button class="btn ghost" id="qDone">Done</button><button class="btn" id="qAgain">Try again</button></div>
    </div></div>`;
  el('quizBack').onclick = () => openUnit(u.id);
  el('qDone').onclick = () => openUnit(u.id);
  el('qAgain').onclick = () => startQuiz(u);
}

// ---------- verbs: drill and tables ----------
let verbsTab = 'drill';
let drill = { binyanim: BINYAN_ORDER.slice(), tenses: ['past'], mode: 'type', q: null, answered: false };
let drillFilter = null; // {label, inf: [...]} when started from a unit
let verbSearch = '';

function recordVerb(v, ok) {
  const b = verbStats.binyan[v.binyan] || { r: 0, w: 0 };
  ok ? b.r++ : b.w++;
  verbStats.binyan[v.binyan] = b;
  const s = verbStats.verb[v.inf] || { r: 0, w: 0 };
  ok ? s.r++ : s.w++;
  verbStats.verb[v.inf] = s;
  saveJson(VSTATS_KEY, verbStats);
}
function drillPool() {
  let pool = drillFilter ? VERBS.filter((v) => drillFilter.inf.includes(v.inf)) : VERBS.filter((v) => drill.binyanim.includes(v.binyan));
  return pool.length ? pool : VERBS;
}
function newDrillQuestion() {
  const v = pick(drillPool());
  const tense = pick(drill.tenses);
  const key = tense === 'present' ? pick(PRESENT_KEYS) : pick(PERSON_KEYS);
  const answer = tense === 'present' ? v.present[key] : v.past[key];
  const all = Array.from(new Set([...Object.values(v.past), ...Object.values(v.present)])).filter((f) => f !== answer);
  drill.q = { v, tense, key, answer, alt: tense === 'past' ? pielAlt(v, answer) : [], options: shuffle([answer, ...shuffle(all).slice(0, 3)]) };
  drill.answered = false;
}
function renderVerbs() {
  const v = el('view-verbs');
  v.innerHTML = `<div class="seg" id="verbSeg">
      <button data-t="drill" class="${verbsTab === 'drill' ? 'on' : ''}">Drill</button>
      <button data-t="tables" class="${verbsTab === 'tables' ? 'on' : ''}">All verbs</button>
    </div><div id="verbBody"></div>`;
  el('verbSeg').onclick = (e) => { const b = e.target.closest('button'); if (b) { verbsTab = b.dataset.t; renderVerbs(); } };
  verbsTab === 'drill' ? renderDrill() : renderVerbList();
}
function renderDrill() {
  if (!drill.q) newDrillQuestion();
  const q = drill.q;
  const who = q.tense === 'present' ? PRESENT_HE[q.key] : PERSON_HE[q.key];
  el('verbBody').innerHTML = `
    ${drillFilter
      ? `<div class="chips"><button class="chip on" id="clearFilter">${escapeHtml(drillFilter.label)} ✕</button></div>`
      : `<div class="chips" id="binChips">${BINYAN_ORDER.map((b) => `<button class="chip ${drill.binyanim.includes(b) ? 'on' : ''}" data-b="${b}">${VERB_BINYANIM[b]}</button>`).join('')}</div>`}
    <div class="chips" id="tenseChips">
      <button class="chip ${drill.tenses.includes('present') ? 'on' : ''}" data-t="present">Present</button>
      <button class="chip ${drill.tenses.includes('past') ? 'on' : ''}" data-t="past">Past</button>
      <span style="flex:1"></span>
      <button class="chip ${drill.mode === 'type' ? 'on' : ''}" data-m="type">Type</button>
      <button class="chip ${drill.mode === 'choose' ? 'on' : ''}" data-m="choose">Choose</button>
    </div>
    <div class="panel drill-card">
      <div class="drill-inf">${escapeHtml(q.v.inf)}</div>
      <div class="drill-eng">${escapeHtml(q.v.eng)} · <bdi>${VERB_BINYANIM[q.v.binyan]}</bdi></div>
      <div class="drill-who"><span class="pill">${q.tense === 'present' ? 'Present' : 'Past'}</span><span class="pill he">${escapeHtml(who)}</span></div>
      ${drill.mode === 'type'
        ? `<form id="dForm" autocomplete="off"><input class="q-input" id="dIn" lang="he" dir="rtl" placeholder="Type the form" autocapitalize="off" autocorrect="off" spellcheck="false"><button class="btn wide" style="margin-top:10px">Check</button></form>`
        : `<div class="q-opts">${q.options.map((o) => `<button class="q-opt" data-o="${escapeHtml(o)}">${escapeHtml(o)}</button>`).join('')}</div>`}
      <div id="dFb"></div>
    </div>`;
  if (el('clearFilter')) el('clearFilter').onclick = () => { drillFilter = null; newDrillQuestion(); renderDrill(); };
  if (el('binChips')) el('binChips').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const k = b.dataset.b;
    drill.binyanim = drill.binyanim.includes(k) ? drill.binyanim.filter((x) => x !== k) : [...drill.binyanim, k];
    if (!drill.binyanim.length) drill.binyanim = [k];
    newDrillQuestion(); renderDrill();
  };
  el('tenseChips').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.t) {
      const t = b.dataset.t;
      drill.tenses = drill.tenses.includes(t) ? drill.tenses.filter((x) => x !== t) : [...drill.tenses, t];
      if (!drill.tenses.length) drill.tenses = [t];
    }
    if (b.dataset.m) drill.mode = b.dataset.m;
    newDrillQuestion(); renderDrill();
  };
  if (drill.mode === 'type') {
    el('dForm').onsubmit = (e) => {
      e.preventDefault();
      if (drill.answered) { newDrillQuestion(); renderDrill(); return; }
      const ok = [q.answer, ...q.alt].some((a) => normHe(a) === normHe(el('dIn').value));
      answerDrill(ok);
    };
    setTimeout(() => el('dIn') && el('dIn').focus(), 50);
  } else {
    el('verbBody').querySelectorAll('.q-opt').forEach((b) => b.onclick = () => {
      if (drill.answered) return;
      el('verbBody').querySelectorAll('.q-opt').forEach((x) => {
        if (x.dataset.o === q.answer) x.classList.add('right'); else if (x === b) x.classList.add('wrong');
        x.disabled = true;
      });
      answerDrill(b.dataset.o === q.answer);
    });
  }
}
function answerDrill(ok) {
  drill.answered = true;
  const q = drill.q;
  recordVerb(q.v, ok);
  logActivity('verbs', ok);
  el('dFb').innerHTML = `<div class="feedback ${ok ? 'ok' : 'no'}" style="text-align:left">
      <div class="fb-title">${ok ? 'Correct' : 'Not quite'}</div>
      <div class="fb-ans">${escapeHtml(q.answer)} ${speakBtn(q.answer)}</div>
    </div>
    <div class="btn-row2"><button class="btn ghost" data-lookup="${escapeHtml(q.v.inf)}">Full table</button><button class="btn" id="dNext">Next</button></div>`;
  el('dNext').onclick = () => { newDrillQuestion(); renderDrill(); };
  revealIntoView(el('dFb'), '#dNext');
}
function verbRowHtml(v) {
  return `<div class="verb-li" data-lookup="${escapeHtml(v.inf)}" data-exact="1"><span class="vl-he">${escapeHtml(v.inf)}</span><span class="vl-en">${escapeHtml(v.eng)}${v.custom ? ' <span class="mine-tag">Added</span>' : ''}<br><span class="small"><bdi>${VERB_BINYANIM[v.binyan]}</bdi> · <bdi>${escapeHtml(v.past.hu)}</bdi></span></span><span class="caret">›</span></div>`;
}
// The input is drawn once; only the results underneath change as you type.
// (Redrawing the input itself on every keystroke breaks the Hebrew keyboard on iPhone.)
function renderVerbList() {
  el('verbBody').innerHTML = `<input class="search-in" id="verbFilter" type="search" placeholder="Type a verb: כתב, לכתוב, write" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" value="${escapeHtml(verbSearch)}"><div id="verbResults"></div>`;
  const f = el('verbFilter');
  f.addEventListener('input', () => { verbSearch = f.value; renderVerbResults(); });
  renderVerbResults();
}
function renderVerbResults() {
  const box = el('verbResults');
  if (!box) return;
  const term = verbSearch.trim();
  if (term) {
    const list = searchVerbs(term);
    box.innerHTML = `<div class="panel" style="padding:4px 14px">${list.length
      ? `<div class="label">${list.length} match${list.length === 1 ? '' : 'es'}</div>` + list.map(verbRowHtml).join('')
      : `<p class="muted">No verbs in the app match "${escapeHtml(term)}".</p><button class="btn ghost wide" data-lookup="${escapeHtml(term)}" style="margin-bottom:12px">Look it up</button>`}</div>`;
    return;
  }
  box.innerHTML = `<div class="panel" style="padding:4px 14px">${myVerbs.length ? `<div class="label">Added by you (${myVerbs.length})</div>` + myVerbs.map(verbRowHtml).join('') : `<p class="muted small" style="margin:12px 0 4px">Look up any verb in the search bar and tap Add to my verbs to drill it here.</p>`}${BINYAN_ORDER.map((b) => {
    const vs = VERBS.filter((v) => v.binyan === b);
    return `<div class="label">${VERB_BINYANIM[b]} (${vs.length})</div>` + vs.map(verbRowHtml).join('');
  }).join('')}</div>`;
}

// Rough root of a verb from its infinitive, for searching by root letters (כתב, דבר, זמנ...).
function rootOf(v) {
  let r = normHe(v.inf).replace(/^(להת|להש|להס|להצ|להי|לה|ל)/, (m) => (m === 'להש' ? 'ש' : m === 'להס' ? 'ס' : m === 'להצ' ? 'צ' : ''));
  if (v.group === 'lamed-hey') r = r.replace(/ות$/, 'ה');
  if (r.length > 3) r = r.replace(/[וי](?=.$)/, '');
  if (v.binyan === 'hitpael') r = r.replace(/^([שסצ])[תט]/, '$1');
  return r;
}
// Ranked search over the built-in verbs. Works on partial input: infinitive with or without ל,
// any past or present form, root letters, or English meaning.
function searchVerbsScored(term) {
  const out = [];
  if (hasHebrew(term)) {
    const t = normHe(term).replace(/ /g, '');
    if (!t) return [];
    VERBS.forEach((v) => {
      const inf = normHe(v.inf);
      const infBare = inf.replace(/^ל/, '');
      const forms = [...Object.values(v.past), ...Object.values(v.present)].map(normHe);
      const root = rootOf(v);
      let s = 0;
      if (inf === t || inf === 'ל' + t) s = 100;
      else if (forms.includes(t)) s = 95;
      else if (root === t) s = 90;
      else if (inf.startsWith(t) || infBare.startsWith(t)) s = 70;
      else if (forms.some((f) => f.startsWith(t))) s = 60;
      else if (t.length >= 2 && root.startsWith(t)) s = 50;
      if (s) out.push({ v, s });
    });
  } else {
    const e = normEn(term).replace(/^to /, '');
    if (!e) return [];
    VERBS.forEach((v) => {
      const en = normEn(v.eng);
      const parts = en.split(/ ?, ?/).map((x) => x.replace(/^to /, '').trim());
      let s = 0;
      if (parts.includes(e)) s = 100;
      else if (parts.some((x) => x.startsWith(e))) s = 80;
      else if (en.split(' ').some((w) => w.startsWith(e))) s = 60;
      else if (e.length >= 3 && en.includes(e)) s = 40;
      if (s) out.push({ v, s });
    });
  }
  return out.sort((a, b) => b.s - a.s || a.v.inf.length - b.v.inf.length).slice(0, 40);
}
function searchVerbs(term) { return searchVerbsScored(term).map((x) => x.v); }
// Verbs that are clearly the one asked for (exact infinitive, form or root).
function findVerbs(term) { return searchVerbsScored(term).filter((x) => x.s >= 90).map((x) => x.v); }

// ---------- suggestions under the top search bar ----------
function renderSuggestions() {
  const box = el('suggestBox');
  const term = el('pealimInput').value.trim();
  if (document.activeElement !== el('pealimInput')) { box.hidden = true; return; } // only while typing
  if (!term) { box.hidden = true; box.innerHTML = ''; return; }
  const verbs = searchVerbs(term).slice(0, 8);
  const nt = normHe(term), ne = normEn(term);
  const words = cards.filter((c) => (hasHebrew(term) ? normHe(c.heb).startsWith(nt) : normEn(c.eng).startsWith(ne)))
    .filter((c, i, a) => a.findIndex((x) => normHe(x.heb) === normHe(c.heb)) === i)
    .filter((c) => !verbs.some((v) => normHe(v.inf) === normHe(c.heb))).slice(0, 4);
  box.innerHTML = (verbs.length ? `<div class="label" style="margin-top:4px">Verbs</div>` + verbs.map(verbRowHtml).join('') : '')
    + (words.length ? `<div class="label">Your words</div>` + words.map((c) => `<div class="verb-li" data-lookup="${escapeHtml(c.heb)}"><span class="vl-he">${escapeHtml(c.heb)}</span><span class="vl-en">${escapeHtml(c.eng)}</span><span class="caret">›</span></div>`).join('') : '')
    + `<div class="verb-li" data-lookup="${escapeHtml(term)}"><span class="vl-en" style="color:var(--accent);font-weight:600">Search everything for "${escapeHtml(term)}"</span><span class="caret">›</span></div>`;
  box.hidden = false;
}
let suggestTimer = null;
el('pealimInput').addEventListener('input', () => { clearTimeout(suggestTimer); suggestTimer = setTimeout(renderSuggestions, 120); });
el('pealimInput').addEventListener('focus', () => { if (el('pealimInput').value.trim()) renderSuggestions(); });
function hideSuggestions() { clearTimeout(suggestTimer); el('suggestBox').hidden = true; }

// ---------- lookup (search bar) ----------
let lookupReturn = 'cards';
function verbTableHtml(v) {
  if (v.custom) return `<div class="panel"><div class="lk-head"><span class="lk-word">${escapeHtml(v.inf)}</span>${speakBtn(v.inf)}</div>
    <div class="lk-meta">${escapeHtml(v.eng)} · <bdi>${VERB_BINYANIM[v.binyan] || ''}</bdi> · added by you</div>
    <div class="lk-sec">Present</div><table class="ctable">${PRESENT_KEYS.map((k) => `<tr><td class="p">${PRESENT_HE[k]}</td><td class="f" data-say="${escapeHtml(v.present[k])}">${escapeHtml(v.present[k])}</td></tr>`).join('')}</table>
    <div class="lk-sec">Past</div><table class="ctable">${PERSON_KEYS.map((k) => `<tr><td class="p">${PERSON_HE[k]}</td><td class="f" data-say="${escapeHtml(v.past[k])}">${escapeHtml(v.past[k])}</td></tr>`).join('')}</table>
    <div class="btn-row2"><button class="btn ghost" data-drill="${escapeHtml(v.inf)}">Practise this verb</button></div>
    <button class="btn ghost wide" style="margin-top:8px;color:var(--again);background:none" data-remove-verb="${escapeHtml(v.inf)}">Remove from my verbs</button></div>`;
  return `<div class="panel">
    <div class="lk-head"><span class="lk-word">${escapeHtml(v.inf)}</span>${speakBtn(v.inf)}</div>
    <div class="lk-meta">${escapeHtml(v.eng)} · <bdi>${VERB_BINYANIM[v.binyan]}</bdi> · ${bidi(VERB_GROUPS[v.group] || '')}</div>
    <div class="lk-sec">Present</div>
    <table class="ctable">${PRESENT_KEYS.map((k) => `<tr><td class="p">${PRESENT_HE[k]}</td><td class="f" data-say="${escapeHtml(v.present[k])}">${escapeHtml(v.present[k])}</td></tr>`).join('')}</table>
    <div class="lk-sec">Past</div>
    <table class="ctable">${PERSON_KEYS.map((k) => `<tr><td class="p">${PERSON_HE[k]}</td><td class="f" data-say="${escapeHtml(v.past[k])}">${escapeHtml(v.past[k])}</td></tr>`).join('')}</table>
    <div class="btn-row2"><button class="btn ghost" data-drill="${escapeHtml(v.inf)}">Practise this verb</button></div>
  </div>`;
}
const RELAY_SECTIONS = [
  ['Present', ['AP-ms', 'AP-fs', 'AP-mp', 'AP-fp'], { 'AP-ms': 'הוא (ms)', 'AP-fs': 'היא (fs)', 'AP-mp': 'הם (mp)', 'AP-fp': 'הן (fp)' }],
  ['Past', ['PERF-1s', 'PERF-2ms', 'PERF-2fs', 'PERF-3ms', 'PERF-3fs', 'PERF-1p', 'PERF-2mp', 'PERF-2fp', 'PERF-3p'],
    { 'PERF-1s': 'אני', 'PERF-2ms': 'אתה', 'PERF-2fs': 'את', 'PERF-3ms': 'הוא', 'PERF-3fs': 'היא', 'PERF-1p': 'אנחנו', 'PERF-2mp': 'אתם', 'PERF-2fp': 'אתן', 'PERF-3p': 'הם/הן' }],
  ['Future', ['IMPF-1s', 'IMPF-2ms', 'IMPF-2fs', 'IMPF-3ms', 'IMPF-3fs', 'IMPF-1p', 'IMPF-2mp', 'IMPF-2fp', 'IMPF-3mp', 'IMPF-3fp'],
    { 'IMPF-1s': 'אני', 'IMPF-2ms': 'אתה', 'IMPF-2fs': 'את', 'IMPF-3ms': 'הוא', 'IMPF-3fs': 'היא', 'IMPF-1p': 'אנחנו', 'IMPF-2mp': 'אתם', 'IMPF-2fp': 'אתן', 'IMPF-3mp': 'הם', 'IMPF-3fp': 'הן' }],
  ['Imperative', ['IMP-2ms', 'IMP-2fs', 'IMP-2mp', 'IMP-2fp'], { 'IMP-2ms': 'אתה', 'IMP-2fs': 'את', 'IMP-2mp': 'אתם', 'IMP-2fp': 'אתן' }],
  ['Infinitive', ['INF-L'], { 'INF-L': 'ל־' }],
  ['Forms', ['s', 'p', 'sc', 'pc'], { s: 'Singular', p: 'Plural', sc: 'Singular, construct', pc: 'Plural, construct' }],
  ['Forms', ['ms-a', 'fs-a', 'mp-a', 'fp-a'], { 'ms-a': 'Masculine', 'fs-a': 'Feminine', 'mp-a': 'Masculine plural', 'fp-a': 'Feminine plural' }],
];
// Under a Pealim verb: Practise (if it's in your verbs) or Add to my verbs; Remove for added ones; Save word.
function verbActionsHtml(r) {
  const mine = builtinFor(r);
  const isVerb = !!(r.forms && r.forms['INF-L']);
  const key = escapeHtml(JSON.stringify(relayResultsIndex(r)));
  return `<div class="btn-row2">
      ${mine ? `<button class="btn ghost" data-drill="${escapeHtml(mine.inf)}">Practise this verb</button>`
        : isVerb ? `<button class="btn" data-add-verb="${key}">Add to my verbs</button>` : ''}
      <button class="btn ghost" data-save-he="${escapeHtml(r.title || '')}" data-save-en="${escapeHtml(r.meaning || '')}">Save word</button>
    </div>
    ${mine && mine.custom ? `<button class="btn ghost wide" style="margin-top:8px;color:var(--again);background:none" data-remove-verb="${escapeHtml(mine.inf)}">Remove from my verbs</button>` : ''}`;
}
// Pealim results shown on screen, so a button can find the one it belongs to.
const shownResults = [];
function relayResultsIndex(r) { let i = shownResults.indexOf(r); if (i < 0) { shownResults.push(r); i = shownResults.length - 1; } return i; }
function relayResultHtml(r) {
  const f = r.forms || {};
  const known = new Set(RELAY_SECTIONS.flatMap((s) => s[1]));
  const sections = RELAY_SECTIONS.map(([title, ids, labels]) => {
    const rows = ids.filter((id) => f[id]);
    if (!rows.length) return '';
    return `<div class="lk-sec">${title}</div><table class="ctable">${rows.map((id) => `<tr><td class="p">${escapeHtml(labels[id])}</td><td class="f" data-say="${escapeHtml(f[id].he)}"><span class="pf-he">${escapeHtml(f[id].he)}</span><span class="pf-sub">${escapeHtml(f[id].tr || '')}${f[id].tr && f[id].en ? ' · ' : ''}${escapeHtml(f[id].en || '')}</span></td></tr>`).join('')}</table>`;
  }).join('');
  const other = Object.keys(f).filter((id) => !known.has(id));
  const otherHtml = other.length ? `<div class="lk-sec">Forms</div><table class="ctable">${other.map((id) => `<tr><td class="p">${escapeHtml(f[id].label || id)}</td><td class="f" data-say="${escapeHtml(f[id].he)}">${escapeHtml(f[id].he)}</td><td class="tr">${escapeHtml(f[id].en || '')}</td></tr>`).join('')}</table>` : '';
  return `<div class="panel">
    <div class="lk-head"><span class="lk-word">${escapeHtml(r.title || '')}</span>${speakBtn(r.title || '')}</div>
    <div class="lk-meta">${escapeHtml(r.meaning || '')}</div>
    <div class="lk-meta">${escapeHtml(r.pos || '')}${r.root ? ' · root ' + escapeHtml(r.root) : ''}</div>
    ${sections}${otherHtml}
    ${verbActionsHtml(r)}
    <div class="muted small" style="margin-top:10px">From <a href="${escapeHtml(r.url || 'https://www.pealim.com')}" style="color:inherit">Pealim</a></div>
  </div>`;
}
// Pealim writes infinitives with vowel points and without the extra ו/י of everyday spelling
// (לִכְתֹּב vs לכתוב), and different verbs can share letters (לספור / לספר). So a Pealim result is the
// same as an app verb when the letters match with ו and י ignored AND the binyan matches.
const PEALIM_BINYAN = { "PA'AL": 'paal', "PI'EL": 'piel', "HIF'IL": 'hifil', "NIF'AL": 'nifal', "HITPA'EL": 'hitpael' };
function skeleton(s) { const n = normHe(s); return n.slice(0, 1) + n.slice(1).replace(/[וי]/g, ''); }
function binyanOf(r) { const m = String(r.pos || '').toUpperCase().match(/PA'AL|PI'EL|HIF'IL|NIF'AL|HITPA'EL/); return m ? PEALIM_BINYAN[m[0]] : null; }
function sameVerb(r, v) {
  if (!(r && r.forms && r.forms['INF-L'] && v) || binyanOf(r) !== v.binyan) return false;
  // Pealim's everyday spelling must match exactly when it's there: לשתות "to drink" and
  // לשתות "to flow" (root שתת) share their letters, but not their everyday spelling.
  // A conjugated form settles it (drink שתה, flow שתת).
  const hu = r.forms['PERF-3ms'];
  if (hu && hu.plain && v.past && normHe(hu.plain) !== normHe(v.past.hu)) return false;
  const plain = r.forms['INF-L'].plain;
  if (plain) return normHe(plain) === normHe(v.inf);
  return skeleton(r.forms['INF-L'].he) === skeleton(v.inf);
}
// The app's own verb matching a Pealim result, if any (so it can be drilled).
function builtinFor(r) { return VERBS.find((v) => sameVerb(r, v)) || null; }

// ---------- my verbs: verbs added from Pealim ----------
const PAST_IDS = { ani: 'PERF-1s', ata: 'PERF-2ms', at: 'PERF-2fs', hu: 'PERF-3ms', hi: 'PERF-3fs', anachnu: 'PERF-1p', atem: 'PERF-2mp', aten: 'PERF-2fp', hem: 'PERF-3p' };
const PRESENT_IDS = { ms: 'AP-ms', fs: 'AP-fs', mp: 'AP-mp', fp: 'AP-fp' };
const plainOf = (f) => (f && (f.plain || f.he || '')).replace(/[\u0591-\u05C7]/g, '').replace(/[!?]/g, '').trim();
// Builds a drillable verb from a Pealim result, or null if any present or past form is missing.
function verbFromPealim(r) {
  const f = r.forms || {};
  if (!f['INF-L']) return null;
  const past = {}, present = {};
  for (const [k, id] of Object.entries(PAST_IDS)) { past[k] = plainOf(f[id]); if (!past[k]) return null; }
  for (const [k, id] of Object.entries(PRESENT_IDS)) { present[k] = plainOf(f[id]); if (!present[k]) return null; }
  const eng = (r.meaning || (f['INF-L'].en || '')).split(/,\s*/).slice(0, 2).join(', ');
  return { inf: plainOf(f['INF-L']), eng, binyan: binyanOf(r) || 'paal', group: 'regular', present, past, custom: true, url: r.url || '' };
}
async function saveMyVerbs() { return verifiedSave(MY_VERBS_KEY, JSON.stringify(myVerbs)); }
async function addMyVerb(r) {
  const v = verbFromPealim(r);
  if (!v) { toast('Pealim has no full present and past table for this word, so it can\'t be drilled.'); return null; }
  if (VERBS.some((x) => sameVerb(r, x))) { toast(`${v.inf} is already in your verbs`); return null; }
  myVerbs.push(v); VERBS.push(v);
  if (!(await saveMyVerbs())) { myVerbs.pop(); VERBS.pop(); toast('⚠️ Could not save the verb on this device. Try again.'); return null; }
  // Also add it as a flashcard, unless that word and meaning are already a card.
  if (!findDuplicateCard(v.inf, v.eng)) {
    customCards.push({ id: makeCustomId(), heb: v.inf, eng: v.eng, lesson: 0 });
    await saveCustomCards();
    rebuildCardPool();
  }
  toast(`Added ${v.inf} to your verbs and cards`);
  return v;
}
async function removeMyVerb(inf) {
  const i = myVerbs.findIndex((v) => v.inf === inf);
  if (i < 0) return;
  myVerbs.splice(i, 1);
  const j = VERBS.findIndex((v) => v.custom && v.inf === inf);
  if (j >= 0) VERBS.splice(j, 1);
  await saveMyVerbs();
  toast(`Removed ${inf} from your verbs. Its flashcard stays.`);
}
function wireLookupButtons(root) {
  root.querySelectorAll('[data-add-verb]').forEach((b) => b.onclick = async () => {
    const r = shownResults[+JSON.parse(b.dataset.addVerb)];
    b.disabled = true;
    const v = r && (await addMyVerb(r));
    const box = b.closest('.panel');
    if (v && box) { box.outerHTML = relayResultHtml(r); wireLookupButtons(el('view-lookup')); } else b.disabled = false;
  });
  root.querySelectorAll('[data-remove-verb]').forEach((b) => b.onclick = async () => {
    if (!confirm(`Remove ${b.dataset.removeVerb} from your verbs? It leaves the drills and verb list. Its flashcard stays.`)) return;
    await removeMyVerb(b.dataset.removeVerb);
    const box = b.closest('.panel');
    const r = shownResults.find((x) => x.forms && x.forms['INF-L'] && skeleton(x.forms['INF-L'].he) === skeleton(b.dataset.removeVerb));
    if (box && r) { box.outerHTML = relayResultHtml(r); wireLookupButtons(el('view-lookup')); }
    else openLookup(b.dataset.removeVerb);
  });
  root.querySelectorAll('[data-drill]').forEach((b) => b.onclick = () => {
    drillFilter = { label: b.dataset.drill, inf: [b.dataset.drill] };
    newDrillQuestion(); verbsTab = 'drill'; showView('verbs');
  });
  root.querySelectorAll('[data-save-he]').forEach((b) => b.onclick = async () => {
    await toggleSaved(normHe(b.dataset.saveHe) ? b.dataset.saveHe.replace(/[\u0591-\u05C7]/g, '') : '', b.dataset.saveEn);
    b.textContent = isSaved(b.dataset.saveHe.replace(/[\u0591-\u05C7]/g, '')) ? 'Saved ★' : 'Save word';
  });
}
async function fetchRelay(term) {
  const key = normHe(term) || normEn(term);
  if (lookupCache[key]) return lookupCache[key];
  const res = await fetch(RELAY_URL + '?q=' + encodeURIComponent(term));
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  if (data && data.results) {
    lookupCache[key] = data;
    const keys = Object.keys(lookupCache);
    if (keys.length > 150) delete lookupCache[keys[0]];
    saveJson(LOOKUP_CACHE_KEY, lookupCache);
  }
  return data;
}
// Lookup screen. With exact=true (a verb picked from a list) it shows that verb's table.
// Otherwise: one clear match shows its table; several give a list to choose from, like Pealim.
let relayResults = [];
async function openLookup(term, exact) {
  term = String(term || '').trim();
  if (!term) return;
  hideSuggestions();
  el('pealimInput').blur();
  el('unitSheet').hidden = true;
  if (currentView !== 'lookup') lookupReturn = currentView;
  currentView = 'lookup';
  document.body.dataset.view = 'lookup';
  document.querySelectorAll('.view').forEach((v) => { v.hidden = v.id !== 'view-lookup'; });
  document.querySelectorAll('#tabbar button').forEach((b) => b.classList.remove('active'));
  window.scrollTo(0, 0);

  const scored = searchVerbsScored(term);
  let chosen = [];
  if (exact) chosen = VERBS.filter((v) => v.inf === term);
  if (!chosen.length) {
    // Go straight to a verb only for an exact infinitive or conjugated form; roots give a list.
    const top = scored.filter((x) => x.s >= 95);
    if (top.length === 1) chosen = [top[0].v];
  }
  const choices = chosen.length ? [] : scored.map((x) => x.v).slice(0, 15);
  // Matching words from your own cards and the ulpan pack (not when a verb was picked).
  const nt = normHe(term), ne = normEn(term);
  const mine = exact ? [] : cards.filter((c) => (hasHebrew(term) ? normHe(c.heb).split(' ').includes(nt) || normHe(c.heb) === nt : normEn(c.eng).split(' ').includes(ne)))
    .filter((c, i, a) => a.findIndex((x) => normHe(x.heb) === normHe(c.heb) && normEn(x.eng) === normEn(c.eng)) === i).slice(0, 6);
  const v = el('view-lookup');
  v.innerHTML = `<div class="sheet-top"><button class="back-btn" id="lkBack">‹ Back</button><span class="muted" style="flex:1;text-align:right">${escapeHtml(term)}</span></div>
    <div id="chosenBox">${chosen.map(verbTableHtml).join('')}</div>
    <div id="otherBox"></div>
    ${choices.length ? `<div class="label">Choose a verb (${choices.length})</div><div class="panel" style="padding:4px 14px">${choices.map(verbRowHtml).join('')}</div>` : ''}
    ${mine.length ? `<div class="label">In your words</div><div class="panel" style="padding:4px 14px">${mine.map((c) => `<div class="word-li"><div class="wl-text"><div class="wl-he">${escapeHtml(c.heb)}</div><div class="wl-en">${escapeHtml(c.eng)} · ${escapeHtml(lessonLabel(c.lesson))}</div></div>${speakBtn(c.heb)}</div>`).join('')}</div>` : ''}
    <div id="relayBox">${RELAY_URL && !chosen.length ? '<div class="panel muted">Looking it up on Pealim…</div>' : ''}</div>
    <div class="btn-row2"><a class="btn ghost" style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="${escapeHtml(pealimUrl(chosen.length ? chosen[0].inf : term))}">Open on Pealim ↗</a></div>`;
  el('lkBack').onclick = () => showView(lookupReturn);
  wireLookupButtons(v);
  if (chosen.length) {
    // Show the app's table straight away, then swap in Pealim's full one (future, vowels, English).
    if (!RELAY_URL) return;
    try {
      const data = await fetchRelay(chosen[0].inf);
      if (currentView !== 'lookup' || !el('chosenBox')) return;
      const r = (data.results || []).find((x) => sameVerb(x, chosen[0]));
      if (r) { el('chosenBox').innerHTML = relayResultHtml(r); wireLookupButtons(el('chosenBox')); }
      // A typed form (not a verb picked from a list) can also be another word: list Pealim's other matches.
      if (!exact && normHe(term) !== normHe(chosen[0].inf)) {
        const more = ((await fetchRelay(term)).results || []).filter((x) => x.forms && Object.keys(x.forms).length && !sameVerb(x, chosen[0]));
        if (more.length && currentView === 'lookup' && el('otherBox')) {
          relayResults = more;
          el('otherBox').innerHTML = `<div class="label">Other words on Pealim</div><div class="panel" style="padding:4px 14px">${more.map((x, i) => `<div class="verb-li" data-relay="${i}"><span class="vl-he">${escapeHtml(x.title || '')}</span><span class="vl-en">${escapeHtml(x.meaning || '')}<br><span class="small">${escapeHtml(x.pos || '')}</span></span><span class="caret">›</span></div>`).join('')}</div>`;
          el('otherBox').querySelectorAll('[data-relay]').forEach((row) => row.onclick = () => {
            el('chosenBox').innerHTML = relayResultHtml(relayResults[+row.dataset.relay]);
            wireLookupButtons(el('chosenBox'));
            el('otherBox').innerHTML = '';
            window.scrollTo(0, 0);
          });
        }
      }
    } catch (e) { /* offline: the app's own table stays */ }
    return;
  }
  if (!RELAY_URL) {
    if (!choices.length && !mine.length) el('relayBox').innerHTML = `<div class="panel"><p class="muted" style="margin:0">Nothing in the app's verb list or your words matches "${escapeHtml(term)}". Open it on Pealim for the full table.</p></div>`;
    return;
  }
  try {
    const data = await fetchRelay(term);
    if (currentView !== 'lookup') return;
    relayResults = (data.results || []).filter((r) => r && r.forms && Object.keys(r.forms).length);
    if (!relayResults.length) {
      el('relayBox').innerHTML = choices.length || mine.length ? '' : `<div class="panel"><p class="muted" style="margin:0">Pealim found nothing for "${escapeHtml(term)}". Check the spelling, or try the infinitive (with ל).</p></div>`;
    } else if (relayResults.length === 1 && !choices.length) {
      el('relayBox').innerHTML = relayResultHtml(relayResults[0]);
      wireLookupButtons(el('relayBox'));
    } else {
      el('relayBox').innerHTML = `<div class="label">${choices.length ? 'More on Pealim' : 'Choose a word'}</div><div class="panel" style="padding:4px 14px">${relayResults.map((r, i) => `<div class="verb-li" data-relay="${i}"><span class="vl-he">${escapeHtml(r.title || '')}</span><span class="vl-en">${escapeHtml(r.meaning || '')}<br><span class="small">${escapeHtml(r.pos || '')}</span></span><span class="caret">›</span></div>`).join('')}</div>`;
      el('relayBox').querySelectorAll('[data-relay]').forEach((row) => row.onclick = () => {
        el('relayBox').innerHTML = relayResultHtml(relayResults[+row.dataset.relay]);
        wireLookupButtons(el('relayBox'));
        el('relayBox').scrollIntoView({ block: 'start' });
      });
    }
  } catch (e) {
    el('relayBox').innerHTML = choices.length || mine.length ? '' : `<div class="panel"><p class="muted" style="margin:0">Couldn't reach Pealim just now (no connection?). Use the button below to open it directly.</p></div>`;
  }
}

// ---------- listening ----------
let listenMode = 'choose';
let listenSource = 'ulpan';
let lq = null;
function listenPool() {
  let pool = [];
  if (listenSource === 'ulpan' && pack) {
    pack.units.forEach((u) => {
      (u.examples || []).forEach((x) => pool.push({ he: x[0], en: x[1] }));
      (u.phrases || []).forEach((p) => pool.push({ he: p[0], en: p[1] }));
    });
  }
  if (listenSource === 'words' && pack) {
    pack.units.forEach((u) => (u.words || []).forEach((w) => pool.push({ he: w.he.split(' (')[0], en: w.en })));
  }
  if (listenSource === 'mine' || !pool.length) {
    pool = pool.concat(cards.filter((c) => c.heb.length <= 30 && !String(c.lesson).startsWith('U:')).map((c) => ({ he: c.heb, en: c.eng })));
  }
  return pool;
}
function newListenQ() {
  const pool = listenPool();
  const item = pick(pool);
  const wrong = shuffle(pool.filter((p) => p.en !== item.en)).slice(0, 3).map((p) => p.en);
  lq = { item, options: shuffle([item.en, ...wrong]), answered: false };
}
function renderListen() {
  if (!lq) newListenQ();
  const v = el('view-listen');
  const rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  v.innerHTML = `<div class="seg" id="lsSeg">
      <button data-m="choose" class="${listenMode === 'choose' ? 'on' : ''}">Listen</button>
      <button data-m="dictation" class="${listenMode === 'dictation' ? 'on' : ''}">Dictation</button>
      <button data-m="speak" class="${listenMode === 'speak' ? 'on' : ''}">Speak</button>
    </div>
    <div class="chips" id="lsSrc">
      ${pack ? `<button class="chip ${listenSource === 'ulpan' ? 'on' : ''}" data-s="ulpan">Ulpan sentences</button><button class="chip ${listenSource === 'words' ? 'on' : ''}" data-s="words">Ulpan words</button>` : ''}
      <button class="chip ${listenSource === 'mine' || !pack ? 'on' : ''}" data-s="mine">My lessons</button>
    </div>
    <div class="panel" id="lsCard"></div>`;
  el('lsSeg').onclick = (e) => { const b = e.target.closest('button'); if (b) { listenMode = b.dataset.m; newListenQ(); renderListen(); } };
  el('lsSrc').onclick = (e) => { const b = e.target.closest('button'); if (b) { listenSource = b.dataset.s; newListenQ(); renderListen(); } };
  const c = el('lsCard');
  const it = lq.item;
  if (listenMode === 'choose') {
    c.innerHTML = `<button class="play-big" id="lsPlay" aria-label="Play"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg></button>
      <p class="muted" style="text-align:center;margin:0 0 14px">What does it mean?</p>
      <div class="q-opts">${lq.options.map((o) => `<button class="q-opt" data-o="${escapeHtml(o)}">${escapeHtml(o)}</button>`).join('')}</div><div id="lsFb"></div>`;
    c.querySelectorAll('.q-opt').forEach((b) => b.onclick = () => {
      if (lq.answered) return;
      const ok = b.dataset.o === it.en;
      c.querySelectorAll('.q-opt').forEach((x) => { if (x.dataset.o === it.en) x.classList.add('right'); else if (x === b) x.classList.add('wrong'); x.disabled = true; });
      finishListen(ok);
    });
  } else if (listenMode === 'dictation') {
    c.innerHTML = `<button class="play-big" id="lsPlay" aria-label="Play"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg></button>
      <div style="text-align:center"><button class="chip" id="lsSlow">Play slower</button></div>
      <p class="muted" style="text-align:center">Type what you hear</p>
      <form id="lsForm" autocomplete="off"><input class="q-input" id="lsIn" lang="he" dir="rtl" autocapitalize="off" autocorrect="off" spellcheck="false"><button class="btn wide" style="margin-top:10px">Check</button></form><div id="lsFb"></div>`;
    el('lsSlow').onclick = () => speak(it.he, 0.6);
    el('lsForm').onsubmit = (e) => { e.preventDefault(); if (lq.answered) { newListenQ(); renderListen(); return; } finishListen(normHe(el('lsIn').value) === normHe(it.he)); };
  } else {
    c.innerHTML = `<p class="muted" style="text-align:center;margin:4px 0">Say this in Hebrew</p>
      <div class="q-text" style="text-align:center">${escapeHtml(it.en)}</div>
      ${rec ? `<button class="play-big" id="lsMic" aria-label="Speak"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button><p class="muted small" style="text-align:center" id="lsHeard">Tap the microphone and speak</p>` : ''}
      <div class="btn-row2"><button class="btn ghost" id="lsShow">Show answer</button></div><div id="lsFb"></div>`;
    if (rec) el('lsMic').onclick = () => {
      const r = new rec();
      r.lang = 'he-IL'; r.interimResults = false; r.maxAlternatives = 3;
      el('lsHeard').textContent = 'Listening…';
      r.onresult = (ev) => {
        const alts = Array.from(ev.results[0]).map((a) => a.transcript);
        el('lsHeard').textContent = 'Heard: ' + alts[0];
        finishListen(alts.some((a) => normHe(a) === normHe(it.he)));
      };
      r.onerror = () => { el('lsHeard').textContent = 'Could not hear you. Check microphone access, or use Show answer.'; };
      r.start();
    };
    el('lsShow').onclick = () => {
      el('lsFb').innerHTML = `<div class="reveal-he">${escapeHtml(it.he)} ${speakBtn(it.he)}</div>
        <div class="btn-row2"><button class="btn ghost" id="lsNo">Not yet</button><button class="btn" id="lsYes">I got it</button></div>`;
      revealIntoView(el('lsFb'));
      el('lsNo').onclick = () => { logActivity('listen', false); newListenQ(); renderListen(); };
      el('lsYes').onclick = () => { logActivity('listen', true); newListenQ(); renderListen(); };
    };
  }
  if (el('lsPlay')) { el('lsPlay').onclick = () => speak(it.he); }
}
function finishListen(ok) {
  lq.answered = true;
  logActivity('listen', ok);
  const it = lq.item;
  el('lsFb').innerHTML = `<div class="feedback ${ok ? 'ok' : 'no'}"><div class="fb-title">${ok ? 'Correct' : 'Not quite'}</div>
    <div class="fb-ans">${escapeHtml(it.he)} ${speakBtn(it.he)}</div><div class="muted">${escapeHtml(it.en)}</div></div>
    <button class="btn wide" id="lsNext" style="margin-top:12px">Next</button>`;
  el('lsNext').onclick = () => { newListenQ(); renderListen(); };
  revealIntoView(el('lsFb'), '#lsNext');
}

// ---------- progress ----------
function renderStats() {
  const today = activity[dayKey()] || { n: 0, ok: 0 };
  const pct = Math.min(100, Math.round(today.n / dailyGoal * 100));
  const days = [];
  for (let i = 13; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); days.push(d); }
  const max = Math.max(1, ...days.map((d) => (activity[dayKey(d)] || {}).n || 0));
  let mastered = 0, learning = 0;
  cards.forEach((c) => { const st = progress[c.id]; if (st && st.box >= 5) mastered++; else if (st && st.box >= 1) learning++; });
  const againCount = {};
  history.forEach((h) => { if (h.result === 'again') againCount[h.id] = (againCount[h.id] || 0) + 1; });
  const weak = Object.entries(againCount).sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ c: cards.find((x) => x.id === id), n })).filter((x) => x.c).slice(0, 8);
  const weakVerbs = Object.entries(verbStats.verb).filter(([, s]) => s.w > 0).sort((a, b) => (b[1].w / (b[1].r + b[1].w)) - (a[1].w / (a[1].r + a[1].w)) || b[1].w - a[1].w).slice(0, 6);
  const tried = pack ? pack.units.filter((u) => quizScores[u.id]).length : 0;
  el('view-stats').innerHTML = `
    <div class="panel">
      <div style="display:flex;justify-content:space-between;align-items:baseline"><h3>Today</h3><span class="muted">${today.n} / ${dailyGoal} answers</span></div>
      <div class="goal-bar"><div style="width:${pct}%"></div></div>
      <div style="display:flex;align-items:center;gap:8px" class="muted small">Daily goal
        <button class="icon-btn" id="goalMinus" aria-label="Lower goal">−</button><b>${dailyGoal}</b><button class="icon-btn" id="goalPlus" aria-label="Raise goal">+</button>
        <span style="flex:1;text-align:right">${today.n ? Math.round(today.ok / today.n * 100) + '% right' : ''}</span></div>
    </div>
    <div class="stat-grid">
      <div class="panel"><div class="big-num">${streakDays()}</div><div class="muted">day streak</div></div>
      <div class="panel"><div class="big-num">${mastered}</div><div class="muted">words mastered</div></div>
      <div class="panel"><div class="big-num">${learning}</div><div class="muted">words learning</div></div>
      <div class="panel"><div class="big-num">${pack ? tried + '/' + pack.units.length : '0'}</div><div class="muted">ulpan quizzes done</div></div>
    </div>
    <div class="panel"><h3>Last 14 days</h3>
      <div class="days">${days.map((d) => { const n = (activity[dayKey(d)] || {}).n || 0; return `<div class="d"><div class="bar ${n ? '' : 'zero'}" style="height:${Math.round(n / max * 70)}px" title="${n}"></div><span class="dl">${'SMTWTFS'[d.getDay()]}</span></div>`; }).join('')}</div>
    </div>
    <div class="panel"><h3>Verbs by binyan</h3>
      ${BINYAN_ORDER.map((b) => { const s = verbStats.binyan[b] || { r: 0, w: 0 }; const t = s.r + s.w; const p = t ? Math.round(s.r / t * 100) : 0;
        return `<div class="acc-row"><span class="an">${VERB_BINYANIM[b]}</span><span class="at"><div style="width:${p}%"></div></span><span class="ap">${t ? p + '% of ' + t : 'not tried'}</span></div>`; }).join('')}
      ${weakVerbs.length ? `<div class="label">Verbs to review</div>${weakVerbs.map(([inf, s]) => `<div class="verb-li" data-lookup="${escapeHtml(inf)}"><span class="vl-he">${escapeHtml(inf)}</span><span class="vl-en">${s.w} wrong, ${s.r} right</span><span class="caret">›</span></div>`).join('')}` : ''}
    </div>
    <div class="panel"><h3>Words to review</h3>
      ${weak.length ? weak.map(({ c, n }) => `<div class="word-li"><div class="wl-text"><div class="wl-he">${escapeHtml(c.heb)}</div><div class="wl-en">${escapeHtml(c.eng)} · "again" ${n}×</div></div>${speakBtn(c.heb)}<button class="icon-btn" data-lookup="${escapeHtml(c.heb)}" aria-label="Look up">${ICON_SEARCH}</button></div>`).join('')
        : '<p class="muted" style="margin:0">Words you mark "Again" will show up here.</p>'}
    </div>`;
  el('goalMinus').onclick = async () => { dailyGoal = Math.max(10, dailyGoal - 10); await saveJson(GOAL_KEY, dailyGoal); renderStats(); };
  el('goalPlus').onclick = async () => { dailyGoal = Math.min(300, dailyGoal + 10); await saveJson(GOAL_KEY, dailyGoal); renderStats(); };
}

// ---------- backup hooks used by Export / Import ----------
async function exportExtra() {
  return { pack, verbStats, quizScores, activity, dailyGoal, myVerbs };
}
async function importExtra(x) {
  let ok = true;
  if (x.pack) ok = (await verifiedSave(PACK_KEY, JSON.stringify(x.pack))) && ok;
  if (x.verbStats) ok = (await verifiedSave(VSTATS_KEY, JSON.stringify(x.verbStats))) && ok;
  if (x.quizScores) ok = (await verifiedSave(QUIZ_KEY, JSON.stringify(x.quizScores))) && ok;
  if (x.activity) ok = (await verifiedSave(ACT_KEY, JSON.stringify(x.activity))) && ok;
  if (x.dailyGoal) ok = (await verifiedSave(GOAL_KEY, JSON.stringify(x.dailyGoal))) && ok;
  if (x.myVerbs) ok = (await verifiedSave(MY_VERBS_KEY, JSON.stringify(x.myVerbs))) && ok;
  return ok;
}

// ---------- start ----------
(async function initUlpan() {
  if (!Storage.mode) await Storage.detect();
  pack = await loadJson(PACK_KEY, null);
  verbStats = await loadJson(VSTATS_KEY, { binyan: {}, verb: {} });
  quizScores = await loadJson(QUIZ_KEY, {});
  activity = await loadJson(ACT_KEY, {});
  dailyGoal = await loadJson(GOAL_KEY, 30);
  lookupCache = await loadJson(LOOKUP_CACHE_KEY, {});
  myVerbs = await loadJson(MY_VERBS_KEY, []);
  loadBuiltInPack();
  myVerbs.forEach((v) => { if (!VERBS.some((x) => x.inf === v.inf && x.binyan === v.binyan)) VERBS.push(v); });
  updateStreakChip();
  if (pack) applyPack();
})();
