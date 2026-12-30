// Backup and sync. Everything you've done is encrypted here with your backup code, then stored in your own
// Supabase project; the server never sees the key or the contents. Phone and laptop merge into one copy.
const SYNC_URL = 'https://waugtmxltrixiddfdkip.supabase.co/functions/v1/sync';
const SYNC_META = 'hebrew-sync-v1'; // { base, at, pending }: what this device last agreed with the server
// What is backed up, and how two devices' copies are combined. Device settings (voice, keys, theme, reminders) stay put.
const SYNC_KINDS = {
  'hebrew-vocab-progress-v1': 'card', 'hebrew-vocab-history-v1': 'log',
  'hebrew-vocab-edits-v1': 'map', 'hebrew-vocab-custom-v1': 'list:id', 'hebrew-vocab-saved-v1': 'list:heb', 'hebrew-my-verbs-v1': 'list:inf',
  'hebrew-activity-v1': 'count', 'hebrew-verb-stats-v1': 'count', 'hebrew-word-stats-v1': 'count',
  'hebrew-quiz-scores-v1': 'quiz', 'hebrew-unit-progress-v1': 'unit', 'hebrew-homework-v1': 'homework',
  'hebrew-streak-freeze-v1': 'freeze', 'hebrew-daily-goal-v1': 'one', 'hebrew-last-unit-v1': 'one', 'hebrew-focus-v1': 'one',
};
const isMap = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const same = (a, b) => a === b || (a !== undefined && b !== undefined && JSON.stringify(a) === JSON.stringify(b));
// Key order doesn't count as a difference.
const canon = (x) => JSON.stringify(x, (k, v) => (isMap(v) ? Object.fromEntries(Object.keys(v).sort().map((q) => [q, v[q]])) : v));
const alike = (a, b) => same(a, b) || (a !== undefined && b !== undefined && canon(a) === canon(b));
const reviewedAt = (p) => (p.dueAt || 0) - (INTERVALS[p.box] || 0) * DAY;

// b = what both had last time (undefined if never synced), m = mine, t = theirs.
function merge3(kind, b, m, t, key) {
  // Equal totals on both sides still mean both added answers, if the last agreed total was lower.
  if (same(m, t) && !(kind === 'count' && b !== undefined && !same(m, b))) return m;
  if (b !== undefined) { if (same(t, b)) return m; if (same(m, b)) return t; } // only one side changed
  if (m === undefined) return t;
  if (t === undefined) return m;
  if (kind === 'log') {
    const seen = new Map();
    t.concat(m).forEach((h) => seen.set(`${h.ts}|${h.id}|${h.result}`, h));
    return [...seen.values()].sort((x, y) => x.ts - y.ts).slice(-HISTORY_CAP);
  }
  if (kind.startsWith('list:')) {
    const f = kind.slice(5), ix = (l) => (l === undefined ? undefined : Object.fromEntries(l.map((x) => [' ' + x[f], x])));
    return Object.values(mergeMap('atom', ix(b), ix(m), ix(t)));
  }
  if (typeof m === 'number' && typeof t === 'number') {
    if (key === 'last' || kind === 'one') return key === 'last' ? Math.max(m, t) : b === undefined ? t : m;
    if (kind === 'freeze') return Math.max(0, Math.min(2, typeof b === 'number' ? t + m - b : Math.max(m, t)));
    if (kind === 'count') return typeof b === 'number' ? Math.max(0, t + m - b) : Math.max(m, t); // add what each did
  }
  if (kind === 'freeze' && Array.isArray(m) && Array.isArray(t)) return [...new Set(t.concat(m))].sort();
  if (isMap(m) && isMap(t)) {
    if (kind === 'card' && 'box' in m) return reviewedAt(m) >= reviewedAt(t) ? m : t;
    if (kind === 'quiz' && 'best' in m) return { ...((m.ts || 0) >= (t.ts || 0) ? m : t), best: Math.max(m.best || 0, t.best || 0) };
    if (kind === 'unit' && 'sessions' in m) { const l = (x) => ((x.sessions || []).slice(-1)[0] || {}).d || ''; return l(m) !== l(t) ? (l(m) > l(t) ? m : t) : m.sessions.length >= t.sessions.length ? m : t; }
    if (kind === 'homework' && 'ok' in m) return m.ok || !t.ok ? m : t;
    if (kind !== 'atom') return mergeMap(kind, isMap(b) ? b : undefined, m, t);
  }
  return b === undefined && kind === 'one' ? t : m;
}
function mergeMap(kind, b, m, t) {
  const out = {};
  new Set([...Object.keys(t), ...Object.keys(m)]).forEach((k) => { const v = merge3(kind, b ? b[k] : undefined, m[k], t[k], k); if (v !== undefined) out[k] = v; });
  return out;
}
function mergeAll(b, m, t) {
  const out = {};
  Object.entries(SYNC_KINDS).forEach(([k, kind]) => {
    // Nothing stored here at all means a new or wiped device, not that you deleted everything.
    const v = m[k] === undefined ? t[k] : merge3(kind, b ? b[k] : undefined, m[k], t[k], k);
    if (v !== undefined) out[k] = v;
  });
  return out;
}

const readLocal = (k) => { try { const r = localStorage.getItem(k); return r === null ? undefined : JSON.parse(r); } catch (e) { return undefined; } };
const syncSnapshot = () => { const s = {}; Object.keys(SYNC_KINDS).forEach((k) => { const v = readLocal(k); if (v !== undefined) s[k] = v; }); return s; };
const baseOf = (d) => { const c = { ...d }; delete c['hebrew-vocab-history-v1']; return c; }; // the log merges without one
let syncMeta = readLocal(SYNC_META) || { base: null, at: 0, pending: null };
const saveMeta = () => { try { localStorage.setItem(SYNC_META, JSON.stringify(syncMeta)); } catch (e) {} };

// ---------- encryption ----------
let syncKeys = null;
async function getSyncKeys(typed) {
  const k = typed || readLocal(STUDY_KEY_KEY);
  if (!k || !crypto.subtle) return null;
  if (syncKeys && syncKeys.k === k) return syncKeys;
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(k).trim().toLowerCase()), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode('hebrew-drill-sync-v1'), iterations: 600000, hash: 'SHA-256' }, base, 512));
  const aes = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return (syncKeys = { k, aes, id: [...bits.slice(32)].map((x) => x.toString(16).padStart(2, '0')).join('') });
}
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
const toB64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
async function sealData(obj, keys) {
  let bytes = new TextEncoder().encode(JSON.stringify(obj)), z = 0;
  if (typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined') { bytes = await pipe(bytes, new CompressionStream('gzip')); z = 1; }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const enc = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, keys.aes, bytes));
  return JSON.stringify({ v: 1, z, iv: toB64(iv), d: toB64(enc) });
}
async function openData(text, keys) {
  const p = JSON.parse(text);
  let bytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(p.iv) }, keys.aes, fromB64(p.d)));
  if (p.z) bytes = await pipe(bytes, new DecompressionStream('gzip'));
  return JSON.parse(new TextDecoder().decode(bytes));
}
async function syncPost(body) {
  const r = await fetch(SYNC_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (r.status === 409) return { conflict: true };
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

// ---------- the sync itself ----------
let syncBusy = false, syncTimer = 0, syncErr = '', syncWaiting = false;
const inUse = () => !el('unitSheet').hidden && !el('syncSheet') || homeBusy || !!editingCard || !el('manageOverlay').hidden
  || (document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName));
function writeAll(data) { Object.keys(SYNC_KINDS).forEach((k) => { if (data[k] !== undefined) localStorage.setItem(k, JSON.stringify(data[k])); }); }
async function syncNow() {
  if (syncBusy || Storage.mode !== 'local') return false;
  syncBusy = true; syncWaiting = false;
  try {
    const keys = await getSyncKeys();
    if (!keys) return false;
    for (let attempt = 0; attempt < 4; attempt++) {
      const got = await syncPost({ action: 'get', id: keys.id });
      const box = got.data ? await openData(got.data, keys) : { data: {}, token: '' };
      const theirs = box.data;
      // Our last save arrived but its reply got lost: that copy is the agreed one. Without this, counts would double.
      if (syncMeta.pending && syncMeta.pending.token === box.token) { syncMeta.base = syncMeta.pending.base; saveMeta(); }
      const mine = syncSnapshot();
      const merged = mergeAll(syncMeta.base, mine, theirs);
      const incoming = Object.keys(merged).some((k) => !alike(merged[k], mine[k]));
      if (incoming && inUse()) { syncWaiting = true; return false; } // don't change things under an open exercise
      if (Object.keys(merged).some((k) => !alike(merged[k], theirs[k]))) {
        const token = toB64(crypto.getRandomValues(new Uint8Array(12)));
        const data = await sealData({ data: merged, token, at: Date.now() }, keys);
        syncMeta.pending = { token, base: baseOf(merged) }; saveMeta();
        const put = await syncPost({ action: 'put', id: keys.id, rev: got.rev, data });
        if (put.conflict) continue; // the other device saved first: merge again
      }
      const now = syncSnapshot(); // you may have answered something meanwhile
      const final = incoming ? mergeAll(baseOf(mine), now, merged) : null;
      syncMeta = { base: baseOf(merged), at: Date.now(), pending: null }; saveMeta();
      syncErr = '';
      if (final) { writeAll(final); sessionStorage.setItem('hebrew-synced', '1'); location.reload(); }
      return true;
    }
    throw new Error('busy');
  } catch (e) {
    syncErr = navigator.onLine === false ? 'offline' : 'error';
    return false;
  } finally { syncBusy = false; drawSync(); }
}
function syncSoon(ms) { clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, ms); }
const _storageSet = Storage.set;
Storage.set = async function (key, value) { const r = await _storageSet.call(Storage, key, value); if (key in SYNC_KINDS || key === STUDY_KEY_KEY) syncSoon(6000); return r; };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncSoon(800); else { clearTimeout(syncTimer); syncNow(); } });
window.addEventListener('online', () => syncSoon(500));
setInterval(() => { if (syncWaiting && !inUse()) syncNow(); }, 1500);

// ---------- screen ----------
function syncAgo() {
  if (!readLocal(STUDY_KEY_KEY)) return 'Needs your backup code';
  if (syncErr && syncErr !== 'offline') return 'Not backed up';
  if (!syncMeta.at) return 'Not backed up yet';
  const m = Math.round((Date.now() - syncMeta.at) / 60000);
  return m < 1 ? 'Saved just now' : m < 60 ? `Saved ${m} min ago` : m < 1440 ? `Saved ${Math.round(m / 60)} h ago` : `Saved ${Math.round(m / 1440)} days ago`;
}
function drawSync() { if (el('syncNote')) el('syncNote').textContent = syncAgo(); if (el('syncLine')) el('syncLine').textContent = syncAgo() + (syncErr === 'offline' ? '. You’re offline; it will save when you’re back.' : syncErr ? '. The backup service didn’t answer.' : ''); }
async function openSyncSheet() {
  const s = el('unitSheet');
  s.innerHTML = `<div class="sheet-inner" id="syncSheet"><div class="sheet-top"><button class="back-btn" id="syBack">‹ Back</button></div>
    <h2 style="margin:0 0 6px">Backup and sync</h2>
    <p class="muted" style="margin:0 0 14px">Your progress, words, streak and homework answers save by themselves, encrypted with your backup code. Use the same code on your laptop and it picks up where you left off.</p>
    ${readLocal(STUDY_KEY_KEY) ? '' : `<form class="panel" id="syCodeForm" autocomplete="off"><label for="syCode" style="font-weight:600">Your backup code</label>
      <input class="search-in" id="syCode" placeholder="abcd-efgh-jkmn" autocapitalize="off" autocorrect="off" spellcheck="false" style="direction:ltr;font-size:18px;margin:8px 0">
      <button class="btn wide" id="syCodeBtn">Turn on backup</button><p class="muted small" id="syCodeMsg" style="margin:10px 0 0"></p></form>`}
    <div class="panel" ${readLocal(STUDY_KEY_KEY) ? '' : 'hidden'}><p id="syncLine" style="margin:0 0 12px;font-weight:600"></p><button class="btn wide" id="syNow">Back up now</button></div>
    <div class="panel" ${readLocal(STUDY_KEY_KEY) ? '' : 'hidden'}><h3 style="margin-top:0">Go back to an earlier day</h3><div id="syDays" class="muted">Loading…</div></div></div>`;
  s.hidden = false; s.scrollTop = 0; drawSync();
  el('syBack').onclick = closeSheet;
  if (el('syCodeForm')) el('syCodeForm').onsubmit = async (e) => {
    e.preventDefault();
    const k = el('syCode').value.trim().toLowerCase(), msg = el('syCodeMsg');
    if (!/^[a-z0-9-]+$/.test(k)) { msg.textContent = 'Type the code with its dashes.'; return; }
    el('syCodeBtn').disabled = true; msg.textContent = 'Checking…';
    try {
      const got = await syncPost({ action: 'get', id: (await getSyncKeys(k)).id });
      if (got.rev === undefined) throw new Error('unknown');
      await saveJson(STUDY_KEY_KEY, k); carryKeyToHomeScreen(k); openSyncSheet(); syncNow();
    } catch (err) { if (el('syCodeBtn')) { el('syCodeBtn').disabled = false; msg.textContent = navigator.onLine === false ? 'You’re offline. Try again when you’re back.' : 'That code didn’t work. Check it and try again.'; } }
  };
  el('syNow').onclick = async () => { el('syNow').disabled = true; const ok = await syncNow(); if (el('syNow')) el('syNow').disabled = false; toast(ok ? 'Backed up' : 'Couldn’t back up. Check your connection'); };
  try {
    const keys = await getSyncKeys();
    if (!keys) return;
    const { days } = await syncPost({ action: 'days', id: keys.id });
    if (!el('syDays')) return;
    el('syDays').innerHTML = days.length ? days.map((d) => `<div class="sy-day"><span>${new Date(d + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, start of day</span><button class="btn ghost" data-day="${d}">Restore</button></div>`).join('') : 'From tomorrow you’ll see one copy per day here, kept for 30 days.';
    el('syDays').querySelectorAll('[data-day]').forEach((b) => b.onclick = () => restoreDay(b.dataset.day));
  } catch (e) { if (el('syDays')) el('syDays').textContent = 'Couldn’t load the earlier copies. Check your connection.'; }
}
async function restoreDay(day) {
  if (!confirm(`Go back to how things were at the start of ${day}? Everything you did after that is undone, on all your devices.`)) return;
  try {
    const keys = await getSyncKeys();
    const old = await openData((await syncPost({ action: 'day', id: keys.id, day })).data, keys);
    for (let i = 0; i < 4; i++) {
      const got = await syncPost({ action: 'get', id: keys.id });
      const token = toB64(crypto.getRandomValues(new Uint8Array(12)));
      const put = await syncPost({ action: 'put', id: keys.id, rev: got.rev, data: await sealData({ data: old.data, token, at: Date.now() }, keys) });
      if (put.conflict) continue;
      Object.keys(SYNC_KINDS).forEach((k) => localStorage.removeItem(k));
      writeAll(old.data);
      syncMeta = { base: baseOf(old.data), at: Date.now(), pending: null }; saveMeta();
      location.reload();
      return;
    }
    throw 0;
  } catch (e) { toast('Couldn’t restore. Nothing was changed'); }
}
(function startSync() {
  const row = document.createElement('button');
  row.className = 'menu-row'; row.id = 'syncRow';
  row.innerHTML = '<span>Backup and sync</span><span class="mr-note" id="syncNote"></span>';
  (el('reminderRow') || el('themeToggle')).before(row);
  row.onclick = () => { el('menuOverlay').hidden = true; openSyncSheet(); };
  el('menuBtn').addEventListener('click', drawSync);
  drawSync();
  if (sessionStorage.getItem('hebrew-synced')) { sessionStorage.removeItem('hebrew-synced'); setTimeout(() => toast('Up to date with your other device'), 1500); }
  syncSoon(3500);
})();

// ---------- opened from the widget: straight into Quick practice, starting with the widget's word ----------
const GO_KEY = 'hebrew-go';
(function fromWidget() {
  const u = new URL(location.href), w = u.searchParams.get('practice');
  if (w !== null) {
    sessionStorage.setItem(GO_KEY, w); // survives the reload that a sync may need
    u.searchParams.delete('practice');
    window.history.replaceState(null, '', u.pathname + u.search + u.hash);
  }
  const word = sessionStorage.getItem(GO_KEY);
  if (word === null) return;
  const cover = document.createElement('div');
  cover.className = 'go-cover'; cover.innerHTML = '<div class="go-he he">עברית</div><p>Getting your words…</p>';
  document.body.appendChild(cover);
  const t0 = Date.now();
  const ready = () => cards.length > 0 && (pack || Date.now() - t0 > 9000);
  const wait = setInterval(async () => {
    if (!ready()) return;
    clearInterval(wait);
    // First fetch what you did in the app, so this continues from there. Give up after 6 s (no signal).
    await Promise.race([syncNow(), new Promise((r) => setTimeout(r, 6000))]);
    if (sessionStorage.getItem('hebrew-synced')) return; // new data arrived: the page is reloading
    sessionStorage.removeItem(GO_KEY);
    cover.remove();
    startQuick(cards.find((c) => normHe(c.heb) === normHe(word)));
  }, 150);
})();
