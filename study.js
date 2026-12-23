// Study path through the booklet, interactive exercises, and the daily "Today" session.
// Loaded after ulpan.js and uses its globals (pack, unitVerbs, buildQuiz, normHe, speakBtn...).

const UNIT_PROGRESS_KEY = 'hebrew-unit-progress-v1';
const LAST_UNIT_KEY = 'hebrew-last-unit-v1';
let unitProgress = {}; // unit id -> { status: 'learning'|'solid', sessions: [{d, score}], next: 'YYYY-MM-DD', step }
let lastUnit = null;
const REVIEW_DAYS = [1, 3, 7, 14, 30];

function addDays(key, n) { const d = new Date(key + 'T12:00:00'); d.setDate(d.getDate() + n); return dayKey(d); }
function unitStatus(id) { return (unitProgress[id] && unitProgress[id].status) || 'new'; }
function statusMark(id) {
  const s = unitStatus(id);
  const label = s === 'solid' ? 'Solid' : s === 'learning' ? 'Learning' : 'Not started';
  return `<span class="umark ${s}" role="img" aria-label="${label}"></span>`;
}
// Records a finished practice: two good sessions on different days make a unit solid,
// and each unit comes back for review on a widening schedule.
async function recordUnitSession(id, score) {
  const p = unitProgress[id] || { status: 'learning', sessions: [] };
  const today = dayKey();
  p.sessions.push({ d: today, score });
  p.sessions = p.sessions.slice(-12);
  const goodDays = new Set(p.sessions.filter((x) => x.score >= 80).map((x) => x.d));
  p.status = goodDays.size >= 2 ? 'solid' : 'learning';
  const streak = p.sessions.slice().reverse().findIndex((x) => x.score < 80);
  const good = streak === -1 ? p.sessions.length : streak;
  p.next = addDays(today, score >= 80 ? REVIEW_DAYS[Math.min(good - 1, REVIEW_DAYS.length - 1)] : 1);
  unitProgress[id] = p;
  await saveJson(UNIT_PROGRESS_KEY, unitProgress);
}
function unitsInOrder() { return pack ? pack.units.filter((u) => u.kind === 'grammar').concat(pack.units.filter((u) => u.kind === 'topic' && !u.id.startsWith('dict-'))) : []; }
// The unit to continue with: the last one opened unless it's solid, else the first that isn't.
function currentUnit() {
  const list = unitsInOrder();
  const last = list.find((u) => u.id === lastUnit);
  if (last && unitStatus(last.id) !== 'solid') return last;
  return list.find((u) => unitStatus(u.id) !== 'solid') || list[0] || null;
}
function dueUnits() { const t = dayKey(); return unitsInOrder().filter((u) => unitProgress[u.id] && unitProgress[u.id].next && unitProgress[u.id].next <= t); }

// ---------- exercise generators ----------
const tokenize = (s) => s.split(/\s+/).filter(Boolean);
const bareTok = (t) => t.replace(/[.,!?;:"'״׳()]/g, '');
function phraseList(u) { return (u.phrases || []).map((p) => ({ he: p[0].split(' (')[0], en: p[1] })); }
function wordList(u) { return (u.words || []).map((w) => ({ he: w.he.split(' (')[0], en: w.en })).concat(phraseList(u)); }

// Gap-fill: blank one word of a real example sentence. The blank is a verb form of this unit
// (hint: its infinitive), a declined form from the unit's table, or one of the unit's words.
function gapItems(u) {
  const out = [];
  const vs = unitVerbs(u).length ? unitVerbs(u) : VERBS;
  const tableForms = u.table && !u.table.noquiz ? u.table.rows.flatMap((r) => r[1].split(' / ').map((f) => [f, r[0]])) : [];
  const words = wordList(u).filter((w) => !w.he.includes(' '));
  (u.examples || []).forEach(([he, en]) => {
    const toks = tokenize(he);
    for (let i = 0; i < toks.length; i++) {
      const t = normHe(bareTok(toks[i]));
      if (!t) continue;
      let hint = null;
      const v = vs.find((x) => [...Object.values(x.past), ...Object.values(x.present)].some((f) => normHe(f) === t));
      if (v) hint = v.inf;
      const tf = !hint && tableForms.find(([f]) => normHe(f) === t);
      if (tf) hint = `${u.he.split(' ')[0]} + ${tf[1]}`;
      const w = !hint && words.find((x) => normHe(x.he) === t);
      if (w) hint = w.en;
      if (hint) {
        const shown = toks.map((x, j) => (j === i ? '＿＿＿' + bareTok(x).replace(/[֐-׿]/g, '').trim() + x.replace(bareTok(x), '') : x)).join(' ');
        out.push({ t: 'gap', q: shown, hint, a: bareTok(toks[i]), en });
        break;
      }
    }
  });
  return out;
}
// Sentence building: put the words of an example in order, from its English meaning.
function buildItems(u) {
  return (u.examples || []).map(([he, en]) => ({ toks: tokenize(he), en, he }))
    .filter((x) => x.toks.length >= 3 && x.toks.length <= 8)
    .map((x) => ({ t: 'build', en: x.en, he: x.he, a: x.toks.map(bareTok).filter(Boolean) }));
}
// Match pairs: five Hebrew items against their meanings.
function matchItem(u) {
  let pool = wordList(u).filter((w) => w.he.length <= 22 && w.en.length <= 28);
  if (pool.length < 5) pool = unitVerbs(u).map((v) => ({ he: v.inf, en: v.eng.split(',')[0] }));
  const seen = new Set();
  pool = shuffle(pool).filter((w) => { const k = normEn(w.en); if (seen.has(k)) return false; seen.add(k); return true; });
  return pool.length >= 4 ? { t: 'match', pairs: pool.slice(0, 5).map((w) => [w.he, w.en]) } : null;
}
// A practice set for one unit: a mix of every kind of exercise, about 10 in all.
function practiceSet(u, n = 10) {
  const gaps = shuffle(gapItems(u)).slice(0, 3);
  const builds = shuffle(buildItems(u)).slice(0, 2);
  const match = matchItem(u);
  const rest = buildQuiz(u);
  const set = [...gaps, ...builds, ...(match ? [match] : [])];
  for (const q of rest) { if (set.length >= n) break; set.push(q); }
  return shuffle(set).slice(0, n);
}

// ---------- the exercise player (used by unit practice and Today) ----------
// Renders one item into `box` and calls done(ok) once the learner has answered and pressed Next.
function playItem(box, item, done) {
  playItem.current = item; // lets automated tests see the exercise on screen
  let answered = false;
  const finish = (ok, correctHtml) => {
    if (answered) return;
    answered = true;
    logActivity(item.kind || 'quiz', ok);
    if (item.verb) recordVerb(item.verb, ok);
    const fb = box.querySelector('.x-fb');
    fb.innerHTML = `<div class="feedback ${ok ? 'ok' : 'no'}"><div class="fb-title">${ok ? 'Correct' : 'Not quite'}</div>${correctHtml || ''}</div>
      <button class="btn wide x-next" style="margin-top:12px">Next</button>`;
    const nx = fb.querySelector('.x-next');
    let left = false;
    nx.onclick = () => { if (left) return; left = true; done(ok); };
    if (typeof noteItem === 'function') noteItem(item, ok);
    // Right answer: move on by itself, unless you touch the result (to listen or read).
    if (ok) {
      nx.classList.add('auto');
      const t = setTimeout(() => { if (nx.isConnected && !el('unitSheet').hidden) nx.click(); }, 2000);
      fb.addEventListener('pointerdown', () => { clearTimeout(t); nx.classList.remove('auto'); }, { once: true });
    }
    revealIntoView(fb, '.x-next');
  };
  const typed = (placeholder) => `<form class="x-form" autocomplete="off"><input class="q-input x-in" lang="he" dir="rtl" placeholder="${placeholder}" autocapitalize="off" autocorrect="off" spellcheck="false"><button class="btn wide" style="margin-top:10px">Check</button></form>`;
  const ans = (a) => `<div class="fb-ans">${escapeHtml(a)} ${hasHebrew(a) ? speakBtn(a) : ''}</div>`;

  if (item.t === 'gap') {
    box.innerHTML = `<div class="x-kind">Fill the gap</div>
      <div class="x-sentence he">${escapeHtml(item.q)}</div>
      <div class="muted x-hint">${bidi(item.hint)}</div>${typed('The missing word')}<div class="x-fb"></div>`;
    box.querySelector('.x-form').onsubmit = (e) => { e.preventDefault(); const v = box.querySelector('.x-in').value; if (!v.trim() || answered) return;
      finish(normHe(v) === normHe(item.a), ans(item.a) + `<div class="muted">${escapeHtml(item.en)}</div>`); };
    setTimeout(() => box.querySelector('.x-in') && box.querySelector('.x-in').focus(), 60);
  } else if (item.t === 'build') {
    const tiles = shuffle(item.a.map((t, i) => ({ t, i })));
    let chosen = [];
    box.innerHTML = `<div class="x-kind">Build the sentence</div>
      <div class="q-text">${bidi(item.en)}</div>
      <div class="x-line he" aria-label="Your sentence"></div>
      <div class="x-tiles he"></div>
      <div class="btn-row2"><button class="btn ghost x-undo">Undo</button><button class="btn x-check" disabled>Check</button></div><div class="x-fb"></div>`;
    const draw = () => {
      box.querySelector('.x-line').innerHTML = chosen.map((c) => `<span class="tile in">${escapeHtml(c.t)}</span>`).join('') || '<span class="muted small">Tap the words in order</span>';
      box.querySelector('.x-tiles').innerHTML = tiles.map((c, k) => `<button class="tile" data-k="${k}" ${chosen.includes(c) ? 'disabled' : ''}>${escapeHtml(c.t)}</button>`).join('');
      box.querySelector('.x-check').disabled = chosen.length !== tiles.length || answered;
      if (chosen.length === tiles.length && !answered) revealIntoView(box.querySelector('.btn-row2'));
      box.querySelectorAll('.x-tiles .tile').forEach((b) => b.onclick = () => { if (answered) return; chosen.push(tiles[+b.dataset.k]); draw(); });
    };
    draw();
    box.querySelector('.x-undo').onclick = () => { if (!answered) { chosen.pop(); draw(); } };
    box.querySelector('.x-check').onclick = () => {
      const ok = normHe(chosen.map((c) => c.t).join(' ')) === normHe(item.a.join(' '));
      finish(ok, ans(item.he));
    };
  } else if (item.t === 'match') {
    const left = shuffle(item.pairs.map((p, i) => ({ s: p[0], i }))), right = shuffle(item.pairs.map((p, i) => ({ s: p[1], i })));
    let pickL = null, done2 = 0, mistakes = 0;
    box.innerHTML = `<div class="x-kind">Match the pairs</div>
      <div class="x-match"><div class="x-col he">${left.map((x) => `<button class="tile big" data-side="L" data-i="${x.i}">${escapeHtml(x.s)}</button>`).join('')}</div>
      <div class="x-col">${right.map((x) => `<button class="tile big en" data-side="R" data-i="${x.i}">${escapeHtml(x.s)}</button>`).join('')}</div></div><div class="x-fb"></div>`;
    box.querySelectorAll('.x-match .tile').forEach((b) => b.onclick = () => {
      if (answered || b.classList.contains('done')) return;
      if (b.dataset.side === 'L') { box.querySelectorAll('[data-side=L]').forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); pickL = b; speak(b.textContent); return; }
      if (!pickL) return;
      if (pickL.dataset.i === b.dataset.i) {
        pickL.classList.add('done'); b.classList.add('done'); pickL.classList.remove('sel'); pickL = null; done2++;
        if (done2 === item.pairs.length) finish(mistakes <= 1, mistakes ? `<div class="muted">${mistakes} wrong ${mistakes === 1 ? 'try' : 'tries'}</div>` : '');
      } else { mistakes++; b.classList.add('shake'); setTimeout(() => b.classList.remove('shake'), 400); }
    });
  } else if (item.t === 'card') {
    const c = item.card;
    const heb2eng = item.dir === 'heb2eng';
    box.innerHTML = `<div class="x-kind">Flashcard · ${escapeHtml(lessonLabel(c.lesson))}</div>
      <div class="x-card"><div class="${heb2eng ? 'heb' : 'eng'}">${escapeHtml(heb2eng ? c.heb : c.eng)}</div><div class="x-back"></div></div>
      <div class="x-cardbtns"><button class="btn wide x-reveal">Show answer</button></div><div class="x-fb"></div>`;
    box.querySelector('.x-reveal').onclick = () => {
      box.querySelector('.x-back').innerHTML = `<div class="${heb2eng ? 'eng' : 'heb'}" style="margin-top:14px">${escapeHtml(heb2eng ? c.eng : c.heb)}</div>${speakBtn(c.heb)}`;
      box.querySelector('.x-cardbtns').innerHTML = `<div class="btn-row"><button class="btn-again" data-g="again">Again</button><button class="btn-hard" data-g="hard">Hard</button><button class="btn-good" data-g="good">Good</button></div>`;
      revealIntoView(box.querySelector('.x-cardbtns'));
      box.querySelectorAll('[data-g]').forEach((b) => b.onclick = () => {
        const g = b.dataset.g;
        const st = getCardState(c.id); let bx = st.box;
        if (g === 'again') bx = 0; else if (g === 'hard') bx = Math.max(0, bx - 1); else bx = Math.min(INTERVALS.length - 1, bx + 1);
        progress[c.id] = { box: bx, dueAt: Date.now() + INTERVALS[bx] * DAY };
        logHistoryEntry(c, g); saveProgress(); saveHistory(); updateStats();
        logActivity('cards', g === 'good');
        done(g === 'good');
      });
    };
  } else if (item.t === 'mc') {
    box.innerHTML = `<div class="x-kind">Choose</div><div class="q-text">${bidi(item.q)}</div>
      <div class="q-opts">${item.o.map((o) => `<button class="q-opt" data-o="${escapeHtml(o)}">${escapeHtml(o)}</button>`).join('')}</div><div class="x-fb"></div>`;
    box.querySelectorAll('.q-opt').forEach((b) => b.onclick = () => {
      if (answered) return;
      box.querySelectorAll('.q-opt').forEach((x) => { if (x.dataset.o === item.a) x.classList.add('right'); else if (x === b) x.classList.add('wrong'); x.disabled = true; });
      finish(b.dataset.o === item.a, b.dataset.o === item.a ? '' : ans(item.a));
    });
  } else { // 'type' (quiz) and verb forms
    box.innerHTML = `<div class="x-kind">${item.verb ? 'Verb form' : 'Write it'}</div><div class="q-text">${bidi(item.q)}</div>${typed('Type in Hebrew')}<div class="x-fb"></div>`;
    box.querySelector('.x-form').onsubmit = (e) => { e.preventDefault(); const v = box.querySelector('.x-in').value; if (!v.trim() || answered) return;
      finish(checkTyped(v, item), ans(item.a)); };
    setTimeout(() => box.querySelector('.x-in') && box.querySelector('.x-in').focus(), 60);
  }
}

// A run of items in the full-screen sheet with a progress bar; onEnd(right, total).
function runItems({ title, items, onEnd, onExit }) {
  const s = el('unitSheet');
  let i = 0, right = 0;
  const step = () => {
    if (i >= items.length) return onEnd(right, items.length);
    s.innerHTML = `<div class="sheet-inner">
      <div class="sheet-top"><button class="back-btn" id="runExit">‹ ${escapeHtml(title)}</button><span class="muted small" style="margin-left:auto">${i + 1} of ${items.length}</span></div>
      <div class="q-progress"><div style="width:${Math.round(i / items.length * 100)}%"></div></div>
      <div class="panel x-box"></div></div>`;
    s.hidden = false; s.scrollTop = 0;
    el('runExit').onclick = onExit;
    playItem(s.querySelector('.x-box'), items[i], (ok) => { if (ok) right++; i++; step(); });
  };
  step();
}

// ---------- unit lesson: Learn steps, then Practise ----------
function learnSteps(u) {
  const steps = [];
  (u.explain || []).forEach((p) => steps.push(`<p class="learn-p">${bidi(p)}</p>`));
  if (u.table) steps.push(`<div class="label">${escapeHtml(u.table.title)}</div><table class="ftable">${u.table.rows.map((r) => `<tr><td class="k">${escapeHtml(r[0])}</td><td class="v">${escapeHtml(r[1])}</td></tr>`).join('')}</table>`);
  if ((u.phrases || []).length) steps.push(`<div class="label">Expressions</div>${u.phrases.map((p) => `<div class="word-li"><div class="wl-text"><div class="wl-he">${escapeHtml(p[0])}</div><div class="wl-en">${escapeHtml(p[1])}</div></div>${speakBtn(p[0])}</div>`).join('')}`);
  if ((u.examples || []).length) steps.push(`<div class="label">Examples: tap to hear</div>${u.examples.map((x) => `<div class="ex"><div class="ex-text"><div class="ex-he">${escapeHtml(x[0])}</div><div class="ex-en">${escapeHtml(x[1])}</div></div>${speakBtn(x[0])}</div>`).join('')}`);
  if ((u.words || []).length && u.kind === 'topic') {
    for (let i = 0; i < Math.min(u.words.length, 36); i += 12) steps.push(`<div class="label">Words ${i + 1}–${Math.min(i + 12, u.words.length)}</div>${u.words.slice(i, i + 12).map((w) => `<div class="word-li"><div class="wl-text"><div class="wl-he">${escapeHtml(w.he)}</div><div class="wl-en">${escapeHtml(w.en)}</div></div>${speakBtn(w.he.split(' (')[0])}</div>`).join('')}`);
  }
  return steps;
}
async function startLesson(u, from) {
  lastUnit = u.id; await saveJson(LAST_UNIT_KEY, lastUnit);
  const steps = learnSteps(u);
  let k = Math.min(from || 0, Math.max(steps.length - 1, 0));
  const s = el('unitSheet');
  const draw = () => {
    s.innerHTML = `<div class="sheet-inner">
      <div class="sheet-top"><button class="back-btn" id="lsBack">‹ ${escapeHtml(u.en)}</button><span class="muted small" style="margin-left:auto">Learn · ${k + 1} of ${steps.length}</span></div>
      <div class="dots">${steps.map((_, j) => `<span class="${j <= k ? 'on' : ''}"></span>`).join('')}</div>
      <div class="panel learn-card">${steps[k] || '<p class="muted">Nothing to read for this unit. Go straight to practice.</p>'}</div>
      <div class="btn-row2 sticky-bar"><button class="btn ghost" id="lPrev" ${k === 0 ? 'disabled' : ''}>Back</button>
      <button class="btn" id="lNext">${k + 1 < steps.length ? 'Next' : 'Practise'}</button></div></div>`;
    s.hidden = false; s.scrollTop = 0;
    el('lsBack').onclick = () => openUnit(u.id);
    el('lPrev').onclick = () => { k--; draw(); };
    el('lNext').onclick = () => { if (k + 1 < steps.length) { k++; draw(); } else startPractice(u); };
  };
  draw();
}
function startPractice(u) {
  lastUnit = u.id; saveJson(LAST_UNIT_KEY, lastUnit);
  const items = practiceSet(u);
  runItems({ title: u.en, items, onExit: () => openUnit(u.id), onEnd: async (right, total) => {
    const pct = Math.round(right / total * 100);
    const prev = quizScores[u.id];
    quizScores[u.id] = { best: Math.max(pct, prev ? prev.best : 0), last: pct, ts: Date.now() };
    await saveJson(QUIZ_KEY, quizScores);
    await recordUnitSession(u.id, pct);
    const p = unitProgress[u.id];
    const nextU = unitsInOrder()[unitsInOrder().findIndex((x) => x.id === u.id) + 1];
    el('unitSheet').innerHTML = `<div class="sheet-inner"><div class="panel" style="text-align:center">
      <div class="score-big">${pct}%</div><p class="muted">${right} of ${total} right</p>
      <p>${p.status === 'solid' ? 'This unit is solid. It will come back now and then so it stays that way.' : pct >= 80 ? 'Good. Do it once more on another day and it counts as solid.' : 'Worth another go. It will come back tomorrow.'}</p>
      <div class="btn-row2"><button class="btn ghost" id="pAgain">Practise again</button>${nextU ? `<button class="btn" id="pNext">Next unit</button>` : ''}</div>
      <button class="btn ghost wide" id="pDone" style="margin-top:8px;background:none">Back to the unit</button></div></div>`;
    el('pAgain').onclick = () => startPractice(u);
    if (el('pNext')) el('pNext').onclick = () => openUnit(nextU.id);
    el('pDone').onclick = () => openUnit(u.id);
    syncPushStatus();
  } });
}

// Unit page: replaces the earlier one, with Learn / Practise up top and status.
const _openUnitOld = openUnit;
openUnit = function (id) {
  _openUnitOld(id);
  const u = pack.units.find((x) => x.id === id);
  if (!u) return;
  lastUnit = id; saveJson(LAST_UNIT_KEY, lastUnit);
  const q = el('startQuiz');
  const p = unitProgress[id];
  const bar = document.createElement('div');
  bar.className = 'unit-actions';
  bar.innerHTML = `<div class="unit-status">${statusMark(id)} <span>${unitStatus(id) === 'solid' ? 'Solid' : unitStatus(id) === 'learning' ? 'Learning' : 'Not started'}${p && p.next ? ` · review ${p.next <= dayKey() ? 'due today' : 'on ' + new Date(p.next + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : ''}</span></div>
    <div class="btn-row2" style="margin-top:8px"><button class="btn" id="uLearn">Start lesson</button><button class="btn ghost" id="uPractise">Practise only</button></div>`;
  if (q) q.replaceWith(bar); else el('unitSheet').querySelector('.unit-title-en').after(bar);
  el('uLearn').onclick = () => startLesson(u);
  el('uPractise').onclick = () => startPractice(u);
};

// Ulpan home: Continue card, page jump, units with status marks.
const _renderUlpanOld = renderUlpan;
renderUlpan = function () {
  _renderUlpanOld();
  if (!pack) return;
  const v = el('view-ulpan');
  v.querySelectorAll('.unit-row').forEach((r) => {
    const badge = r.querySelector('.badge'); if (badge) badge.remove();
    r.insertAdjacentHTML('afterbegin', statusMark(r.dataset.unit));
  });
  const cu = currentUnit();
  const due = dueUnits().filter((u) => !cu || u.id !== cu.id);
  const solid = unitsInOrder().filter((u) => unitStatus(u.id) === 'solid').length;
  const top = document.createElement('div');
  top.innerHTML = `${cu ? `<div class="panel continue-card">
      <div class="muted small">Continue</div>
      <div class="cc-title">${bidi(cu.en)}</div>
      <div class="cc-he he">${escapeHtml(cu.he)} <span class="muted small">p. ${cu.pages[0]}</span></div>
      <div class="btn-row2"><button class="btn" id="ccGo">${unitStatus(cu.id) === 'new' ? 'Start lesson' : 'Practise'}</button><button class="btn ghost" id="ccOpen">Open unit</button></div>
    </div>` : ''}
    ${due.length ? `<div class="panel" style="padding:12px 16px"><div class="muted small">Due for review</div>${due.slice(0, 3).map((u) => `<div class="unit-row" data-unit="${escapeHtml(u.id)}">${statusMark(u.id)}<div class="u-text"><div class="u-en">${bidi(u.en)}</div></div><span class="caret">›</span></div>`).join('')}</div>` : ''}
    <form class="page-jump" id="pageJump"><span class="muted">${solid} of ${unitsInOrder().length} units solid</span><input id="pageNum" type="number" inputmode="numeric" placeholder="Go to page" min="1" max="200"><button class="btn ghost" aria-label="Go">Go</button></form>`;
  const head = v.querySelector('.panel');
  head.after(top);
  if (cu) {
    el('ccGo').onclick = () => (unitStatus(cu.id) === 'new' ? startLesson(cu) : startPractice(cu));
    el('ccOpen').onclick = () => openUnit(cu.id);
  }
  top.querySelectorAll('.unit-row').forEach((r) => r.onclick = () => openUnit(r.dataset.unit));
  el('pageJump').onsubmit = (e) => {
    e.preventDefault();
    const n = parseInt(el('pageNum').value, 10);
    const u = pack.units.find((x) => n >= x.pages[0] && n <= x.pages[1] && !x.id.startsWith('dict-')) || pack.units.find((x) => n >= x.pages[0] && n <= x.pages[1]);
    if (u) openUnit(u.id); else toast(`No unit covers page ${n || '?'}`);
  };
};

// ---------- Today: one calm ~10 minute session ----------
function todayItems() {
  const now = Date.now();
  const items = [];
  // Up to 8 flashcards that are due, least-known first; if none are due, new words from the current unit.
  let due = cards.filter((c) => getCardState(c.id).dueAt <= now && progress[c.id]);
  // Saved words you haven't practised yet come first, so starring a word means it gets learned.
  const savedSet = new Set((savedWords || []).map((w) => stripNiqqud(w.heb)));
  const savedNew = shuffle(cards.filter((c) => !progress[c.id] && savedSet.has(stripNiqqud(c.heb)))).slice(0, 4);
  due = savedNew.concat(due.filter((c) => !savedNew.includes(c)));
  if (due.length < 8) {
    const cu = currentUnit();
    const fresh = cards.filter((c) => !progress[c.id] && (!cu || c.lesson === 'U:' + cu.id));
    due = due.concat(shuffle(fresh.length ? fresh : cards.filter((c) => !progress[c.id])).slice(0, 8 - due.length));
  }
  savedNew.concat(due.filter((c) => !savedNew.includes(c)).sort((a, b) => getCardState(a.id).box - getCardState(b.id).box)).slice(0, 8)
    .forEach((c) => items.push({ t: 'card', card: c, dir: 'eng2heb' })); // English on the front: recall the Hebrew
  // 5 booklet exercises: a unit due for review, else the current unit.
  const u = dueUnits()[0] || currentUnit();
  if (u) practiceSet(u, 5).forEach((q) => items.push({ ...q, unit: u.id }));
  // 3 verb forms, from the verbs you get wrong most (or the current unit's verbs).
  const weak = Object.entries(verbStats.verb).filter(([, s]) => s.w > 0).sort((a, b) => b[1].w / (b[1].r + b[1].w) - a[1].w / (a[1].r + a[1].w)).map(([inf]) => VERBS.find((v) => v.inf === inf)).filter(Boolean);
  const vpool = weak.length ? weak : (u && unitVerbs(u).length ? unitVerbs(u) : VERBS);
  for (let i = 0; i < 3; i++) items.push({ ...verbQuestion(pick(vpool), Math.random() < 0.5 ? 'past' : 'present'), kind: 'verbs' });
  return { items, unit: u };
}
function todayDone() { const a = activity[dayKey()]; return a && a.today; }
function renderTodayCard() {
  let box = el('todayCard');
  if (!box) {
    box = document.createElement('div');
    box.id = 'todayCard'; box.className = 'panel today-card';
    el('view-cards').prepend(box);
  }
  const a = activity[dayKey()] || { n: 0 };
  const pct = Math.min(100, Math.round(a.n / dailyGoal * 100));
  const dueCount = cards.filter((c) => progress[c.id] && getCardState(c.id).dueAt <= Date.now()).length; // reviews of words you've seen
  const cu = currentUnit();
  const R = 26, C = 2 * Math.PI * R;
  box.innerHTML = `<div class="tc-row">
      <svg class="ring" viewBox="0 0 64 64" role="img" aria-label="${a.n} of ${dailyGoal} answers today"><circle cx="32" cy="32" r="${R}" class="ring-bg"/><circle cx="32" cy="32" r="${R}" class="ring-fg" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct / 100)}"/></svg>
      <div class="tc-text"><div class="tc-title">${todayDone() ? 'Today’s session done' : 'Today'}</div>
      <div class="muted small">${dueCount ? `${dueCount} review${dueCount === 1 ? '' : 's'} due` : 'New words waiting'}${cu ? `, then ${bidi(cu.en)}` : ''}</div></div></div>
    <button class="btn wide" id="todayGo">${todayDone() ? 'Do another round' : 'Start today’s session · about 10 min'}</button>`;
  el('todayGo').onclick = startToday;
}
function startToday() {
  const { items } = todayItems();
  runItems({ title: 'Today', items, onExit: () => { el('unitSheet').hidden = true; renderTodayCard(); }, onEnd: async (right, total) => {
    const k = dayKey(); activity[k] = activity[k] || { n: 0, ok: 0 }; activity[k].today = (activity[k].today || 0) + 1; await saveJson(ACT_KEY, activity);
    el('unitSheet').innerHTML = `<div class="sheet-inner"><div class="panel" style="text-align:center">
      <div class="score-big">${right}/${total}</div><p>That’s today done. ${streakDays() > 1 ? `${streakDays()} days in a row.` : ''}</p>
      <button class="btn wide" id="tdDone">Close</button></div></div>`;
    el('tdDone').onclick = () => { el('unitSheet').hidden = true; renderTodayCard(); };
    syncPushStatus();
  } });
}

// Notification status: defined in push.js; a no-op until that loads.
function syncPushStatus() { if (typeof pushSync === 'function') pushSync(); }

// ---------- start ----------
(async function initStudy() {
  if (!Storage.mode) await Storage.detect();
  unitProgress = await loadJson(UNIT_PROGRESS_KEY, {});
  lastUnit = await loadJson(LAST_UNIT_KEY, null);
  renderTodayCard();
  // Keep the Today card fresh when coming back to the Cards tab.
  el('tabbar').addEventListener('click', (e) => { const b = e.target.closest('button[data-view]'); if (b && b.dataset.view === 'cards') renderTodayCard(); });
  setTimeout(() => renderTodayCard(), 1500); // after the booklet unlocks (looked up at call time, so later add-ons apply)
})();
