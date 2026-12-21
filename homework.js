// Homework: page-by-page exercises from the booklet, set by the ulpan.
// The exercises live inside the locked booklet file (pack.homework), so they only appear once it is unlocked.
const HW_KEY = 'hebrew-homework-v1';
let hwState = {};
const HW_P = [['ani', 'אני'], ['ata', 'אתה'], ['at', 'את'], ['hu', 'הוא'], ['hi', 'היא'], ['anachnu', 'אנחנו'], ['atem', 'אתם'], ['aten', 'אתן'], ['hem', 'הם/הן'], ['inf', 'שם הפועל']];

function hwSets() { return (pack && Array.isArray(pack.homework)) ? pack.homework : []; }
function hwItems(sec) { return sec.kind === 'table' ? sec.rows : sec.items; }
function hwRec(set, sec) { hwState[set.id] = hwState[set.id] || {}; hwState[set.id][sec.id] = hwState[set.id][sec.id] || {}; return hwState[set.id][sec.id]; }
function hwSave() { return saveJson(HW_KEY, hwState); }
// The answer slots of one item, in order: [{key, answers, inf}]
function hwSlots(sec, item) {
  if (sec.kind === 'table') {
    const all = { ...item.forms, inf: item.inf };
    return HW_P.filter(([k]) => k !== item.given).map(([k]) => ({ key: k, answers: [all[k]], inf: item.inf }));
  }
  return item.parts.filter((p) => typeof p !== 'string').map((p, i) => ({ key: 'g' + i, answers: p.a, inf: p.inf }));
}
function hwCount(set) {
  let done = 0, total = 0, right = 0;
  set.sections.forEach((sec) => { const r = (hwState[set.id] || {})[sec.id] || {}; hwItems(sec).forEach((_, i) => { total++; if (r[i]) { done++; if (r[i].first) right++; } }); });
  return { done, total, right };
}
function hwIsRight(v, answers) { return answers.some((a) => normHe(a) === normHe(v || '')); }

// ---------- Homework list ----------
function openHomework(setId) {
  const set = hwSets().find((s) => s.id === setId) || hwSets()[0];
  if (!set) return;
  const s = el('unitSheet');
  const c = hwCount(set);
  s.innerHTML = `<div class="sheet-inner">
    <div class="sheet-top"><button class="back-btn" id="hwBack">‹ Ulpan</button></div>
    <div class="unit-title-en">Homework</div>
    <div class="muted">${escapeHtml(set.title)} · ${c.done} of ${c.total} done</div>
    <div class="q-progress" style="margin:12px 0 16px"><div style="width:${Math.round(c.done / c.total * 100)}%"></div></div>
    ${set.sections.map((sec) => {
      const r = (hwState[set.id] || {})[sec.id] || {}; const n = hwItems(sec).length; const d = hwItems(sec).filter((_, i) => r[i]).length;
      return `<button class="panel hw-sec" data-sec="${sec.id}">
        <div class="hw-sec-page">p. ${sec.page}</div>
        <div class="hw-sec-text"><div class="u-en">${escapeHtml(sec.title)}</div><div class="he muted small">${escapeHtml(sec.he)}</div></div>
        <div class="hw-sec-count ${d === n ? 'done' : ''}">${d === n ? '✓' : `${d}/${n}`}</div></button>`;
    }).join('')}
    <div class="btn-row2" style="margin-top:8px">${c.done ? `<button class="btn ghost" id="hwAnswers">My answers</button>` : ''}<button class="btn" id="hwGo">${c.done === 0 ? 'Start' : c.done < c.total ? 'Continue' : 'Go through again'}</button></div>
    ${hwSets().length > 1 ? `<div class="label" style="margin-top:22px">Other homework</div>${hwSets().filter((x) => x.id !== set.id).reverse().map((x) => {
      const k = hwCount(x);
      return `<button class="panel hw-sec hw-other" data-set="${x.id}"><div class="hw-sec-text"><div class="u-en">${escapeHtml(x.title)}</div></div><div class="hw-sec-count ${k.done === k.total ? 'done' : ''}">${k.done === k.total ? '✓' : `${k.done}/${k.total}`}</div></button>`;
    }).join('')}` : ''}
  </div>`;
  s.hidden = false; s.scrollTop = 0;
  el('hwBack').onclick = () => { s.hidden = true; renderUlpan(); };
  s.querySelectorAll('.hw-sec[data-sec]').forEach((b) => b.onclick = () => openHwSection(set, set.sections.find((x) => x.id === b.dataset.sec)));
  s.querySelectorAll('.hw-other').forEach((b) => b.onclick = () => openHomework(b.dataset.set));
  if (el('hwAnswers')) el('hwAnswers').onclick = () => hwSummary(set);
  el('hwGo').onclick = () => {
    if (c.done === c.total) { if (!confirm('Clear your answers and do the homework again?')) return; delete hwState[set.id]; hwSave(); return openHwSection(set, set.sections[0], 0); }
    const sec = set.sections.find((x) => hwItems(x).some((_, i) => !hwRec(set, x)[i]));
    openHwSection(set, sec, hwItems(sec).findIndex((_, i) => !hwRec(set, sec)[i]));
  };
}

// ---------- One section, one item at a time ----------
function openHwSection(set, sec, at) {
  const items = hwItems(sec);
  let i = at != null && at >= 0 ? at : Math.max(0, items.findIndex((_, k) => !hwRec(set, sec)[k]));
  const s = el('unitSheet');
  const draw = () => {
    const item = items[i];
    const rec = hwRec(set, sec)[i];
    const slots = hwSlots(sec, item);
    let body;
    if (sec.kind === 'table') {
      const given = HW_P.find(([k]) => k === item.given);
      body = `<div class="hw-verb-en">${escapeHtml(item.en)}</div>
        <div class="hw-given he"><span class="muted">${given[1]}</span> ${escapeHtml(item.forms[item.given])}</div>
        <div class="hw-grid">${slots.map((sl, k) => `<label class="hw-cell"><span class="hw-pr he">${HW_P.find(([p]) => p === sl.key)[1]}</span>
          <input class="q-input hw-in" data-k="${k}" lang="he" dir="rtl" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="${k + 1 < slots.length ? 'next' : 'done'}" value="${escapeHtml(rec ? rec.v[k] || '' : '')}">
          <span class="hw-fix he"></span></label>`).join('')}</div>`;
    } else {
      let g = 0;
      const line = item.parts.map((p) => typeof p === 'string' ? escapeHtml(p)
        : `<span class="hw-gapwrap"><input class="hw-in hw-inline" data-k="${g}" lang="he" dir="rtl" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="${g + 1 < slots.length ? 'next' : 'done'}" value="${escapeHtml(rec ? rec.v[g] || '' : '')}" placeholder="${escapeHtml(p.hint || '')}" aria-label="Gap ${++g}"></span>`).join('');
      body = `${item.q ? `<div class="muted small">Now</div><div class="hw-orig he">${escapeHtml(item.q)}</div><div class="muted small" style="margin-top:12px">In the past</div>` : ''}
        <div class="hw-line he">${line}${sec.kind === 'fill' ? ` <span class="hw-brk">(${escapeHtml(item.parts.filter((p) => typeof p !== 'string').map((p) => p.hint).join(', '))})</span>` : ''}</div>`;
    }
    s.innerHTML = `<div class="sheet-inner">
      <div class="sheet-top"><button class="back-btn" id="hwsBack">‹ Homework</button><span class="muted small" style="margin-left:auto">p. ${sec.page} · ${i + 1} of ${items.length}</span></div>
      <div class="q-progress"><div style="width:${Math.round(i / items.length * 100)}%"></div></div>
      <div class="panel x-box">
        <div class="x-kind">${escapeHtml(sec.title)}</div>
        ${i === 0 ? `<p class="muted small hw-note">${bidi(sec.note)}</p>` : ''}
        ${sec.kind === 'table' && sec.example ? `<details class="hw-example"><summary class="muted small">Example: ${escapeHtml(sec.example.inf)}</summary><div class="he small">${HW_P.slice(0, 9).map(([k, l]) => `${l} ${escapeHtml(sec.example.forms[k])}`).join(' · ')}</div></details>` : ''}
        <form class="hw-form" autocomplete="off">${body}<button class="btn wide hw-check" style="margin-top:14px">Check</button></form>
        <div class="x-fb"></div>
      </div></div>`;
    s.hidden = false; s.scrollTop = 0;
    el('hwsBack').onclick = () => openHomework(set.id);
    const ins = [...s.querySelectorAll('.hw-in')];
    ins.forEach((inp, k) => inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && k + 1 < ins.length) { e.preventDefault(); ins[k + 1].focus(); }
    }));
    s.querySelector('.hw-form').onsubmit = (e) => { e.preventDefault(); check(); };
    if (rec) check(true); else setTimeout(() => ins[0] && ins[0].focus({ preventScroll: true }), 80);

    function check(replay) {
      const vals = ins.map((x) => x.value.trim());
      if (!replay && vals.every((v) => !v)) { ins[0].focus(); return; }
      const oks = slots.map((sl, k) => hwIsRight(vals[k], sl.answers));
      const allOk = oks.every(Boolean);
      ins.forEach((inp, k) => {
        inp.classList.toggle('ok', oks[k]); inp.classList.toggle('no', !oks[k]);
        const fix = inp.parentElement.querySelector('.hw-fix');
        if (fix) fix.textContent = oks[k] ? '' : slots[k].answers[0];
      });
      if (!replay) {
        const prev = hwRec(set, sec)[i];
        hwRec(set, sec)[i] = { v: vals, ok: allOk, first: prev ? prev.first : allOk };
        hwSave();
        logActivity('homework', allOk);
      }
      const wrongVerbs = [...new Set(slots.filter((_, k) => !oks[k]).map((sl) => sl.inf).filter(Boolean))];
      let full = '';
      if (sec.kind !== 'table') { let g = 0; full = item.parts.map((p) => typeof p === 'string' ? p : p.a[0] + (g++, '')).join(''); }
      const fb = s.querySelector('.x-fb');
      fb.innerHTML = `<div class="feedback ${allOk ? 'ok' : 'no'}"><div class="fb-title">${allOk ? 'Correct' : `${oks.filter((x) => !x).length} to fix`}</div>
        ${full ? `<div class="fb-ans he">${escapeHtml(full)} ${speakBtn(full)}</div>` : ''}
        ${item.en && sec.kind !== 'table' ? `<div class="muted">${escapeHtml(item.en)}</div>` : ''}
        ${item.tip || item.note ? `<p class="small" style="margin:8px 0 0">${bidi(item.tip || item.note)}</p>` : ''}
        ${!allOk ? `<p class="small muted" style="margin:8px 0 0">The right form is under each red box. ${wrongVerbs.length ? 'Full table: ' + wrongVerbs.map((v) => `<a href="#" data-lookup="${escapeHtml(v)}" data-exact="1" class="he">${escapeHtml(v)}</a>`).join(', ') : ''}</p>` : ''}
        </div>
        <div class="btn-row2" style="margin-top:12px">${!allOk ? `<button class="btn ghost" id="hwRetry">Fix and check</button>` : ''}<button class="btn" id="hwNext">${i + 1 < items.length ? 'Next' : 'Finish page'}</button></div>`;
      el('hwNext').onclick = () => {
        if (i + 1 < items.length) { i++; draw(); return; }
        const nextSec = set.sections[set.sections.indexOf(sec) + 1];
        hwSectionDone(set, sec, nextSec);
      };
      if (el('hwRetry')) el('hwRetry').onclick = () => { const bad = ins.find((x) => x.classList.contains('no')); if (bad) { bad.select(); bad.focus(); } };
      if (!replay) revealIntoView(fb, '#hwNext');
    }
  };
  draw();
}

function hwSectionDone(set, sec, nextSec) {
  const r = hwRec(set, sec); const n = hwItems(sec).length; const right = hwItems(sec).filter((_, i) => r[i] && r[i].first).length;
  const s = el('unitSheet');
  s.innerHTML = `<div class="sheet-inner"><div class="panel" style="text-align:center">
    <div class="muted small">Page ${sec.page} · ${escapeHtml(sec.title)}</div>
    <div class="score-big">${right}/${n}</div><p class="muted">right first time</p>
    <div class="btn-row2">${right < n ? `<button class="btn ghost" id="hwRedo">Redo mistakes</button>` : ''}${nextSec ? `<button class="btn" id="hwNextSec">Next: p. ${nextSec.page}</button>` : `<button class="btn" id="hwAll">My answers</button>`}</div>
    <button class="btn ghost wide" id="hwList" style="margin-top:8px;background:none">Back to homework</button></div></div>`;
  s.scrollTop = 0;
  if (el('hwRedo')) el('hwRedo').onclick = () => {
    hwItems(sec).forEach((_, i) => { if (r[i] && !r[i].ok) delete r[i]; });
    hwSave();
    const first = hwItems(sec).findIndex((_, i) => !r[i]);
    if (first < 0) { toast('Every answer is already fixed'); return openHwSection(set, sec, 0); }
    openHwSection(set, sec, first);
  };
  if (el('hwNextSec')) el('hwNextSec').onclick = () => openHwSection(set, nextSec, 0);
  if (el('hwAll')) el('hwAll').onclick = () => hwSummary(set);
  el('hwList').onclick = () => openHomework(set.id);
}

// ---------- Answers to copy into the book ----------
function hwAnswerText(set) {
  const out = [];
  set.sections.forEach((sec) => {
    out.push(`עמוד ${sec.page}: ${sec.he}`);
    hwItems(sec).forEach((item, i) => {
      if (sec.kind === 'table') out.push(`${i + 1}. ${HW_P.map(([k]) => k === 'inf' ? item.inf : item.forms[k]).join(', ')}`);
      else out.push(`${i + 1}. ${item.parts.map((p) => typeof p === 'string' ? p : p.a[0]).join('')}`);
    });
    out.push('');
  });
  return out.join('\n').trim();
}
function hwSummary(set) {
  const s = el('unitSheet');
  const c = hwCount(set);
  s.innerHTML = `<div class="sheet-inner">
    <div class="sheet-top"><button class="back-btn" id="hwsBack">‹ Homework</button></div>
    <div class="unit-title-en">My answers</div>
    <p class="muted">${c.right} of ${c.total} right first time${c.done < c.total ? `, ${c.total - c.done} still to do` : ''}. These are the correct answers, ready to copy into your book.</p>
    ${set.sections.map((sec) => {
      const r = (hwState[set.id] || {})[sec.id] || {};
      const rows = hwItems(sec).map((item, i) => {
        const mark = !r[i] ? '<span class="hw-mark todo" title="Not done">·</span>' : r[i].first ? '<span class="hw-mark ok">✓</span>' : '<span class="hw-mark no">✗</span>';
        if (sec.kind === 'table') return `<div class="hw-ans-row">${mark}<div class="hw-ans-text"><div class="muted small">${escapeHtml(item.en)}</div>
          <div class="hw-ans-table he">${HW_P.map(([k, l]) => `<span><em>${l}</em> ${escapeHtml(k === 'inf' ? item.inf : item.forms[k])}</span>`).join('')}</div></div></div>`;
        const full = item.parts.map((p) => typeof p === 'string' ? escapeHtml(p) : `<b>${escapeHtml(p.a[0])}</b>`).join('');
        return `<div class="hw-ans-row">${mark}<div class="hw-ans-text he">${i + 1}. ${full}</div></div>`;
      }).join('');
      return `<div class="panel"><div class="label">p. ${sec.page} · ${escapeHtml(sec.title)}</div>${rows}</div>`;
    }).join('')}
    <button class="btn wide" id="hwCopy">Copy all answers</button>
  </div>`;
  s.hidden = false; s.scrollTop = 0;
  el('hwsBack').onclick = () => openHomework(set.id);
  el('hwCopy').onclick = async () => {
    try { await navigator.clipboard.writeText(hwAnswerText(set)); toast('Copied'); } catch (e) { toast('Copying is blocked here; select the text instead'); }
  };
}

// ---------- Homework card on the Ulpan tab ----------
const _renderUlpanBeforeHw = renderUlpan;
renderUlpan = function () {
  _renderUlpanBeforeHw();
  const set = hwSets()[hwSets().length - 1];
  if (!pack || !set) return;
  const c = hwCount(set);
  const card = document.createElement('div');
  card.className = 'panel hw-card';
  card.innerHTML = `<div class="hw-card-text"><div class="muted small">Homework</div>
      <div class="cc-title">${escapeHtml(set.title)}</div>
      <div class="muted small">${c.done === c.total ? `Done · ${c.right} of ${c.total} right first time` : `${c.done} of ${c.total} done`}</div></div>
    <button class="btn" id="hwOpen">${c.done === 0 ? 'Start' : c.done < c.total ? 'Continue' : 'Answers'}</button>`;
  const v = el('view-ulpan');
  const head = v.querySelector('.panel');
  if (head) head.after(card); else v.prepend(card);
  el('hwOpen').onclick = () => (c.done === c.total ? hwSummary(set) : openHomework(set.id));
};

// Homework answers go into the backup file too.
const _exportExtraBeforeHw = exportExtra;
exportExtra = async function () { return { ...(await _exportExtraBeforeHw()), homework: hwState }; };
const _importExtraBeforeHw = importExtra;
importExtra = async function (x) { const ok = await _importExtraBeforeHw(x); if (x && x.homework) { hwState = x.homework; await hwSave(); } return ok; };

(async () => {
  hwState = await loadJson(HW_KEY, {}) || {};
  if (typeof currentView !== 'undefined' && currentView === 'ulpan' && pack) renderUlpan();
})();
