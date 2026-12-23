// Study nudges: up to three notifications a day (late morning, afternoon, evening) that stop as soon
// as you've practised that day; the last one warns when your streak is about to end.
// Works when the app is on the Home Screen (iOS 16.4+).
const PUSH_URL = 'https://waugtmxltrixiddfdkip.supabase.co/functions/v1/push';
const PUSH_KEY = 'hebrew-reminder-v1'; // { enabled, time, endpoint }
let reminder = { enabled: false, time: '19:00', endpoint: null };

const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function b64ToBytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const s = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
async function pushPost(body) {
  const res = await fetch(PUSH_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

async function enableReminder(time) {
  if (!pushSupported()) throw new Error('unsupported');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('denied');
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await (await fetch(PUSH_URL)).json();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
  await pushPost({ action: 'subscribe', subscription: sub.toJSON(), remindAt: time, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, enabled: true });
  reminder = { enabled: true, time, endpoint: sub.endpoint };
  await saveJson(PUSH_KEY, reminder);
  pushSync();
}
async function disableReminder() {
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) { await pushPost({ action: 'unsubscribe', endpoint: sub.endpoint }); await sub.unsubscribe(); }
  } catch (e) { /* already gone */ }
  reminder = { enabled: false, time: reminder.time, endpoint: null };
  await saveJson(PUSH_KEY, reminder);
}
// Tells the server how things stand, so the reminder says something useful and skips study days.
function pushSync() {
  if (!reminder.enabled || !reminder.endpoint) return;
  const due = cards.filter((c) => progress[c.id] && getCardState(c.id).dueAt <= Date.now()).length;
  const cu = typeof currentUnit === 'function' ? currentUnit() : null;
  const a = activity[dayKey()];
  const streak = typeof streakDays === 'function' ? streakDays() : 0;
  pushPost({ action: 'status', endpoint: reminder.endpoint, due, unit: cu ? `${cu.en} (p. ${cu.pages[0]})` : '', studied: a && a.n >= 1 ? dayKey() : null, streak }).catch(() => {});
}

function openReminderSheet() {
  const s = el('unitSheet');
  const ok = pushSupported() && isStandalone();
  s.innerHTML = `<div class="sheet-inner">
    <div class="sheet-top"><button class="back-btn" id="rmBack">‹ Back</button></div>
    <h2 style="margin:0 0 6px">Reminders</h2>
    <p class="muted" style="margin:0 0 16px">Up to three nudges a day, around 11:00, 16:30 and 20:30. They stop as soon as you've practised that day, so one quick round means no more for the day. The evening one tells you if your streak is about to end. Nothing after 22:30.</p>
    ${ok ? `<div class="panel">
      ${reminder.enabled ? '' : `<div class="btn-row2"><button class="btn" id="rmOn">Turn on reminders</button></div>`}
      ${reminder.enabled ? `<div class="btn-row2"><button class="btn ghost" id="rmTest">Send a test now</button><button class="btn ghost" id="rmOff" style="color:var(--again)">Turn off</button></div>` : ''}
      <p class="muted small" id="rmMsg" style="margin:10px 0 0">${reminder.enabled ? 'On. Practise once today and they go quiet until tomorrow.' : ''}</p>
    </div>` : `<div class="panel"><p style="margin:0 0 8px"><b>Open the app from your Home Screen first.</b></p>
      <p class="muted" style="margin:0">iPhones only allow notifications for web apps added to the Home Screen. In Safari, tap Share, then Add to Home Screen, open Hebrew from there, and come back to this menu.</p></div>`}
  </div>`;
  s.hidden = false; s.scrollTop = 0;
  el('rmBack').onclick = () => { s.hidden = true; };
  if (!ok) return;
  const msg = (t) => { el('rmMsg').textContent = t; };
  el('rmOn').onclick = async () => {
    el('rmOn').disabled = true; msg('Setting up…');
    try { await enableReminder('11:00'); openReminderSheet(); toast('Reminders on'); if (el('reminderNote')) el('reminderNote').textContent = 'On'; }
    catch (e) {
      el('rmOn').disabled = false;
      msg(e.message === 'denied' ? 'Notifications are blocked for this app. Turn them on in Settings > Notifications > Hebrew, then try again.'
        : e.message === 'unsupported' ? 'This phone doesn’t support web notifications. iOS 16.4 or later is needed.'
        : "Couldn't reach the reminder service. Check your connection and try again.");
    }
  };
  if (el('rmTest')) el('rmTest').onclick = async () => {
    msg('Sending…');
    try { const r = await pushPost({ action: 'test', endpoint: reminder.endpoint }); msg(r.ok ? 'Sent. It should appear in a few seconds.' : 'The phone didn’t accept it. Turn reminders off and on again.'); }
    catch (e) { msg("Couldn't send the test. Turn reminders off and on again."); }
  };
  if (el('rmOff')) el('rmOff').onclick = async () => { await disableReminder(); openReminderSheet(); toast('Reminders off'); if (el('reminderNote')) el('reminderNote').textContent = 'Off'; };
}

(async function initPush() {
  if (!Storage.mode) await Storage.detect();
  reminder = await loadJson(PUSH_KEY, reminder);
  // Menu entry, above Dark mode.
  const row = document.createElement('button');
  row.className = 'menu-row'; row.id = 'reminderRow';
  row.innerHTML = `<span>Reminders</span><span class="mr-note" id="reminderNote">${reminder.enabled ? 'On' : 'Off'}</span>`;
  el('themeToggle').before(row);
  row.onclick = () => { el('menuOverlay').hidden = true; openReminderSheet(); };
  // Report status when the app opens and whenever you leave it.
  setTimeout(pushSync, 2500);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') pushSync(); });
  if (typeof logActivity === 'function') {
    const _logBeforePush = logActivity;
    let synced = '';
    logActivity = async function (kind, correct) { const r = await _logBeforePush(kind, correct); if (synced !== dayKey()) { synced = dayKey(); pushSync(); } return r; };
  }
})();
