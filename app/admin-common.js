// 관리자 화면 공통: 로그인 확인과 머리 띠(보라 — 다른 강의 자료의 '진행자 = 보라' 약속)
import { api, h, $ } from './common.js';

export async function requireAdmin() {
  try {
    return await api('/api/admin/session');
  } catch (err) {
    if (err.status === 401) location.replace(`/admin/?next=${encodeURIComponent(location.pathname + location.search)}`);
    throw err;
  }
}

export function adminTopbar({ title = '', sub = '', actions = [] } = {}) {
  const bar = h('header', { class: 'topbar topbar--admin' },
    h('a', { class: 'brand', href: '/admin/workshops.html' }, '기능 캔버스 관리'),
    title && h('div', { style: 'min-width:0' }, h('div', { class: 'topbar__title' }, title), sub && h('div', { class: 'topbar__sub' }, sub)),
    h('div', { class: 'topbar__actions' }, ...actions,
      h('a', { class: 'btn btn--sm btn--ghost', href: '/admin/workshops.html' }, '워크숍'),
      h('a', { class: 'btn btn--sm btn--ghost', href: '/admin/account.html' }, '내 계정'),
      h('button', { class: 'btn btn--sm', type: 'button', onclick: logout }, '로그아웃'),
    ),
  );
  $('#topbar').replaceWith(bar);
  bar.id = 'topbar';
  return bar;
}

export async function logout() {
  try { await api('/api/admin/session', { method: 'DELETE' }); } finally { location.href = '/admin/'; }
}

export function participantLink(code) {
  return `${location.origin}/?w=${encodeURIComponent(code)}`;
}
