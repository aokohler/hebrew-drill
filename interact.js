// Easier, more hands-on practice, and word tracking.
//  - Hebrew keys inside the app, so answers never depend on the phone's keyboard
//  - letter tiles for single answers, tap/swipe flashcards, automatic "Next" after a right answer
//  - a question to answer straight from the home screen
//  - "My words": every word, how well you know it, and what trips you up
const KEYS_KEY = 'hebrew-keys-v1';        // 'app' | 'phone'
const WORDSTATS_KEY = 'hebrew-word-stats-v1'; // exercise results per word: { word: {r, w, last} }
let keysMode = TOUCH_SCREEN ? 'app' : 'phone';
let wordStats = {};

// ---------- Hebrew keys ----------
const HEB_ROWS = ['קראטוןםפ', 'שדגכעיחלךף', 'זסבהנמצתץ'];
const isHebBox = (n) => !!(n && n.matches && n.matches(':is(input, textarea)[lang=he]'));
let keyTarget = null;
const keyPanel = document.createElement('div');
keyPanel.className = 'heb-keys'; keyPanel.id = 'hebKeys'; keyPanel.hidden = true;
keyPanel.innerHTML = HEB_ROWS.map((r, i) => `<div class="hk-row">${[...r].map((c) => `<button type="button" tabindex="-1" data-key="${c}">${c}</button>`).join('')}${i === 0 ? '<button type="button" tabindex="-1" class="hk-wide" data-key="del" aria-label="Delete">⌫</button>' : ''}</div>`).join('')
  + `<div class="hk-row"><button type="button" tabindex="-1" class="hk-wide" data-key="phone">Phone keys</button><button type="button" tabindex="-1" class="hk-space" data-key=" " aria-label="Space">space</button><button type="button" tabindex="-1" class="hk-go" data-key="go">Next</button></div>`;
document.body.appendChild(keyPanel);
function prepBox(n) { const own = keysMode === 'app'; n.readOnly = own; n.inputMode = own ? 'none' : 'text'; }
function hideKeys() { keyPanel.hidden = true; document.body.classList.remove('keys-on'); if (keyTarget) keyTarget.classList.remove('key-target'); keyTarget = null; }
function showKeys(n) {
  if (keyTarget && keyTarget !== n) keyTarget.classList.remove('key-target');
  keyTarget = n; n.classList.add('key-target');
  keyPanel.hidden = false; document.body.classList.add('keys-on');
  setTimeout(() => {
    if (keyTarget !== n) return;
    const over = n.getBoundingClientRect().bottom + 24 - keyPanel.getBoundingClientRect().top;
    if (over > 0) (n.closest('.sheet') || window).scrollBy({ top: over, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, 40);
}
// The box must be marked before it gets focus, or the phone opens its own keyboard.
new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => {
  if (n.nodeType !== 1) return;
  if (isHebBox(n)) prepBox(n); else n.querySelectorAll(':is(input, textarea)[lang=he]').forEach(prepBox);
}))).observe(document.body, { childList: true, subtree: true });
document.addEventListener('focusin', (e) => {
  if (keysMode === 'app' && isHebBox(e.target)) { prepBox(e.target); showKeys(e.target); }
  else if (!keyPanel.contains(e.target)) hideKeys();
});
document.addEventListener('focusout', () => setTimeout(() => { if (keyTarget && document.activeElement !== keyTarget) hideKeys(); }, 0));
keyPanel.addEventListener('pointerdown', (e) => e.preventDefault()); // keep the box focused
keyPanel.addEventListener('mousedown', (e) => e.preventDefault());
keyPanel.addEventListener('click', (e) => {
  const b = e.target.closest('[data-key]');
  const n = keyTarget;
  if (!b || !n) return;
  const k = b.dataset.key;
  if (k === 'phone') { setKeysMode('phone'); n.blur(); n.focus(); return; }
  if (k === 'go') {
    const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    if (n.dispatchEvent(ev) && n.form) n.form.requestSubmit(); // several boxes: Enter moves on; last box: check
    return;
  }
  n.value = k === 'del' ? [...n.value].slice(0, -1).join('') : n.value + k;
  n.scrollTop = n.scrollHeight;
  n.dispatchEvent(new Event('input', { bubbles: true }));
});
async function setKeysMode(m) {
  keysMode = m;
  hideKeys();
  document.querySelectorAll(':is(input, textarea)[lang=he]').forEach(prepBox);
  if (el('keysNote')) el('keysNote').textContent = m === 'app' ? 'In the app' : 'Phone keyboard';
  await saveJson(KEYS_KEY, m);
}

// ---------- word stats from exercises ----------
function noteWord(heb, ok) {
  const k = normHe(heb);
  if (!k) return;
  const s = wordStats[k] = wordStats[k] || { r: 0, w: 0 };
  s[ok ? 'r' : 'w']++; s.last = Date.now();
}
function noteItem(item, ok) {
  if (item.t === 'match') { if (ok) item.pairs.forEach((p) => noteWord(p[0], true)); }
  else if (item.verb) noteWord(item.verb.inf || item.verb, ok);
  else if (typeof item.a === 'string' && hasHebrew(item.a)) noteWord(item.a, ok);
  else return;
  saveJson(WORDSTATS_KEY, wordStats);
}

// ---------- exercises: tiles, tap and swipe ----------
const _playItemBase = playItem;
playItem = function (box, item, done) {
  _playItemBase(box, item, done);
  playItem.current = item;
  if (item.t === 'card') cardGestures(box);
  const input = box.querySelector('.x-in');
  if (input && keysMode === 'app') letterTiles(box, input, item);
};
function letterTiles(box, input, item) {
  const answer = String(item.a || '').replace(/[\u0591-\u05C7]/g, '').trim();
  const letters = [...answer].filter((c) => /[א-ת]/.test(c));
  if (!letters.length || letters.length > 14) return;
  const extra = shuffle([...'אבגדהוחיכלמנרשת'].filter((c) => !letters.includes(c))).slice(0, letters.length > 7 ? 2 : 3);
  const tiles = shuffle(letters.concat(extra)).map((c) => ({ c, used: false }));
  const spaced = /\s/.test(answer);
  let picked = [];
  const form = box.querySelector('.x-form'), check = form.querySelector('button');
  input.tabIndex = -1; input.style.pointerEvents = 'none'; input.placeholder = 'Tap the letters';
  const pad = document.createElement('div');
  pad.className = 'letter-pad';
  input.after(pad);
  const draw = () => {
    input.value = picked.map((t) => t.c).join('');
    check.disabled = !picked.length;
    pad.innerHTML = `<div class="lp-tiles">${tiles.map((t, i) => `<button type="button" class="tile lp" data-i="${i}" ${t.used ? 'disabled' : ''}>${t.c}</button>`).join('')}</div>
      <div class="lp-tools">${spaced ? '<button type="button" class="btn ghost" data-act="space">Space</button>' : ''}<button type="button" class="btn ghost" data-act="del">⌫ Undo</button><button type="button" class="btn ghost" data-act="type">Use keys</button></div>`;
  };
  pad.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || box.querySelector('.x-next')) return;
    if (b.dataset.i != null) { const t = tiles[+b.dataset.i]; t.used = true; picked.push(t); }
    else if (b.dataset.act === 'space') picked.push({ c: ' ' });
    else if (b.dataset.act === 'del') { const t = picked.pop(); if (t) t.used = false; }
    else { pad.remove(); input.tabIndex = 0; input.style.pointerEvents = ''; input.placeholder = 'Type in Hebrew'; check.disabled = false; prepBox(input); input.focus(); return; }
    draw();
  });
  draw();
}
function cardGestures(box) {
  const card = box.querySelector('.x-card');
  const reveal = box.querySelector('.x-reveal');
  if (!card || !reveal) return;
  card.classList.add('tappable');
  card.addEventListener('click', (e) => { if (!e.target.closest('button') && reveal.isConnected) reveal.click(); });
  let x0 = null, y0 = 0;
  const open = () => !reveal.isConnected;
  box.ontouchstart = (e) => { if (!open() || !card.isConnected || e.target.closest('button')) { x0 = null; return; } x0 = e.changedTouches[0].clientX; y0 = e.changedTouches[0].clientY; };
  box.ontouchmove = (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    if (Math.abs(dx) < Math.abs(e.changedTouches[0].clientY - y0)) return;
    card.style.transform = `translateX(${dx}px) rotate(${dx / 30}deg)`;
    card.dataset.side = dx > 60 ? 'good' : dx < -60 ? 'again' : '';
  };
  box.ontouchend = () => {
    if (x0 === null) return;
    x0 = null;
    const b = card.dataset.side && box.querySelector(`[data-g=${card.dataset.side}]`);
    card.style.transform = '';
    if (b) b.click();
  };
  reveal.addEventListener('click', () => {
    if (TOUCH_SCREEN) box.querySelector('.x-cardbtns').insertAdjacentHTML('beforeend', '<p class="muted small swipe-tip">Or swipe: left for Again, right for Good</p>');
  });
}

// ---------- a question on the home screen ----------
let homeQ = null, homeBusy = false;
const homeSeen = [];
function gradeCard(c, ok) {
  const st = getCardState(c.id);
  let bx = st.box, due = st.dueAt;
  if (!ok) { bx = 0; due = Date.now(); }
  else if (!progress[c.id] || due <= Date.now()) { bx = Math.min(INTERVALS.length - 1, bx + 1); due = Date.now() + INTERVALS[bx] * DAY; } // not due yet: leave its schedule alone
  progress[c.id] = { box: bx, dueAt: due };
  logHistoryEntry(c, ok ? 'good' : 'again');
  saveProgress(); saveHistory(); updateStats();
}
function nextHomeQ() {
  const usable = cards.filter((c) => c.heb && c.eng && c.eng.length < 40 && hasHebrew(c.heb) && !homeSeen.includes(c.id));
  if (focusId() !== 'all') { // a topic is chosen: only its words
    const list = focusOrder(focusCards()), c = list.find((x) => !homeSeen.includes(x.id)) || list[0];
    homeQ = c ? { c } : null;
    if (c) { homeSeen.push(c.id); if (homeSeen.length > Math.min(30, list.length - 1)) homeSeen.shift(); }
    return;
  }
  if (!usable.length) { homeQ = null; return; }
  const saved = new Set((savedWords || []).map((w) => stripNiqqud(w.heb)));
  const now = Date.now(), cu = currentUnit();
  const pools = [
    usable.filter((c) => progress[c.id] && getCardState(c.id).dueAt <= now),
    usable.filter((c) => !progress[c.id] && saved.has(stripNiqqud(c.heb))),
    usable.filter((c) => !progress[c.id] && cu && c.lesson === 'U:' + cu.id),
    usable.filter((c) => !progress[c.id] && String(c.lesson).startsWith('U:')), // checked booklet words before the old scanned list
    usable.filter((c) => !progress[c.id]), usable];
  homeQ = { c: pick(pools.find((p) => p.length)) };
  homeSeen.push(homeQ.c.id); if (homeSeen.length > 30) homeSeen.shift();
}
function drawHomeQ() {
  const card = el('todayCard');
  if (!card) return;
  let box = el('homeQ');
  if (!box) {
    box = document.createElement('div'); box.id = 'homeQ'; box.className = 'home-q';
    card.querySelector('.tc-row').after(box);
  }
  if (!homeQ) nextHomeQ();
  if (!homeQ) { box.remove(); return; }
  const { c } = homeQ;
  // English only: recalling the word teaches more than recognising it, so the Hebrew stays hidden until you've tried.
  box.innerHTML = `<div class="hq-label">Say it in Hebrew</div><div class="hq-en">${escapeHtml(c.eng)}</div>
    <div class="hq-ans" aria-live="polite">${homeQ.shown ? `<span class="hq-he he">${escapeHtml(c.heb)}</span>${speakBtn(c.heb)}` : ''}</div>
    ${homeQ.shown ? '<div class="btn-row2"><button class="btn ghost" id="hqNo">Didn’t know</button><button class="btn hq-yes" id="hqYes">Knew it</button></div>' : '<button class="btn ghost wide" id="hqShow">Show the Hebrew</button>'}`;
  if (!homeQ.shown) { el('hqShow').onclick = () => { homeQ.shown = true; drawHomeQ(); }; return; }
  const answer = (ok) => {
    if (homeBusy) return;
    homeBusy = true;
    gradeCard(c, ok);
    logActivity('cards', ok);
    setTimeout(() => { homeBusy = false; homeQ = null; renderTodayCard(); }, 350);
  };
  el('hqNo').onclick = () => answer(false);
  el('hqYes').onclick = () => answer(true);
}
const _renderTodayBeforeQ = renderTodayCard;
renderTodayCard = function () { if (homeBusy && el('homeQ')) return; _renderTodayBeforeQ(); drawHomeQ(); simplifyHome(); };

// Home: one question, one big button, three rows. The full flashcard deck opens on its own.
function simplifyHome() {
  const n = (activity[dayKey()] || { n: 0 }).n;
  const sub = document.querySelector('#todayCard .tc-text .small');
  if (sub) sub.textContent = n >= dailyGoal ? 'Daily goal reached' : n ? `${n} of ${dailyGoal} answers today` : 'One answer starts your day';
  const quick = el('quickGo'), full = el('todayGo');
  if (quick && full) {
    quick.textContent = 'Practise · 2 min';
    quick.parentElement.className = 'home-go'; quick.parentElement.prepend(quick);
    full.className = 'home-long'; full.hidden = true;
    const f = document.createElement('button');
    f.id = 'focusBtn'; f.className = 'focus-btn'; f.innerHTML = focusLine(); f.onclick = openFocus;
    quick.after(f);
  }
  let rows = el('homeRows');
  if (!rows) { rows = document.createElement('div'); rows.id = 'homeRows'; rows.className = 'panel home-rows'; el('todayCard').after(rows); }
  const set = hwSets()[hwSets().length - 1], hc = set && hwCount(set), w = wordCounts(wordRows());
  const row = (id, title, note) => `<button class="home-row" id="${id}"><span>${title}</span><span class="hr-note">${note}</span><span class="caret" aria-hidden="true">›</span></button>`;
  rows.innerHTML = (set && hc.done < hc.total ? row('hrHomework', 'Homework', `${escapeHtml(set.title)}, ${hc.done} of ${hc.total}`) : '')
    + row('hrWords', 'My words', w.tricky ? `${w.tricky} tricky, ${w.learning} learning` : `${w.learning} learning`);
  if (el('hrHomework')) el('hrHomework').onclick = () => openHomework(set.id);
  el('hrWords').onclick = () => openWords();
}
function openDeck(open) {
  el('deckBox').hidden = !open;
  if (el('todayCard')) el('todayCard').hidden = open;
  if (el('homeRows')) el('homeRows').hidden = open;
  window.scrollTo(0, 0);
  if (!open) renderTodayCard();
}
el('deckClose').onclick = () => openDeck(false);
el('tabbar').addEventListener('click', (e) => { const b = e.target.closest('button[data-view]'); if (b && b.dataset.view === 'cards') openDeck(false); });
const _homeworkBack = openHomework;
openHomework = function (id) {
  _homeworkBack(id);
  const home = currentView === 'cards', b = el('hwBack');
  if (home && b) { b.textContent = '‹ Home'; b.onclick = closeSheet; }
};

// ---------- what to practise: one chapter's words, or everything ----------
const FOCUS_KEY = 'hebrew-focus-v1';
let focus = null; // a topic's id, 'S' for saved words, 'all', or null: not chosen yet
const DEFAULT_FOCUS = 'apartment'; // the chapter you're on in class
function focusTopics() { return pack ? pack.units.filter((u) => u.kind === 'topic' && !u.id.startsWith('dict-') && (u.words || []).length >= 5).sort((a, b) => a.pages[0] - b.pages[0]) : []; }
function focusId() { const f = focus || DEFAULT_FOCUS; return f === 'S' ? (cards.some((c) => c.lesson === 'S') ? 'S' : 'all') : focusTopics().some((u) => u.id === f) ? f : 'all'; }
function focusCards(id) {
  id = id || focusId();
  if (id === 'S') return cards.filter((c) => c.lesson === 'S');
  const u = pack && pack.units.find((x) => x.id === id);
  if (!u) return cards;
  const off = new Set(u.words.filter((w) => w.off).map((w) => w.he));
  return cards.filter((c) => c.lesson === 'U:' + id && !off.has(c.heb));
}
const knownIn = (list) => list.filter((c) => progress[c.id] && progress[c.id].box >= 1).length;
// Missed and due words first, then new ones in the book's order, then the ones coming up soonest.
function focusOrder(list) {
  const now = Date.now(), seen = list.filter((c) => progress[c.id]);
  const due = seen.filter((c) => progress[c.id].dueAt <= now).sort((a, b) => progress[a.id].box - progress[b.id].box);
  return due.concat(list.filter((c) => !progress[c.id]), seen.filter((c) => progress[c.id].dueAt > now).sort((a, b) => progress[a.id].dueAt - progress[b.id].dueAt));
}
const shortTopic = (u) => u.en.replace(/^Looking for an apartment$/, 'Apartments');
const pagesOf = (u) => (u.pages[0] === u.pages[1] ? `p. ${u.pages[0]}` : `pages ${u.pages[0]}–${u.pages[1]}`);
function focusLine() {
  const id = focusId(), u = pack && pack.units.find((x) => x.id === id), list = focusCards();
  const name = id === 'all' ? 'All words' : id === 'S' ? 'Saved words' : shortTopic(u);
  return `<span class="fc-text"><b>${escapeHtml(name)}</b><small>${id === 'all' ? 'Everything in the app' : `${u ? pagesOf(u) + ' · ' : ''}${knownIn(list)} of ${list.length} known`}</small></span><span class="fc-change">Change</span>`;
}
function openFocus() {
  const s = el('unitSheet'), now = focusId();
  const row = (id, name, note, list) => { const k = knownIn(list); return `<button class="fc-row ${id === now ? 'on' : ''}" data-f="${id}"><span class="fc-text"><b>${escapeHtml(name)}</b><small>${note}</small></span><span class="fc-n">${id === now ? '✓ ' : ''}${k} of ${list.length}</span></button>`; };
  s.innerHTML = `<div class="sheet-inner"><div class="sheet-top"><button class="back-btn" id="fcBack">‹ Home</button></div>
    <h2 style="margin:0 0 12px">What are you practising?</h2><div class="panel" style="padding:4px 16px">
    ${focusTopics().map((u) => row(u.id, shortTopic(u), pagesOf(u), focusCards(u.id))).join('')}
    ${cards.some((c) => c.lesson === 'S') ? row('S', 'Saved words', 'Words you starred', focusCards('S')) : ''}
    ${row('all', 'All words', 'Everything in the app', cards)}</div></div>`;
  s.hidden = false; s.scrollTop = 0;
  el('fcBack').onclick = closeSheet;
  s.querySelectorAll('[data-f]').forEach((b) => b.onclick = async () => { focus = b.dataset.f; homeQ = null; homeSeen.length = 0; await saveJson(FOCUS_KEY, focus); closeSheet(); });
}
// With a topic chosen, the Practise button uses only its words: five to recall, then three of them to spell.
const _startQuickAll = startQuick;
startQuick = function (first) {
  first = first && first.heb ? first : null;
  if (focusId() === 'all') return _startQuickAll(first);
  let list = focusOrder(focusCards()).slice(0, 5);
  if (first) list = [first, ...list.filter((c) => c.id !== first.id)].slice(0, 5);
  const plain = (c) => /^[א-ת]{2,9}$/.test(c.heb);
  const spell = shuffle(list.filter(plain)).slice(0, 3);
  const title = focusId() === 'S' ? 'Saved words' : shortTopic(pack.units.find((u) => u.id === focusId()));
  runItems({ title, items: list.map((c) => ({ t: 'card', card: c, dir: 'eng2heb' })).concat(spell.map((c) => ({ t: 'type', q: c.eng, a: c.heb }))),
    onExit: closeSheet, onEnd: (r, t) => endScreen(title, r, t, () => startQuick()) });
};

// ---------- My words ----------
function wordRows() {
  const by = {};
  history.forEach((h) => { const s = by[h.id] = by[h.id] || { r: 0, w: 0, last: 0, first: h.ts }; if (h.result === 'good') s.r++; else if (h.result === 'again') s.w++; s.last = Math.max(s.last, h.ts); s.first = Math.min(s.first, h.ts); });
  return cards.map((c) => {
    const h = by[c.id] || { r: 0, w: 0, last: 0, first: 0 }, x = wordStats[normHe(c.heb)] || { r: 0, w: 0, last: 0 };
    const st = progress[c.id];
    const r = h.r + x.r, w = h.w + x.w, box = st ? st.box : 0;
    const status = st && box >= 5 ? 'mastered' : st || r + w ? 'learning' : 'new';
    return { c, r, w, box, status, last: Math.max(h.last, x.last || 0), first: h.first, due: st ? st.dueAt : 0, tricky: w >= 2 && box <= 2 };
  });
}
function wordCounts(rows) {
  const n = { mastered: 0, learning: 0, new: 0, tricky: 0, week: 0 };
  const wk = Date.now() - 7 * DAY;
  rows.forEach((x) => { n[x.status]++; if (x.tricky) n.tricky++; if (x.first > wk) n.week++; });
  return n;
}
function ago(ts) { if (!ts) return 'not practised'; const d = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / DAY); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`; }
function wordsPanelHtml(n) {
  const t = Math.max(1, n.mastered + n.learning + n.new);
  return `<div class="wp-top"><h3>My words</h3><span class="wp-open">See all ›</span></div>
    <div class="wp-bar" aria-hidden="true"><i class="m" style="width:${n.mastered / t * 100}%"></i><i class="l" style="width:${n.learning / t * 100}%"></i></div>
    <div class="wp-nums"><span><b>${n.mastered}</b> mastered</span><span><b>${n.learning}</b> learning</span><span><b>${n.tricky}</b> tricky</span><span><b>${n.week}</b> started this week</span></div>`;
}
function openWords(tab) {
  const s = el('unitSheet');
  let rows = wordRows(), n = wordCounts(rows), q = '', max = 40;
  tab = tab || (n.tricky ? 'tricky' : 'learning');
  s.innerHTML = `<div class="sheet-inner"><div class="sheet-top"><button class="back-btn" id="mwBack">‹ Back</button></div>
    <div class="unit-title-en">My words</div><div class="chips" id="mwTabs"></div>
    <input class="search-in" id="mwFind" type="search" placeholder="Find a word" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
    <div id="mwList"></div></div>`;
  s.hidden = false; s.scrollTop = 0;
  const shown = () => {
    let l = rows.filter((x) => (tab === 'tricky' ? x.tricky : x.status === tab));
    if (q) { const h = normHe(q), e = q.trim().toLowerCase(); l = rows.filter((x) => (h && normHe(x.c.heb).includes(h)) || (!h && x.c.eng.toLowerCase().includes(e))); }
    return l.sort((a, b) => (tab === 'tricky' && !q ? b.w - a.w : b.last - a.last));
  };
  const draw = () => {
    n = wordCounts(rows);
    el('mwTabs').innerHTML = [['tricky', 'Tricky'], ['learning', 'Learning'], ['mastered', 'Mastered'], ['new', 'New']].map(([k, l]) => `<button class="chip ${k === tab && !q ? 'on' : ''}" data-tab="${k}">${l} ${n[k]}</button>`).join('');
    el('mwTabs').querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { tab = b.dataset.tab; q = ''; el('mwFind').value = ''; max = 40; draw(); });
    const l = shown();
    const empty = { tricky: 'No tricky words. Words you get wrong twice or more show up here.', learning: 'Nothing here yet. Answer a few questions and the words appear.', mastered: 'Words land here once you’ve recalled them over several weeks.', new: 'You’ve started every word.' };
    el('mwList').innerHTML = (l.length ? `<button class="btn wide" id="mwGo">Practise ${Math.min(12, l.length)} of these</button>` : `<p class="muted">${q ? 'No word matches.' : empty[tab]}</p>`)
      + l.slice(0, max).map((x) => `<div class="mw-row" data-id="${escapeHtml(String(x.c.id))}"><div class="mw-main"><div class="wl-he">${escapeHtml(x.c.heb)}</div><div class="wl-en">${escapeHtml(x.c.eng)}</div>
        <div class="mw-meta"><span class="mw-dots" role="img" aria-label="Strength ${Math.min(5, x.box)} of 5">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= x.box ? 'on' : ''}"></i>`).join('')}</span>${x.r + x.w ? `${x.r} right, ${x.w} wrong · ` : ''}${ago(x.last)}</div></div>
        ${speakBtn(x.c.heb)}<button class="mw-know" data-know="${x.status === 'mastered' ? 0 : 1}">${x.status === 'mastered' ? 'Relearn' : 'I know it'}</button></div>`).join('')
      + (l.length > max ? `<button class="btn ghost wide" id="mwMore">Show more (${l.length - max} left)</button>` : '');
    if (el('mwGo')) el('mwGo').onclick = () => practiseWords(l.slice(0, 12).map((x) => x.c));
    if (el('mwMore')) el('mwMore').onclick = () => { max += 80; draw(); };
    el('mwList').querySelectorAll('.mw-know').forEach((b) => b.onclick = async () => {
      const c = cards.find((x) => String(x.id) === b.closest('.mw-row').dataset.id);
      progress[c.id] = b.dataset.know === '1' ? { box: 5, dueAt: Date.now() + INTERVALS[5] * DAY } : { box: 0, dueAt: Date.now() };
      await saveProgress(); updateStats(); rows = wordRows(); draw();
      toast(b.dataset.know === '1' ? 'Moved to Mastered' : 'Back to Learning');
    });
  };
  el('mwFind').oninput = (e) => { q = e.target.value; max = 40; draw(); };
  el('mwBack').onclick = () => { closeSheet(); if (currentView === 'stats') renderStats(); };
  draw();
}
function practiseWords(list) {
  const items = shuffle(list.slice()).map((c) => ({ t: 'card', card: c, dir: 'eng2heb' }));
  runItems({ title: 'My words', items, onExit: () => openWords(), onEnd: (r, t) => endScreen('My words', r, t, () => practiseWords(list)) });
}
const _renderStatsBeforeWords = renderStats;
renderStats = function () {
  _renderStatsBeforeWords();
  const p = document.createElement('button');
  p.className = 'panel words-panel'; p.id = 'wordsPanel';
  p.innerHTML = wordsPanelHtml(wordCounts(wordRows()));
  p.onclick = () => openWords();
  el('view-stats').prepend(p);
};
(function wireDeckMeta() {
  const m = document.querySelector('.deck-meta');
  m.setAttribute('role', 'button'); m.tabIndex = 0; m.setAttribute('aria-label', 'See all my words');
  m.insertAdjacentHTML('beforeend', '<span class="dm-go">My words ›</span>');
  m.onclick = () => openWords();
  m.onkeydown = (e) => { if (e.key === 'Enter') openWords(); };
})();

// ---------- menu, backup, start ----------
(function addKeysRow() {
  if (!TOUCH_SCREEN) return;
  const row = document.createElement('button');
  row.className = 'menu-row'; row.id = 'keysToggle';
  row.innerHTML = '<span>Hebrew keys</span><span class="mr-note" id="keysNote">In the app</span>';
  (el('voiceToggle') || el('themeToggle')).after(row);
  row.onclick = () => setKeysMode(keysMode === 'app' ? 'phone' : 'app');
})();
const _exportBeforeWords = exportExtra;
exportExtra = async function () { return { ...(await _exportBeforeWords()), wordStats }; };
const _importBeforeWords = importExtra;
importExtra = async function (x) { const ok = await _importBeforeWords(x); if (x && x.wordStats) { wordStats = x.wordStats; await saveJson(WORDSTATS_KEY, wordStats); } return ok; };
(function addDeckRow() {
  const row = document.createElement('button');
  row.className = 'menu-row'; row.id = 'deckRow';
  row.innerHTML = '<span>All flashcards</span><span class="mr-note">Browse and edit</span>';
  el('savedToggle').after(row);
  row.onclick = () => { el('menuOverlay').hidden = true; showView('cards'); openDeck(true); };
})();
(async function initInteract() {
  focus = await loadJson(FOCUS_KEY, null);
  wordStats = await loadJson(WORDSTATS_KEY, {}) || {};
  const m = await loadJson(KEYS_KEY, null);
  if (m && TOUCH_SCREEN) { keysMode = m; el('keysNote').textContent = m === 'app' ? 'In the app' : 'Phone keyboard'; }
  document.querySelectorAll(':is(input, textarea)[lang=he]').forEach(prepBox);
})();

// ---------- widget (through the free Scriptable app, for iPhones that can't run Claude widgets) ----------
let widgetCode = '';
function openWidgetSheet() {
  const s = el('unitSheet');
  s.innerHTML = `<div class="sheet-inner"><div class="sheet-top"><button class="back-btn" id="wgBack">‹ Back</button></div>
    <h2 style="margin:0 0 6px">Word widget</h2>
    <p class="muted" style="margin:0 0 14px">A new word every hour on your Home Screen or Lock Screen, in English only. Say the Hebrew yourself, then tap: it opens Quick practice in Safari, starting with that word.</p>
    <div class="panel"><ol class="wg-steps">
      <li>Install the free app <b>Scriptable</b>.<br><a href="https://apps.apple.com/app/scriptable/id1405459188" target="_blank" rel="noopener">Open in the App Store</a></li>
      <li>Copy the widget.<button class="btn wide" id="wgCopy" disabled>Loading…</button></li>
      <li>In Scriptable, tap <b>+</b>, paste, then tap <b>Done</b>. Already have an older version? Open it, select all and paste over it instead.</li>
      <li>On your Home Screen, press and hold an empty spot, tap <b>+</b> (or <b>Edit</b>, then <b>Add Widget</b>), choose <b>Scriptable</b> and add the small one.</li>
      <li>Press and hold the new widget, tap <b>Edit Widget</b>, and under <b>Script</b> choose the one you pasted.</li></ol></div>
    <p class="muted small">Lock Screen (iOS 16 or later): press and hold the Lock Screen, tap Customise, tap the area under the clock and pick Scriptable. What you do in Safari shows up in this app through Backup and sync. The copied text contains your backup code, so don’t share it.</p></div>`;
  s.hidden = false; s.scrollTop = 0;
  el('wgBack').onclick = closeSheet;
  const b = el('wgCopy');
  // Loaded before the tap: iPhones only allow copying directly inside a tap.
  fetch('widget-script.txt').then((r) => { if (!r.ok) throw 0; return r.text(); }).then(async (t) => { const k = await loadJson(STUDY_KEY_KEY, ''); widgetCode = /^[a-z0-9-]+$/.test(k || '') ? t.replace('const APP_KEY = ""', `const APP_KEY = "${k}"`) : t; b.disabled = false; b.textContent = 'Copy the widget'; }).catch(() => { b.textContent = 'No connection. Go back and try again'; });
  b.onclick = async () => { try { await navigator.clipboard.writeText(widgetCode); b.textContent = 'Copied'; toast('Copied. Now paste it in Scriptable'); } catch (e) { toast('Copying was blocked. Try again'); } };
}
(function addWidgetRow() {
  const row = document.createElement('button');
  row.className = 'menu-row'; row.id = 'widgetRow';
  row.innerHTML = '<span>Widget</span><span class="mr-note">A word every hour</span>';
  (el('keysToggle') || el('voiceToggle') || el('themeToggle')).after(row);
  row.onclick = () => { el('menuOverlay').hidden = true; openWidgetSheet(); };
})();
