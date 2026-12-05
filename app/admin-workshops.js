import { api, h, $, dialog, showError, toast } from './common.js';
import { requireAdmin, adminTopbar } from './admin-common.js';

await requireAdmin();
adminTopbar();

function suggestCode() {
  const d = new Date();
  return `WS-${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

async function load() {
  const { workshops } = await api('/api/admin/workshops');
  const rows = workshops.map((w) => h('tr', {},
    h('td', {}, h('a', { href: `/admin/dashboard.html?w=${encodeURIComponent(w.code)}` }, h('strong', {}, w.title))),
    h('td', {}, h('code', {}, w.code)),
    h('td', {}, w.participants), h('td', {}, w.notes),
    h('td', {}, h('span', { class: `badge ${w.is_open ? 'badge--adopt' : ''}` }, w.is_open ? '받는 중' : '마감')),
    h('td', {}, h('span', { class: `badge ${w.is_public ? 'badge--admin' : ''}` }, w.is_public ? '공개' : '비공개')),
    h('td', { class: 'muted small' }, new Date(w.created_at).toLocaleDateString('ko-KR')),
    h('td', {}, h('div', { class: 'row', style: 'flex-wrap:nowrap' },
      h('a', { class: 'btn btn--sm', href: `/admin/workshop.html?w=${encodeURIComponent(w.code)}` }, '설정'),
      h('a', { class: 'btn btn--sm btn--admin', href: `/admin/dashboard.html?w=${encodeURIComponent(w.code)}` }, '대시보드'))),
  ));
  $('#rows').replaceChildren(...(rows.length ? rows : [h('tr', {}, h('td', { colspan: 8, class: 'muted' }, '아직 워크숍이 없어요. ‘새 워크숍’으로 만들어 주세요.'))]));
}

$('#new').addEventListener('click', async () => {
  const r = await dialog({
    title: '새 워크숍', ok: '만들기',
    fields: [
      { name: 'title', label: '워크숍 이름', max: 40, placeholder: '예: 강원대 심리측정 사전과정 1회차' },
      { name: 'code', label: '참가자 입장 코드', value: suggestCode(), max: 20, hint: '영문·숫자·하이픈 3–20자. 참가자 링크에 들어갑니다.' },
    ],
  });
  if (!r) return;
  try {
    const { workshop } = await api('/api/admin/workshops', { method: 'POST', body: { action: 'create', title: r.title, code: r.code } });
    toast('워크숍을 만들었어요');
    location.href = `/admin/workshop.html?w=${encodeURIComponent(workshop.code)}`;
  } catch (err) { showError(err); }
});

load().catch(showError);
