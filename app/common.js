// 화면들이 함께 쓰는 작은 도구: 서버 요청, 요소 만들기, 알림, 대화상자, 주기적 새로고침
// 사용자가 쓴 글은 항상 textContent로 넣는다(innerHTML 금지 — 남이 쓴 글이 코드로 실행되지 않게).

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  let data = null;
  try { data = await res.json(); } catch { /* 본문 없음 */ }
  if (!res.ok) throw Object.assign(new Error(data?.error || `요청이 실패했어요 (${res.status})`), { status: res.status, data });
  return data;
}

// h('div', {class: 'x', onclick: fn}, '글', child) — 문자열 자식은 텍스트로만 들어간다
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'value') el.value = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const param = (name) => new URLSearchParams(location.search).get(name);

let toastWrap;
export function toast(message, kind = 'info') {
  toastWrap ||= document.body.appendChild(h('div', { class: 'toast-wrap', role: 'status', 'aria-live': 'polite' }));
  const t = h('div', { class: `toast${kind === 'error' ? ' toast--error' : ''}` }, message);
  toastWrap.append(t);
  setTimeout(() => t.remove(), kind === 'error' ? 4500 : 2500);
}

export function showError(err) {
  toast(err?.message || '문제가 생겼어요', 'error');
}

// 대화상자. fields: [{name, label, value, max, multiline, hint, type:'select'|'checks', options:[[value,label]], required}]
// type:'checks'는 여러 개를 고르는 체크 묶음이고 값은 배열이다.
// 돌려주는 값: 확인을 누르면 {값들, _action}, 취소면 null
export function dialog({ title, message, fields = [], ok = '확인', cancel = '취소', danger = false, extra = null }) {
  return new Promise((resolve) => {
    const inputs = {};
    const body = h('div', { class: 'dialog__body' }, h('h2', { class: 'dialog__title' }, title));
    if (message) body.append(...[].concat(message).map((m) => (m instanceof Node ? m : h('p', {}, m))));
    for (const f of fields) {
      const id = `dlg-${f.name}`;
      let input;
      if (f.type === 'checks') {
        const boxes = f.options.map(([v, l]) => h('label', { class: 'check-chip' },
          h('input', { type: 'checkbox', value: v, checked: (f.value || []).includes(v) }), h('span', {}, l)));
        const err = h('div', { class: 'field-error', role: 'alert' });
        for (const b of boxes) b.querySelector('input').addEventListener('change', () => { err.textContent = ''; });
        const set = h('fieldset', { class: 'field checks' }, h('legend', {}, f.label), h('div', { class: 'check-chips' }, boxes), err);
        if (f.hint) set.append(h('div', { class: 'hint' }, f.hint));
        inputs[f.name] = { get value() { return boxes.map((b) => b.querySelector('input')).filter((i) => i.checked).map((i) => i.value); }, required: f.required, err, focus: () => boxes[0]?.querySelector('input').focus() };
        body.append(set);
        continue;
      }
      if (f.type === 'select') {
        input = h('select', { id }, f.options.map(([v, l]) => h('option', { value: v, selected: v === f.value }, l)));
      } else if (f.multiline) {
        input = h('textarea', { id, maxlength: f.max, rows: 3 }, f.value || '');
      } else {
        input = h('input', { id, type: f.type || 'text', value: f.value || '', maxlength: f.max, autocomplete: 'off', placeholder: f.placeholder });
      }
      inputs[f.name] = input;
      const wrap = h('div', { class: 'field' }, h('label', { for: id }, f.label), input);
      if (f.max && f.type !== 'select') wrap.append(counter(input, f.max));
      if (f.hint) wrap.append(h('div', { class: 'hint' }, f.hint));
      body.append(wrap);
    }
    const dlg = h('dialog', {});
    const finish = (action) => {
      if (action) {
        const missing = Object.values(inputs).find((el) => el.required && Array.isArray(el.value) && !el.value.length);
        if (missing) { missing.err.textContent = '하나 이상 골라 주세요'; missing.focus(); return; }
      }
      const values = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value]));
      dlg.close();
      dlg.remove();
      resolve(action ? { ...values, _action: action } : null);
    };
    const actions = h('div', { class: 'dialog__actions' });
    if (extra) actions.append(h('button', { type: 'button', class: `btn left ${extra.danger ? 'btn--danger' : ''}`, onclick: () => finish(extra.action) }, extra.label));
    actions.append(
      h('button', { type: 'button', class: 'btn', onclick: () => finish(null) }, cancel),
      h('button', { type: 'submit', class: `btn ${danger ? 'btn--danger' : 'btn--primary'}` }, ok),
    );
    const form = h('form', { method: 'dialog', onsubmit: (e) => { e.preventDefault(); finish('ok'); } }, body, actions);
    dlg.append(form);
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); finish(null); });
    document.body.append(dlg);
    dlg.showModal();
    const first = Object.values(inputs)[0];
    if (first) { first.focus(); if (first.select) first.select(); }
  });
}

export async function confirmBox(title, message, ok = '확인', danger = true) {
  return Boolean(await dialog({ title, message, ok, danger }));
}

// 글자 수 표시
export function counter(input, max) {
  const c = h('div', { class: 'counter' });
  const update = () => {
    const n = [...input.value].length;
    c.textContent = `${n} / ${max}`;
    c.classList.toggle('is-over', n > max);
  };
  input.addEventListener('input', update);
  update();
  return c;
}

// 주기적 새로고침: 탭이 보이지 않으면 멈추고, 앞 요청이 끝난 뒤 다음 요청을 보낸다
export function poll(fn, ms) {
  let timer = null;
  let running = false;
  const tick = async () => {
    if (document.hidden || running) return schedule();
    running = true;
    try { await fn(); } catch { /* 다음 차례에 다시 */ }
    running = false;
    schedule();
  };
  const schedule = () => { clearTimeout(timer); timer = setTimeout(tick, ms); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  schedule();
  return { now: tick };
}

export function timeAgo(iso) {
  if (!iso) return '';
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return new Date(iso).toLocaleDateString('ko-KR');
}

export const DECISION_LABEL = { adopt: '채택', hold: '보류', drop: '제외' };

// 대상 사용자 — 서버(api/_lib/validate.js AUDIENCES)와 같은 값·순서
export const AUDIENCES = [['admin', '관리자'], ['staff', '스태프'], ['user', '일반사용자'], ['visitor', '방문자']];
export const AUDIENCE_LABEL = Object.fromEntries(AUDIENCES);
export function audienceBadges(list, { prefix = '' } = {}) {
  if (!list || !list.length) return null;
  return h('span', { class: 'aud', 'aria-label': `대상 사용자: ${list.map((a) => AUDIENCE_LABEL[a]).join(', ')}` },
    prefix && h('span', { class: 'aud__prefix' }, prefix),
    list.map((a) => h('span', { class: `badge badge--aud aud-${a}` }, AUDIENCE_LABEL[a])));
}
export const colorClass = (i) => `c${(i % 6) + 1}`;
