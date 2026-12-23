// Motivation layer: points, combos, sounds, streak freezes, celebrations, quick sessions.
// Built on what the research says keeps people practising: a daily habit with some slack (freezes),
// small sessions over binges, immediate feedback, visible progress, and praise rather than prizes.
// Also: fixes for the search bar, look-ups from panels, and saved words.
const FREEZE_KEY = 'hebrew-streak-freeze-v1';
const SOUND_KEY = 'hebrew-sound-v1';
const MILESTONES = [3, 7, 14, 21, 30, 50, 75, 100, 150, 200, 365];
const PRAISE = ['כל הכבוד!', 'יופי!', 'מצוין!', 'אלוף!', 'נהדר!', 'יפה מאוד!'];
let freeze = { have: 1, used: [], earned: [] };
let soundOn = true;
let combo = 0, lastAnswerAt = 0, sessionXp = 0;

// ---------- fixes ----------
// iPhone keyboard: Safari only opens the keyboard when a box is focused during a tap. The app used to
// focus the next answer box by itself after a short delay; Safari then marks the box focused with no
// keyboard, and a later tap on an already-focused box does nothing. On touch screens, focus now only
// moves inside a tap or key press, and a tap on a box that is already focused re-focuses it.
const TOUCH_SCREEN = window.matchMedia('(pointer: coarse)').matches;
if (TOUCH_SCREEN) {
  let inGesture = false;
  ['touchend', 'click', 'keydown'].forEach((t) => document.addEventListener(t, () => {
    inGesture = true; setTimeout(() => { inGesture = false; }, 0);
  }, true));
  const nativeFocus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (opts) {
    if (!inGesture && this.matches('input, textarea')) return;
    return nativeFocus.call(this, opts);
  };
  document.addEventListener('touchend', (e) => {
    const box = e.target.closest && e.target.closest('input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]), textarea');
    if (box && document.activeElement === box) { box.blur(); nativeFocus.call(box); }
  }, true);
}
// A look-up from inside a panel (Saved words, History) used to open behind the panel.
const _openLookupBase = openLookup;
openLookup = function (term, exact) {
  document.querySelectorAll('.history-overlay').forEach((o) => { o.hidden = true; });
  return _openLookupBase(term, exact);
};
// Tapping anywhere on the search bar puts the cursor in it (the input is smaller than the bar).
el('pealimForm').addEventListener('click', (e) => {
  if (e.target.closest('button') || e.target === el('pealimInput')) return;
  el('pealimInput').focus();
});
// Saved words with no English: fetch the meaning from Pealim, so they can become cards.
async function fillSavedMeanings() {
  const todo = (savedWords || []).filter((w) => !w.eng).slice(0, 8);
  if (!todo.length) return;
  let changed = false;
  for (const w of todo) {
    try {
      const d = await fetchRelay(w.heb);
      const rs = (d && d.results) || [];
      const r = rs.find((x) => normHe(x.title || '') === normHe(w.heb)) || rs[0];
      const m = r && String(r.meaning || '').replace(/\s+/g, ' ').trim();
      if (m) { w.eng = m.slice(0, 80); changed = true; }
    } catch (e) {}
  }
  if (changed) { await saveSaved(); rebuildCardPool(); if (!el('savedOverlay').hidden) renderSaved(); }
}
function savedPracticeCards() {
  const set = new Set((savedWords || []).map((w) => stripNiqqud(w.heb)));
  return cards.filter((c) => set.has(stripNiqqud(c.heb)));
}
const _renderSavedBase = renderSaved;
renderSaved = function () {
  _renderSavedBase();
  const n = savedPracticeCards().length;
  if (!n) return;
  const bar = document.createElement('div');
  bar.className = 'saved-practise';
  bar.innerHTML = `<button class="btn wide" id="savedPractise">Practise saved words (${n})</button>`;
  el('savedList').prepend(bar);
  el('savedPractise').onclick = () => { el('savedOverlay').hidden = true; startSavedPractice(); };
};
function startSavedPractice() {
  const list = shuffle(savedPracticeCards()).sort((a, b) => getCardState(a.id).box - getCardState(b.id).box).slice(0, 12);
  const items = list.map((c) => ({ t: 'card', card: c, dir: 'eng2heb' }));
  runItems({ title: 'Saved words', items, onExit: closeSheet, onEnd: (r, t) => endScreen('Saved words', r, t, startSavedPractice) });
}
function closeSheet() { el('unitSheet').hidden = true; if (typeof renderTodayCard === 'function') renderTodayCard(); }
function endScreen(title, right, total, again) {
  el('unitSheet').innerHTML = `<div class="sheet-inner"><div class="panel end-panel">
    <div class="btn-row2"><button class="btn ghost" id="endAgain">Another round</button><button class="btn" id="endClose">Done</button></div></div></div>`;
  el('endAgain').onclick = again;
  el('endClose').onclick = closeSheet;
}

// ---------- sound ----------
let actx = null;
function playSound(kind) {
  if (!soundOn) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
    const tunes = {
      ok: [[880, 0], [1318.5, 0.07]],
      combo: [[880, 0], [1108.7, 0.06], [1318.5, 0.12]],
      no: [[233, 0], [196, 0.09]],
      goal: [[659.3, 0], [880, 0.09], [1108.7, 0.18], [1318.5, 0.27]],
    }[kind] || [];
    tunes.forEach(([f, t]) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = kind === 'no' ? 'sine' : 'triangle';
      o.frequency.value = f;
      const st = actx.currentTime + t, len = kind === 'no' ? 0.16 : 0.22;
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(kind === 'no' ? 0.07 : 0.11, st + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, st + len);
      o.connect(g); g.connect(actx.destination);
      o.start(st); o.stop(st + len + 0.02);
    });
  } catch (e) {}
}

// ---------- pop-up feedback ----------
function pop(text, kind) {
  document.querySelectorAll('.fx-pop').forEach((p) => p.remove());
  const p = document.createElement('div');
  p.className = 'fx-pop' + (kind ? ' ' + kind : '');
  p.setAttribute('role', 'status');
  p.innerHTML = text;
  document.body.appendChild(p);
  setTimeout(() => p.remove(), kind === 'big' || kind === 'goal' ? 2600 : 1300);
}

// ---------- points and combos on every answer ----------
const _logActivityBase = logActivity;
logActivity = async function (kind, correct) {
  const now = Date.now();
  if (now - lastAnswerAt > 3 * 60 * 1000) combo = 0;
  lastAnswerAt = now;
  combo = correct ? combo + 1 : 0;
  const k = dayKey();
  const before = (activity[k] || {}).n || 0;
  const gain = correct ? 10 + (combo >= 5 ? 5 : 0) : 0;
  // Count the points straight away: a session can end before the save below finishes.
  sessionXp += gain;
  const saving = _logActivityBase(kind, correct); // updates activity[k] synchronously, then saves
  activity[k] = activity[k] || { n: 0, ok: 0 };
  activity[k].xp = (activity[k].xp || 0) + gain;
  await saving;
  await saveJson(ACT_KEY, activity);
  if (correct) {
    playSound(combo >= 5 ? 'combo' : 'ok');
    if (combo >= 3 && (combo === 3 || combo % 5 === 0)) pop(`<b>${combo} in a row</b> · +${gain}`, 'combo');
    else pop(`+${gain}`);
  } else {
    playSound('no');
  }
  if (before === 0) onFirstAnswerToday();
  if (before < dailyGoal && activity[k].n >= dailyGoal) setTimeout(() => { pop(`<b>Daily goal reached</b> · ${dailyGoal} answers`, 'goal'); playSound('goal'); }, 700);
};

// ---------- streak with freezes ----------
function dayKeyBack(n) { const d = new Date(); d.setDate(d.getDate() - n); return dayKey(d); }
function practisedOn(k) { return !!(activity[k] && activity[k].n > 0); }
function keptOn(k) { return practisedOn(k) || freeze.used.includes(k); }
streakDays = function () {
  let n = 0;
  const d = new Date();
  if (!keptOn(dayKey(d))) d.setDate(d.getDate() - 1); // today not started yet
  while (keptOn(dayKey(d))) { if (practisedOn(dayKey(d))) n++; d.setDate(d.getDate() - 1); }
  return n;
};
// Use a freeze for each missed day (up to two) straight after a streak.
async function applyFreezes() {
  const used = [];
  for (let back = 2; back >= 1; back--) {
    const k = dayKeyBack(back);
    if (keptOn(k) || !keptOn(dayKeyBack(back + 1)) || freeze.have < 1) continue;
    freeze.have--; freeze.used.push(k); used.push(k);
  }
  if (used.length) {
    freeze.used = freeze.used.slice(-30);
    await saveJson(FREEZE_KEY, freeze);
    setTimeout(() => pop(`<b>Streak saved</b> · a freeze covered ${used.length === 1 ? 'yesterday' : 'the last 2 days'}`, 'big'), 900);
  } else if (!keptOn(dayKeyBack(1)) && !practisedOn(dayKey())) {
    // The streak has lapsed: no guilt, just an easy way back in.
    let prev = 0; const d = new Date(); d.setDate(d.getDate() - 2);
    while (keptOn(dayKey(d))) { prev++; d.setDate(d.getDate() - 1); }
    if (prev >= 2) setTimeout(() => pop('<b>Welcome back</b> · a 2-minute session starts a new streak', 'big'), 900);
  }
}
function onFirstAnswerToday() {
  const s = streakDays();
  updateStreakChip();
  if (s >= 7 && s % 7 === 0 && !freeze.earned.includes(s) && freeze.have < 2) {
    freeze.have++; freeze.earned.push(s); saveJson(FREEZE_KEY, freeze);
    setTimeout(() => pop(`<b>${s}-day streak</b> · you earned a streak freeze`, 'big'), 900);
  } else if (MILESTONES.includes(s)) {
    setTimeout(() => { pop(`<b>${s}-day streak</b> · ${pick(PRAISE)}`, 'big'); playSound('goal'); }, 900);
  } else if (s > 1) {
    setTimeout(() => pop(`<b>${s} days in a row</b>`, 'combo'), 900);
  }
}
updateStreakChip = function () {
  const n = streakDays();
  const chip = el('streakChip');
  chip.hidden = n < 1;
  const today = practisedOn(dayKey());
  chip.classList.toggle('pending', !today);
  chip.innerHTML = `<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-6 1-9.5z" fill="currentColor"/></svg>${n}${freeze.have ? `<span class="chip-freeze" title="Streak freezes">❄${freeze.have > 1 ? freeze.have : ''}</span>` : ''}`;
  chip.setAttribute('aria-label', `${n}-day streak${today ? '' : ', practise today to keep it'}. ${freeze.have} streak freeze${freeze.have === 1 ? '' : 's'}. Open progress`);
};

// ---------- end-of-session celebration ----------
function confettiHtml() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return '';
  const cols = ['var(--accent)', 'var(--good)', '#E8B630', '#E0607E', '#5BB4E5'];
  let s = '';
  for (let i = 0; i < 28; i++) s += `<i style="left:${Math.round(Math.random() * 100)}%;background:${cols[i % cols.length]};animation-delay:${(Math.random() * 0.5).toFixed(2)}s;transform:rotate(${Math.round(Math.random() * 360)}deg)"></i>`;
  return `<div class="confetti" aria-hidden="true">${s}</div>`;
}
function celebrate(container, { right, total, xp, firstToday }) {
  if (!container || !total) return;
  const pct = right / total;
  const s = streakDays();
  const a = activity[dayKey()] || { n: 0 };
  const box = document.createElement('div');
  box.className = 'panel celebrate';
  box.innerHTML = `${pct >= 0.7 ? confettiHtml() : ''}
    <div class="cel-praise he">${pct >= 0.9 ? pick(PRAISE) : pct >= 0.6 ? 'יפה!' : 'ממשיכים!'}</div>
    <div class="cel-xp">+${xp}<span> points</span></div>
    <div class="cel-stats">
      <div><b>${right}/${total}</b><span>right</span></div>
      <div><b>${s}</b><span>${firstToday ? 'day streak, kept' : 'day streak'}</span></div>
      <div><b>${Math.min(a.n, dailyGoal)}/${dailyGoal}</b><span>today’s goal</span></div>
    </div>`;
  container.prepend(box);
  // The original summary below repeats the score; the celebration replaces it.
  const old = container.querySelector('.score-big');
  if (old) { old.remove(); const p = container.querySelector('.panel:not(.celebrate) > p.muted, .panel:not(.celebrate) > p'); if (p && /right|first time|done/i.test(p.textContent)) p.remove(); }
  if (pct >= 0.8) playSound('goal');
  container.scrollTop = 0;
}
const _runItemsBase = runItems;
runItems = function (opts) {
  const xp0 = sessionXp;
  const firstToday = !practisedOn(dayKey());
  return _runItemsBase({ ...opts, onEnd: async (right, total) => {
    await opts.onEnd(right, total);
    celebrate(el('unitSheet').querySelector('.sheet-inner'), { right, total, xp: sessionXp - xp0, firstToday });
  } });
};
if (typeof hwSectionDone === 'function') {
  const _hwDoneBase = hwSectionDone;
  let hwXp0 = 0;
  const _openHwSectionBase = openHwSection;
  openHwSection = function (set, sec, at) { hwXp0 = sessionXp; return _openHwSectionBase(set, sec, at); };
  hwSectionDone = function (set, sec, nextSec) {
    _hwDoneBase(set, sec, nextSec);
    const r = hwRec(set, sec); const items = hwItems(sec);
    const right = items.filter((_, i) => r[i] && r[i].first).length;
    celebrate(el('unitSheet').querySelector('.sheet-inner'), { right, total: items.length, xp: sessionXp - hwXp0, firstToday: false });
  };
}

// ---------- quick 2-minute session on the Today card ----------
function startQuick(first) {
  first = first && first.heb ? first : null; // a card from the widget (or a click event: ignored)
  const { items } = todayItems();
  let cardsPart = items.filter((x) => x.t === 'card');
  if (first) cardsPart = [{ t: 'card', card: first, dir: 'eng2heb' }, ...cardsPart.filter((x) => x.card.id !== first.id)];
  cardsPart = cardsPart.slice(0, 3);
  const unitPart = items.filter((x) => x.t !== 'card' && x.kind !== 'verbs').slice(0, 2);
  const verbPart = items.filter((x) => x.kind === 'verbs').slice(0, 1);
  const quick = cardsPart.concat(unitPart, verbPart);
  runItems({ title: 'Quick practice', items: quick, onExit: closeSheet, onEnd: (r, t) => endScreen('Quick practice', r, t, () => startQuick()) });
}
const _renderTodayCardBase = renderTodayCard;
renderTodayCard = function () {
  _renderTodayCardBase();
  const box = el('todayCard');
  if (!box || el('quickGo')) return;
  const xp = (activity[dayKey()] || {}).xp || 0;
  const t = box.querySelector('.tc-text');
  if (t && xp) t.insertAdjacentHTML('beforeend', `<div class="tc-xp">${xp} points today</div>`);
  const go = el('todayGo');
  go.textContent = todayDone() ? 'Another round' : 'Full · 10 min';
  const row = document.createElement('div');
  row.className = 'btn-row2 today-btns';
  go.replaceWith(row);
  row.innerHTML = `<button class="btn" id="quickGo">Quick · 2 min</button>`;
  go.classList.add('ghost');
  row.prepend(go);
  el('quickGo').onclick = startQuick;
};

// ---------- this week's points on the Progress tab ----------
if (typeof renderStats === 'function') {
  const _renderStatsBase = renderStats;
  renderStats = function () {
    _renderStatsBase();
    const v = el('view-stats');
    if (!v) return;
    const days = []; for (let i = 6; i >= 0; i--) days.push(dayKeyBack(i));
    const week = days.reduce((s, k) => s + ((activity[k] || {}).xp || 0), 0);
    const best = Math.max(0, ...Object.values(activity).map((d) => d.xp || 0));
    const p = document.createElement('div');
    p.className = 'panel week-xp';
    p.innerHTML = `<div class="wx"><b>${week}</b><span>points this week</span></div>
      <div class="wx"><b>${freeze.have}</b><span>streak freeze${freeze.have === 1 ? '' : 's'}</span></div>
      <div class="wx"><b>${best}</b><span>best day</span></div>`;
    v.prepend(p);
  };
}

// ---------- sound on/off in the menu ----------
(function addSoundRow() {
  const theme = el('themeToggle');
  if (!theme) return;
  const row = document.createElement('button');
  row.className = 'menu-row'; row.id = 'soundToggle';
  row.innerHTML = '<span>Sounds</span><span class="mr-note" id="soundNote">On</span>';
  theme.after(row);
  row.addEventListener('click', async () => {
    soundOn = !soundOn; el('soundNote').textContent = soundOn ? 'On' : 'Off';
    await saveJson(SOUND_KEY, soundOn);
    if (soundOn) playSound('ok');
  });
})();

(async function initMotivate() {
  freeze = Object.assign({ have: 1, used: [], earned: [] }, await loadJson(FREEZE_KEY, null) || {});
  soundOn = await loadJson(SOUND_KEY, true);
  if (el('soundNote')) el('soundNote').textContent = soundOn ? 'On' : 'Off';
  setTimeout(async () => {
    await applyFreezes();
    updateStreakChip();
    renderTodayCard();
    fillSavedMeanings();
  }, 1200); // after activity has loaded
})();
