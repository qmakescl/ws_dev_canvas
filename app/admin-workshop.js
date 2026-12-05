import { api, h, $, param, dialog, confirmBox, showError, toast, timeAgo } from './common.js';
import { requireAdmin, adminTopbar, participantLink } from './admin-common.js';

await requireAdmin();
const code = (param('w') || '').toUpperCase();
adminTopbar();
let ws = null;

async function update(fields, message) {
  try {
    ws = (await api('/api/admin/workshops', { method: 'POST', body: { action: 'update', code, ...fields } })).workshop;
    render();
    if (message) toast(message);
  } catch (err) { showError(err); load(); }
}

function render() {
  document.title = `기능 캔버스 — ${ws.title} 설정`;
  $('#title').textContent = ws.title;
  $('#dash').href = `/admin/dashboard.html?w=${encodeURIComponent(ws.code)}`;
  $('#link').textContent = participantLink(ws.code);
  $('#is_open').checked = ws.is_open;
  $('#is_public').checked = ws.is_public;
  const ex = ws.example_categories;
  $('#examples').replaceChildren(...ex.map((name, i) => h('li', {},
    h('span', {}, name),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': `${name} 위로`, disabled: i === 0, onclick: () => moveEx(i, -1) }, '▲'),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': `${name} 아래로`, disabled: i === ex.length - 1, onclick: () => moveEx(i, 1) }, '▼'),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': `${name} 이름 바꾸기`, onclick: () => renameEx(i) }, '✎'),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': `${name} 삭제`, onclick: () => update({ example_categories: ex.filter((_, k) => k !== i) }, '예시를 지웠어요') }, '✕'),
  )));
  if (!ex.length) $('#examples').append(h('li', { class: 'muted small' }, '예시가 없어요. 참가자는 직접 대분류를 만들어요.'));
}

function moveEx(i, d) {
  const ex = [...ws.example_categories];
  [ex[i], ex[i + d]] = [ex[i + d], ex[i]];
  update({ example_categories: ex });
}

async function renameEx(i) {
  const r = await dialog({ title: '예시 이름 바꾸기', fields: [{ name: 'name', label: '예시 대분류', value: ws.example_categories[i], max: 20 }] });
  if (r) update({ example_categories: ws.example_categories.map((v, k) => (k === i ? r.name : v)) });
}

async function load() {
  const r = await api(`/api/admin/workshops?code=${encodeURIComponent(code)}`);
  ws = r.workshop;
  render();
  $('#p-count').textContent = `${r.participants.length}명`;
  $('#people').replaceChildren(...r.participants.map((p) => h('tr', {},
    h('td', {}, h('strong', {}, p.nickname)), h('td', { class: 'small' }, p.tagline || h('span', { class: 'muted' }, '—')),
    h('td', {}, p.categories), h('td', {}, p.notes), h('td', { class: 'muted small' }, timeAgo(p.last_seen_at)),
    h('td', {}, h('button', { class: 'btn btn--sm btn--danger', type: 'button', onclick: () => removeParticipant(p) }, '삭제')),
  )));
  if (!r.participants.length) $('#people').append(h('tr', {}, h('td', { colspan: 6, class: 'muted' }, '아직 입장한 참가자가 없어요.')));
}

async function removeParticipant(p) {
  if (!(await confirmBox('참가자 삭제', [`「${p.nickname}」과(와) 그 사람의 대분류 ${p.categories}개·포스트잇 ${p.notes}장을 모두 지웁니다.`, '그 사람의 브라우저는 다시 입장해야 해요.'], '삭제'))) return;
  try {
    await api('/api/admin/workshops', { method: 'POST', body: { action: 'delete_participant', code, participant_id: p.id } });
    toast('삭제했어요');
    load();
  } catch (err) { showError(err); }
}

$('#is_open').addEventListener('change', (e) => update({ is_open: e.target.checked }, e.target.checked ? '작성을 다시 받아요' : '작성을 마감했어요'));
$('#is_public').addEventListener('change', (e) => update({ is_public: e.target.checked }, e.target.checked ? '결과를 공개했어요' : '결과를 비공개로 바꿨어요'));
$('#copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(participantLink(ws.code)); toast('링크를 복사했어요'); } catch { toast('복사하지 못했어요. 링크를 직접 선택해 주세요', 'error'); }
});
$('#ex-add').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('#ex-name').value.trim();
  if (!v) return;
  $('#ex-name').value = '';
  update({ example_categories: [...ws.example_categories, v] }, '예시를 추가했어요');
});
$('#rename').addEventListener('click', async () => {
  const r = await dialog({ title: '워크숍 이름 바꾸기', fields: [{ name: 'title', label: '워크숍 이름', value: ws.title, max: 40 }] });
  if (r) update({ title: r.title }, '이름을 바꿨어요');
});
$('#delete').addEventListener('click', async () => {
  const r = await dialog({
    title: '워크숍 삭제', danger: true, ok: '영구 삭제',
    message: [`「${ws.title}」의 모든 자료를 지웁니다. 되돌릴 수 없어요.`],
    fields: [{ name: 'confirm', label: `확인을 위해 워크숍 코드 ${ws.code}를 입력하세요`, max: 20 }],
  });
  if (!r) return;
  try {
    await api(`/api/admin/workshops?code=${encodeURIComponent(code)}&confirm=${encodeURIComponent(r.confirm)}`, { method: 'DELETE' });
    location.href = '/admin/workshops.html';
  } catch (err) { showError(err); }
});

load().catch((err) => { showError(err); if (err.status === 404) setTimeout(() => location.replace('/admin/workshops.html'), 1200); });
