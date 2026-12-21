// Voice: pick the best Hebrew voice on the device, and let the person choose a voice and a speed.
// iPhones ship a basic "Carmit"; better ones (Enhanced / Premium) are a free download in Settings.
// On a computer, Microsoft Edge has natural-sounding online Hebrew voices (Avri, Hila).
const VOICE_KEY = 'hebrew-voice-v1';
let voicePref = { uri: '', rate: 0.9 };

function hebrewVoices() {
  if (!('speechSynthesis' in window)) return [];
  return window.speechSynthesis.getVoices().filter((v) => v.lang && /^(he|iw)/i.test(v.lang));
}
function voiceScore(v) {
  const n = v.name || '';
  let s = 0;
  if (/premium/i.test(n)) s += 6;
  if (/enhanced|siri/i.test(n)) s += 5;
  if (/natural|neural|online/i.test(n)) s += 5;
  if (/google/i.test(n)) s += 3;
  if (/compact/i.test(n)) s -= 3;
  if (v.localService === false) s += 1;
  return s;
}
function voiceLabel(v) {
  const n = (v.name || 'Hebrew voice').replace(/^Microsoft\s+/i, '').replace(/\s*-\s*Hebrew.*$/i, '').replace(/\s*\(Hebrew.*?\)/i, '');
  const q = voiceScore(v) >= 5 ? 'Natural' : 'Basic';
  return { name: n, quality: q };
}
pickHebrewVoice = function () {
  const vs = hebrewVoices();
  const chosen = voicePref.uri && vs.find((v) => v.voiceURI === voicePref.uri);
  hebrewVoice = chosen || vs.slice().sort((a, b) => voiceScore(b) - voiceScore(a))[0] || null;
  if (el('voiceNote')) el('voiceNote').textContent = hebrewVoice ? voiceLabel(hebrewVoice).name : 'None found';
};
if ('speechSynthesis' in window) window.speechSynthesis.onvoiceschanged = pickHebrewVoice;

speak = function (text, rate) {
  if (!('speechSynthesis' in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    if (!hebrewVoice) pickHebrewVoice();
    const u = new SpeechSynthesisUtterance(String(text).replace(/[\u0591-\u05C7]/g, ''));
    u.lang = (hebrewVoice && hebrewVoice.lang) || 'he-IL';
    if (hebrewVoice) u.voice = hebrewVoice;
    u.rate = rate || voicePref.rate || 0.9;
    window.speechSynthesis.speak(u);
  } catch (e) { /* no speech on this device */ }
};
speakCurrentWord = function () { if (currentCard) speak(currentCard.heb); };

function openVoiceSheet() {
  const ov = el('voiceOverlay');
  const vs = hebrewVoices().sort((a, b) => voiceScore(b) - voiceScore(a));
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const hasNatural = vs.some((v) => voiceScore(v) >= 5);
  el('voiceList').innerHTML = `
    <div class="label">Speed</div>
    <div class="voice-speed">${[[0.9, 'Normal'], [0.7, 'Slow'], [0.55, 'Very slow']].map(([r, l]) => `<button class="chip ${Math.abs(voicePref.rate - r) < 0.01 ? 'on' : ''}" data-rate="${r}">${l}</button>`).join('')}</div>
    <div class="label">Hebrew voices on this device</div>
    ${vs.length ? vs.map((v) => { const L = voiceLabel(v); const on = hebrewVoice && v.voiceURI === hebrewVoice.voiceURI; return `
      <div class="voice-row ${on ? 'on' : ''}">
        <button class="voice-pick" data-uri="${escapeHtml(v.voiceURI)}"><span class="voice-name">${escapeHtml(L.name)}</span><span class="voice-q ${L.quality === 'Natural' ? 'nat' : ''}">${L.quality}</span>${on ? '<span class="voice-tick">✓</span>' : ''}</button>
        <button class="icon-btn voice-try" data-uri="${escapeHtml(v.voiceURI)}" aria-label="Hear ${escapeHtml(L.name)}">${ICON_SPEAK}</button>
      </div>`; }).join('') : '<p class="muted">This device has no Hebrew voice yet.</p>'}
    ${!hasNatural ? `<div class="voice-help">
      <div class="voice-help-title">Get a much better voice (free)</div>
      ${isIOS ? `<ol>
        <li>Open <b>Settings › Accessibility › Spoken Content › Voices</b>.</li>
        <li>Tap <b>Hebrew</b>, then <b>Carmit</b>, and download <b>Carmit (Premium)</b> or <b>Carmit (Enhanced)</b>.</li>
        <li>Fully close this app and open it again. The new voice is picked automatically.</li></ol>`
      : `<p>On a computer, open this app in <b>Microsoft Edge</b>: it has natural Hebrew voices (Avri and Hila) built in. On a Mac, add a Hebrew voice in <b>System Settings › Accessibility › Spoken Content › System voice › Manage voices</b>.</p>`}
    </div>` : ''}`;
  ov.hidden = false;
  el('voiceList').querySelectorAll('.voice-pick').forEach((b) => b.onclick = async () => {
    voicePref.uri = b.dataset.uri; await saveJson(VOICE_KEY, voicePref); pickHebrewVoice(); speak('שלום, מה שלומך?'); openVoiceSheet();
  });
  el('voiceList').querySelectorAll('.voice-try').forEach((b) => b.onclick = (e) => {
    e.stopPropagation();
    const v = hebrewVoices().find((x) => x.voiceURI === b.dataset.uri);
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance('שלום, מה שלומך? אני לומד עברית באולפן.'); u.lang = v.lang; u.voice = v; u.rate = voicePref.rate; speechSynthesis.speak(u); } catch (err) {}
  });
  el('voiceList').querySelectorAll('[data-rate]').forEach((b) => b.onclick = async () => {
    voicePref.rate = parseFloat(b.dataset.rate); await saveJson(VOICE_KEY, voicePref); speak('אני לומד עברית'); openVoiceSheet();
  });
}

(function addVoiceUi() {
  const ov = document.createElement('div');
  ov.className = 'history-overlay'; ov.id = 'voiceOverlay'; ov.hidden = true;
  ov.innerHTML = `<div class="history-panel"><div class="history-panel-header"><h2>Voice</h2><button class="history-close" id="voiceClose">&times;</button></div><div class="history-list" id="voiceList"></div></div>`;
  document.body.appendChild(ov);
  el('voiceClose').onclick = () => { ov.hidden = true; };
  ov.addEventListener('click', (e) => { if (e.target === ov) ov.hidden = true; });
  const anchor = el('soundToggle') || el('themeToggle');
  if (!anchor) return;
  const row = document.createElement('button');
  row.className = 'menu-row'; row.id = 'voiceToggle';
  row.innerHTML = '<span>Voice</span><span class="mr-note" id="voiceNote">…</span>';
  anchor.after(row);
  row.addEventListener('click', () => { el('menuOverlay').hidden = true; openVoiceSheet(); });
})();

(async function initVoice() {
  voicePref = Object.assign({ uri: '', rate: 0.9 }, await loadJson(VOICE_KEY, null) || {});
  pickHebrewVoice();
})();
