// 관리자 대시보드: 모든 포스트잇을 마인드맵(기본)·칸반·사람별·결론별로 모아 보고, 합치고·빼고·결론(확정·보류·제외)을 단다.
// 마인드맵 노드를 누르면 오른쪽 상세 패널에 그 노드의 내용과 정리 도구가 나온다.
// 정리 동작은 모두 /api/admin/arrange로 보내고, 응답으로 온 새 대시보드 자료로 다시 그린다.
import { api, h, $, param, dialog, confirmBox, toast, showError, poll, colorClass, DECISION_LABEL, AUDIENCES, audienceBadges } from './common.js';
import { requireAdmin, adminTopbar } from './admin-common.js';
import { buildModel, layout, drawMap } from './mindmap.js';

await requireAdmin();
const code = (param('w') || '').toUpperCase();
const enc = encodeURIComponent(code);

let data = null;
let lastJson = '';
let view = 'map';
let selectedNode = { type: 'root' };   // 상세 패널에 보이는 노드 {type:'root'|'column'|'group'|'note', id}
let panelOpen = false;
const collapsed = new Set();           // 마인드맵에서 접은 열 id
let zoom = null;                       // null이면 처음 그릴 때 화면에 맞춘다
const selected = new Set();        // 'note:<id>' | 'group:<id>'
const selectedCols = new Set();    // 열 id
const expanded = new Set();        // 펼친 그룹 id
let dragging = null;               // { kind: 'item'|'col', key }

adminTopbar({ actions: [h('a', { class: 'btn btn--sm', href: `/admin/workshop.html?w=${enc}` }, '설정')] });
$('#csv').href = `/api/admin/export?w=${enc}&format=csv`;
$('#md').href = `/api/admin/export?w=${enc}&format=md`;
$('#spec').href = `/api/admin/export?w=${enc}&format=spec`;

// ---------- 서버 ----------
async function load(force = false) {
  const next = await api(`/api/admin/dashboard?w=${enc}`);
  const json = JSON.stringify(next);
  $('#updated').textContent = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  if (!force && json === lastJson) return;
  if (!force && (document.querySelector('dialog[open]') || dragging)) return; // 편집 중에는 다시 그리지 않음
  apply(next, json);
}

function apply(next, json = JSON.stringify(next)) {
  data = next;
  lastJson = json;
  // 사라진 항목은 선택에서 뺀다
  for (const k of [...selected]) {
    const [t, id] = k.split(':');
    if (t === 'note' ? !data.notes.some((n) => n.id === id && !n.group_id) : !data.groups.some((g) => g.id === id)) selected.delete(k);
  }
  for (const id of [...selectedCols]) if (!data.columns.some((c) => c.id === id)) selectedCols.delete(id);
  render();
}

async function arrange(body, message) {
  try {
    apply(await api('/api/admin/arrange', { method: 'POST', body: { w: code, ...body } }));
    if (message) toast(message);
    return true;
  } catch (err) { showError(err); load(true).catch(() => {}); return false; }
}

async function noteAction(body, message) {
  try {
    apply(await api('/api/admin/notes', { method: 'POST', body: { w: code, ...body } }));
    if (message) toast(message);
  } catch (err) { showError(err); }
}

// ---------- 걸러 보기 ----------
function noteVisible(n) {
  const q = $('#q').value.trim().toLowerCase();
  const who = $('#who').value;
  if (who && n.participant_id !== who) return false;
  const aud = $('#aud').value;
  if (aud && !(n.audiences || []).includes(aud)) return false;
  if (q && ![n.title, n.body, n.nickname, n.category_name].some((s) => (s || '').toLowerCase().includes(q))) return false;
  return true;
}
const filtering = () => Boolean($('#q').value.trim() || $('#who').value || $('#aud').value || $('#loose').checked);

// ---------- 그리기 ----------
function render() {
  const w = data.workshop;
  document.title = `대시보드 — ${w.title}`;
  $('#present-title').textContent = w.title;
  const bar = $('#topbar .topbar__title') || null;
  if (!bar) {
    const t = h('div', { style: 'min-width:0' }, h('div', { class: 'topbar__title' }, w.title), h('div', { class: 'topbar__sub' }, ''));
    $('#topbar .brand').after(t);
  }
  $('#topbar .topbar__title').textContent = w.title;
  $('#topbar .topbar__sub').textContent = `${w.code} · ${w.is_open ? '작성 받는 중' : '작성 마감'} · 결과 ${w.is_public ? '공개' : '비공개'}`;

  renderSummary();
  renderToolbar();
  const memo = $('#memo');
  if (document.activeElement !== memo && memo.dataset.dirty !== '1') memo.value = w.conclusion_memo;
  $('#memo-state').textContent = w.conclusion_memo ? '' : '(비어 있음)';

  const box = $('#view');
  const scroll = box.querySelector('.board')?.scrollLeft || 0;
  const mapWrap = box.querySelector('.map-wrap');
  const mapScroll = mapWrap ? [mapWrap.scrollLeft, mapWrap.scrollTop] : null;
  box.replaceChildren(view === 'map' ? renderMap() : view === 'people' ? renderPeople() : view === 'decisions' ? renderDecisions() : renderBoard());
  const board = box.querySelector('.board');
  if (board) board.scrollLeft = scroll;
  const wrap = box.querySelector('.map-wrap');
  if (wrap && mapScroll) [wrap.scrollLeft, wrap.scrollTop] = mapScroll;
  renderDetail();
}

// ----- 마인드맵(기본) -----
let lastLayout = null;
function fitZoom(L, wrap) {
  const w = wrap.clientWidth - 8;
  const hgt = wrap.clientHeight - 8;
  return Math.max(0.35, Math.min(1.25, w / L.W, hgt / L.H));
}

function applyZoom() {
  const stage = $('.map-stage');
  if (!stage || !lastLayout) return;
  stage.style.width = `${lastLayout.W * zoom}px`;
  stage.style.height = `${lastLayout.H * zoom}px`;
  stage.firstChild.style.transform = `scale(${zoom})`;
  $('#zoom-label').textContent = `${Math.round(zoom * 100)}%`;
}

function renderMap() {
  const model = buildModel(data, { noteVisible, confirmedOnly: $('#adopted-only').checked, collapsed });
  if (!model.cols.length) {
    return h('div', { class: 'panel muted' }, $('#adopted-only').checked
      ? '아직 확정한 소분류가 없어요. 노드를 눌러 오른쪽 패널에서 「확정」을 고르세요.'
      : data.columns.length ? '조건에 맞는 포스트잇이 없어요.' : '아직 참가자가 만든 대분류가 없어요.');
  }
  const L = layout(model);
  lastLayout = L;
  const canvas = drawMap(model, L, {
    select: (node) => selectNode(node),
    isSelected: (node) => panelOpen && selectedNode.type === node.type && selectedNode.id === node.id,
    toggle: (id) => { collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id); render(); },
    leafDraggable: (el, leaf) => makeDraggable(el, `${leaf.type}:${leaf.id}`),
    colDraggable: (el, col) => mapColumnDraggable(el, col),
  });
  const stage = h('div', { class: 'map-stage' }, canvas);
  if (zoom !== null) {   // 다시 그릴 때 배율·스크롤이 튀지 않도록 바로 크기를 잡는다
    stage.style.width = `${L.W * zoom}px`;
    stage.style.height = `${L.H * zoom}px`;
    canvas.style.transform = `scale(${zoom})`;
  }
  const wrap = h('div', { class: 'map-wrap', tabindex: '0', 'aria-label': '기능 마인드맵' }, stage);
  const tools = h('div', { class: 'map-tools' },
    h('button', { type: 'button', class: 'btn btn--sm', 'aria-label': '축소', onclick: () => { zoom = Math.max(0.3, zoom - 0.1); applyZoom(); } }, '−'),
    h('span', { id: 'zoom-label', class: 'small', style: 'min-width:3.2em;text-align:center' }),
    h('button', { type: 'button', class: 'btn btn--sm', 'aria-label': '확대', onclick: () => { zoom = Math.min(2, zoom + 0.1); applyZoom(); } }, '+'),
    h('button', { type: 'button', class: 'btn btn--sm', onclick: () => { zoom = fitZoom(L, wrap); applyZoom(); } }, '화면에 맞춤'),
    h('button', { type: 'button', class: 'btn btn--sm ctl', onclick: () => { const all = collapsed.size === 0; collapsed.clear(); if (all) data.columns.forEach((c) => collapsed.add(c.id)); render(); } },
      collapsed.size ? '모두 펼치기' : '모두 접기'),
    h('span', { class: 'map-legend small muted' }, '✓ 확정 · ‖ 보류 · ✕ 제외 · ⚙관리자 ✦스태프 ●일반사용자 ○방문자 · ×N 묶인 포스트잇 수'),
  );
  const el = h('div', { class: 'map' }, tools, wrap);
  // 화면에 붙은 뒤 크기를 재서 첫 배율을 정한다
  requestAnimationFrame(() => { if (zoom === null) zoom = fitZoom(L, wrap); applyZoom(); });
  return el;
}

function mapColumnDraggable(el, col) {
  el.setAttribute('draggable', 'true');
  el.addEventListener('dragstart', (e) => { dragging = { kind: 'col', id: col.id }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', col.id); });
  el.addEventListener('dragend', () => { dragging = null; clearDrop(); });
  el.addEventListener('dragover', (e) => { if (dragging?.kind === 'col' && dragging.id !== col.id) { e.preventDefault(); el.classList.add('is-drop'); } });
  el.addEventListener('dragleave', () => el.classList.remove('is-drop'));
  el.addEventListener('drop', (e) => {
    if (dragging?.kind !== 'col' || dragging.id === col.id) return;
    e.preventDefault();
    const src = dragging.id;
    dragging = null;
    clearDrop();
    arrange({ action: 'merge_columns', column_ids: [col.id, src] }, `「${col.name}」 대분류로 합쳤어요`);
  });
}

// ----- 상세 패널 -----
function setPanel(open) {
  if (panelOpen !== open) zoom = null;   // 패널이 열리고 닫히면 지도 폭이 바뀌므로 다시 맞춘다
  panelOpen = open;
}

function selectNode(node) {
  selectedNode = node;
  setPanel(true);
  render();
}

function unitOf(node) {
  if (node.type === 'group') {
    const g = data.groups.find((x) => x.id === node.id);
    return g && { type: 'group', id: g.id, label: g.label, decision: g.decision, audiences: g.audiences, notes: g.notes, column_id: g.column_id, group: g };
  }
  if (node.type === 'note') {
    const n = data.notes.find((x) => x.id === node.id);
    if (!n) return null;
    if (n.group_id) return unitOf({ type: 'group', id: n.group_id });
    return { type: 'note', id: n.id, label: n.title, decision: n.decision, audiences: n.audiences, notes: [n], column_id: n.column_id };
  }
  return null;
}

function unitsOfColumn(colId) {
  return [
    ...data.groups.filter((g) => g.column_id === colId).map((g) => unitOf({ type: 'group', id: g.id })),
    ...data.notes.filter((n) => !n.group_id && n.column_id === colId).map((n) => unitOf({ type: 'note', id: n.id })),
  ];
}

function decisionButtons(u) {
  const set = (d) => noteAction({ action: 'decision', type: u.type, id: u.id, decision: d }, d ? `「${u.label}」 ${DECISION_LABEL[d]}` : '결론을 지웠어요');
  return h('div', { class: 'decide', role: 'group', 'aria-label': `${u.label} 결론` },
    ...[['adopt', '✓ 확정'], ['hold', '‖ 보류'], ['drop', '✕ 제외'], [null, '미정']].map(([d, l]) => h('button', {
      type: 'button', class: `decide__btn${d ? ` decide__btn--${d}` : ''}`, 'aria-pressed': String((u.decision || null) === d), onclick: () => set(d),
    }, l)));
}

function renderDetail() {
  const panel = $('#detail');
  panel.hidden = !(panelOpen && view === 'map');
  document.body.classList.toggle('has-detail', !panel.hidden);
  document.body.classList.toggle('view-map', view === 'map');
  if (panel.hidden) return;
  const top = document.body.classList.contains('present') ? 0 : $('#topbar').getBoundingClientRect().height;
  panel.style.top = `${top}px`;
  let body;
  if (selectedNode.type === 'column') {
    const col = data.columns.find((c) => c.id === selectedNode.id);
    body = col ? detailColumn(col) : null;
  } else if (selectedNode.type === 'group' || selectedNode.type === 'note') {
    const u = unitOf(selectedNode);
    if (u && u.type !== selectedNode.type) selectedNode = { type: u.type, id: u.id }; // 합쳐져 그룹이 된 경우
    body = u ? detailUnit(u) : null;
  }
  if (!body) { selectedNode = { type: 'root' }; body = detailRoot(); }
  panel.replaceChildren(
    h('div', { class: 'detail__head' },
      h('span', { class: 'muted small' }, { root: '워크숍', column: '대분류', group: '소분류 · 그룹', note: '소분류' }[selectedNode.type]),
      h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': '상세 닫기', onclick: () => { setPanel(false); render(); } }, '✕')),
    body);
}

function detailRoot() {
  const units = data.columns.flatMap((c) => unitsOfColumn(c.id));
  const n = (d) => units.filter((u) => (u.decision || null) === d).length;
  return h('div', { class: 'detail__body' },
    h('h2', {}, data.workshop.title),
    h('p', { class: 'muted small' }, `참가자 ${data.summary.participants}명 · 포스트잇 ${data.summary.notes}장 · 대분류 ${data.columns.length}개 · 소분류 ${units.length}개`),
    h('div', { class: 'detail__stats' },
      h('span', { class: 'badge badge--adopt' }, `확정 ${n('adopt')}`), h('span', { class: 'badge badge--hold' }, `보류 ${n('hold')}`),
      h('span', { class: 'badge badge--drop', style: 'text-decoration:none' }, `제외 ${n('drop')}`), h('span', { class: 'badge' }, `미정 ${n(null)}`)),
    h('p', { class: 'small' }, '대분류나 소분류 노드를 누르면 여기에서 내용을 보고 확정·보류·제외를 정할 수 있어요. 노드를 다른 노드 위로 끌어 놓으면 합쳐집니다.'),
    data.workshop.conclusion_memo && h('div', { class: 'detail__memo' }, h('strong', {}, '결론 메모'), h('p', {}, data.workshop.conclusion_memo)),
    h('a', { class: 'btn btn--admin btn--block ctl', href: `/api/admin/export?w=${enc}&format=spec` }, `확정한 기능 구성 내려받기 (.md · ${n('adopt')}개)`),
    h('p', { class: 'hint ctl' }, 'PRD를 만들 때 이 파일을 작업 폴더에 넣고 "기능구성 파일을 반영해서 PRD 만들어 줘"라고 요청하세요.'));
}

function detailColumn(col) {
  const index = data.columns.indexOf(col);
  const units = unitsOfColumn(col.id).sort((a, b) => b.notes.length - a.notes.length);
  const others = data.columns.filter((c) => c.id !== col.id);
  const undecided = units.filter((u) => !u.decision);
  return h('div', { class: `detail__body ${colorClass(index)}` },
    h('div', { class: 'row', style: 'flex-wrap:nowrap' }, h('span', { class: 'cat__dot' }), h('h2', { style: 'margin:0; flex:1' }, col.name),
      h('button', { type: 'button', class: 'btn btn--sm ctl', onclick: () => renameColumn(col) }, '이름 바꾸기')),
    audienceBadges(col.audiences, { prefix: '대상 사용자' }),
    h('p', { class: 'muted small' }, `소분류 ${units.length}개 · 포스트잇 ${data.notes.filter((n) => n.column_id === col.id).length}장`),
    h('h3', {}, '소분류'),
    h('ul', { class: 'detail__list' }, units.map((u) => h('li', {},
      h('button', { type: 'button', class: 'linklike', onclick: () => selectNode({ type: u.type, id: u.id }) }, u.label),
      u.notes.length > 1 && h('span', { class: 'badge badge--count' }, u.notes.length),
      u.decision && h('span', { class: `badge badge--${u.decision}` }, DECISION_LABEL[u.decision])))),
    undecided.length ? h('button', { type: 'button', class: 'btn btn--sm', onclick: async () => {
      if (!(await confirmBox('미정 소분류 모두 확정', [`「${col.name}」의 미정 소분류 ${undecided.length}개를 모두 확정할까요?`], '모두 확정', false))) return;
      for (const u of undecided) await noteAction({ action: 'decision', type: u.type, id: u.id, decision: 'adopt' });
      toast(`${undecided.length}개를 확정했어요`);
    } }, `미정 ${undecided.length}개 모두 확정`) : null,
    h('h3', { class: 'ctl' }, '참가자가 쓴 대분류'),
    h('div', { class: 'col__members ctl' }, col.categories.map((c) => h('button', {
      type: 'button', class: `member${c.pinned ? ' is-pinned' : ''}`, onclick: () => categoryMenu(c, col, others),
    }, c.name, h('span', { class: 'nick muted' }, ` · ${c.nickname}`)))),
    others.length ? h('div', { class: 'ctl', style: 'margin-top:14px' },
      h('label', { for: 'merge-col' }, '다른 대분류를 이 대분류로 합치기'),
      h('div', { class: 'row', style: 'flex-wrap:nowrap' },
        h('select', { id: 'merge-col' }, h('option', { value: '' }, '— 고르기 —'), others.map((o) => h('option', { value: o.id }, o.name))),
        h('button', { type: 'button', class: 'btn btn--sm', onclick: () => {
          const to = $('#merge-col').value;
          if (to) arrange({ action: 'merge_columns', column_ids: [col.id, to] }, '대분류를 합쳤어요');
        } }, '합치기'))) : null,
    h('div', { class: 'row ctl', style: 'margin-top:14px' },
      h('button', { type: 'button', class: 'btn btn--sm', disabled: index === 0, onclick: () => arrange({ action: 'move_column', column_id: col.id, dir: 'left' }) }, '◀ 순서 앞으로'),
      h('button', { type: 'button', class: 'btn btn--sm', disabled: index === data.columns.length - 1, onclick: () => arrange({ action: 'move_column', column_id: col.id, dir: 'right' }) }, '순서 뒤로 ▶')));
}

function detailUnit(u) {
  const col = data.columns.find((c) => c.id === u.column_id);
  const index = data.columns.indexOf(col);
  const people = new Set(u.notes.map((n) => n.participant_id)).size;
  const others = data.columns.map((c) => ({ c, units: unitsOfColumn(c.id).filter((x) => !(x.type === u.type && x.id === u.id)) })).filter((x) => x.units.length);
  return h('div', { class: `detail__body ${colorClass(Math.max(index, 0))}` },
    col && h('button', { type: 'button', class: 'linklike small', onclick: () => selectNode({ type: 'column', id: col.id }) }, `← ${col.name}`),
    h('div', { class: 'row', style: 'flex-wrap:nowrap; align-items:flex-start' }, h('h2', { style: 'margin:4px 0 0; flex:1' }, u.label),
      u.type === 'group' && h('button', { type: 'button', class: 'btn btn--sm ctl', onclick: () => renameGroup(u.group) }, '이름 바꾸기')),
    h('p', { class: 'muted small' }, `${people}명 · 포스트잇 ${u.notes.length}장${u.type === 'group' ? ' (그룹)' : ''}`),
    audienceBadges(u.audiences, { prefix: '대상 사용자' }),
    h('h3', {}, '결론'),
    decisionButtons(u),
    h('h3', {}, u.notes.length > 1 ? '묶인 포스트잇' : '포스트잇'),
    h('div', { class: 'detail__notes' }, u.notes.map((n) => h('article', { class: `note detail__note${n.is_hidden ? ' is-hidden' : ''}` },
      h('div', { class: 'note__title' }, n.title),
      n.body && h('div', { class: 'note__body' }, n.body),
      h('div', { class: 'note__meta' }, h('span', { class: 'nick' }, n.nickname), h('span', { class: 'nick' }, '·'), h('span', {}, n.category_name),
        audienceBadges(n.audiences), n.edited && h('span', { class: 'badge badge--edited' }, '수정됨'), n.is_hidden && h('span', { class: 'badge' }, '숨김')),
      h('div', { class: 'row ctl', style: 'margin-top:6px' },
        u.type === 'group' && h('button', { type: 'button', class: 'mini', onclick: () => arrange({ action: 'remove_from_group', note_id: n.id }, '그룹에서 뺐어요') }, '그룹에서 빼기'),
        h('button', { type: 'button', class: 'mini', onclick: () => noteAction({ action: 'hide', note_id: n.id, hidden: !n.is_hidden }) }, n.is_hidden ? '보이기' : '숨기기'))))),
    others.length ? h('div', { class: 'ctl', style: 'margin-top:14px' },
      h('label', { for: 'merge-unit' }, '같은 기능인 다른 소분류를 여기로 합치기'),
      h('div', { class: 'row', style: 'flex-wrap:nowrap' },
        h('select', { id: 'merge-unit' }, h('option', { value: '' }, '— 고르기 —'),
          others.map(({ c, units }) => h('optgroup', { label: c.name }, units.map((x) => h('option', { value: `${x.type}:${x.id}` }, `${x.label}${x.notes.length > 1 ? ` (×${x.notes.length})` : ''}`))))),
        h('button', { type: 'button', class: 'btn btn--sm', onclick: () => {
          const v = $('#merge-unit').value;
          if (!v) return;
          const [type, id] = v.split(':');
          arrange({ action: 'merge_notes', items: [{ type: u.type, id: u.id }, { type, id }], label: u.label }, '합쳤어요');
        } }, '합치기'))) : null,
    u.type === 'group' && h('button', { type: 'button', class: 'btn btn--sm btn--danger ctl', style: 'margin-top:14px', onclick: () => dissolveGroup(u.group) }, '그룹 풀기'));
}

function renderSummary() {
  const s = data.summary;
  const k = (n, label) => h('div', { class: 'kpi' }, h('b', {}, n), h('span', {}, label));
  $('#kpis').replaceChildren(k(s.participants, '참가자'), k(s.notes, '포스트잇'), k(s.columns, '대분류(열)'), k(s.groups, '그룹'), k(s.loose, '묶지 않은 낱장'), k(s.hidden, '숨김'));
  const counts = data.columns.map((c, i) => ({ c, i, n: data.notes.filter((x) => x.column_id === c.id).length }));
  const max = Math.max(1, ...counts.map((x) => x.n));
  $('#bars').replaceChildren(...counts.flatMap(({ c, i, n }) => [
    h('span', {}, c.name),
    h('span', { class: colorClass(i) }, h('i', { style: `width:${(n / max) * 100}%` })),
    h('span', { class: 'muted' }, `${n}장`),
  ]));
}

function renderToolbar() {
  const who = $('#who');
  const cur = who.value;
  who.replaceChildren(h('option', { value: '' }, '모든 참가자'), ...data.participants.map((p) => h('option', { value: p.id, selected: p.id === cur }, p.nickname)));
  for (const b of document.querySelectorAll('.seg button')) b.setAttribute('aria-pressed', String(b.dataset.view === view));
  const cols = selectedCols.size;
  const items = selected.size;
  const merge = $('#merge');
  if (cols && items) { merge.disabled = true; merge.textContent = '합치기'; $('#sel-info').textContent = '열과 포스트잇을 함께 고를 수는 없어요'; }
  else if (cols) { merge.disabled = cols < 2; merge.textContent = `열 합치기 (${cols})`; $('#sel-info').textContent = cols < 2 ? '열을 하나 더 고르세요' : ''; }
  else if (items) { merge.disabled = items < 2; merge.textContent = `포스트잇 합치기 (${items})`; $('#sel-info').textContent = items < 2 ? '하나 더 고르세요' : ''; }
  else { merge.disabled = true; merge.textContent = '합치기'; $('#sel-info').textContent = ''; }
  $('#clear').hidden = !(cols || items) || view === 'map';
  for (const el of document.querySelectorAll('.only-board')) el.hidden = view === 'map';
  for (const el of document.querySelectorAll('.only-map')) el.hidden = view !== 'map';
  const adopted = data.groups.filter((g) => g.decision === 'adopt').length + data.notes.filter((n) => !n.group_id && n.decision === 'adopt' && !n.is_hidden).length;
  $('#spec').textContent = `기능 구성 .md (확정 ${adopted})`;
  const undo = $('#undo');
  undo.disabled = !data.can_undo;
  undo.title = data.can_undo ? `되돌리기: ${data.undo_label}` : '되돌릴 동작이 없어요';
  undo.textContent = data.can_undo ? `↶ 되돌리기 (${data.undo_label})` : '↶ 되돌리기';
}

// ----- 대분류별(기본) -----
function renderBoard() {
  if (!data.columns.length) return h('div', { class: 'panel muted' }, '아직 참가자가 만든 대분류가 없어요. 참가자가 대분류를 만들면 여기에 열로 나타납니다.');
  const board = h('div', { class: 'board' });
  data.columns.forEach((col, i) => {
    const groups = data.groups.filter((g) => g.column_id === col.id)
      .map((g) => ({ g, notes: g.notes.filter(noteVisible) }))
      .filter((x) => x.notes.length || !filtering())
      .sort((a, b) => b.g.notes.length - a.g.notes.length);
    const loose = data.notes.filter((n) => !n.group_id && n.column_id === col.id && noteVisible(n));
    const showLoose = !$('#loose').checked;
    const cards = [
      ...(showLoose ? groups.map(({ g }) => groupCard(g)) : []),
      ...loose.map((n) => noteCard(n)),
    ];
    if (filtering() && !cards.length) return;
    board.append(columnEl(col, i, cards));
  });
  if (!board.children.length) return h('div', { class: 'panel muted' }, '조건에 맞는 포스트잇이 없어요.');
  return board;
}

function columnEl(col, index, cards) {
  const count = data.notes.filter((n) => n.column_id === col.id).length;
  const others = data.columns.filter((c) => c.id !== col.id);
  const head = h('div', { class: 'col__head', draggable: 'true' },
    h('div', { class: 'col__title' },
      h('input', { type: 'checkbox', class: 'ctl', 'aria-label': `${col.name} 열 선택`, checked: selectedCols.has(col.id), style: 'width:18px;height:18px;accent-color:var(--admin)',
        onchange: (e) => { e.target.checked ? selectedCols.add(col.id) : selectedCols.delete(col.id); render(); } }),
      h('button', { class: 'col__name', type: 'button', title: '열 이름 바꾸기', onclick: () => renameColumn(col) }, col.name),
      h('span', { class: 'badge badge--count' }, count),
      h('button', { class: 'icon-btn ctl', type: 'button', 'aria-label': '왼쪽으로', disabled: index === 0, onclick: () => arrange({ action: 'move_column', column_id: col.id, dir: 'left' }) }, '◀'),
      h('button', { class: 'icon-btn ctl', type: 'button', 'aria-label': '오른쪽으로', disabled: index === data.columns.length - 1, onclick: () => arrange({ action: 'move_column', column_id: col.id, dir: 'right' }) }, '▶'),
    ),
    col.audiences.length ? h('div', { class: 'col__aud' }, audienceBadges(col.audiences)) : null,
    h('div', { class: 'col__members ctl', 'aria-label': '이 열에 모인 참가자 대분류' },
      h('span', { class: 'muted small' }, '←'),
      col.categories.map((c) => h('button', {
        type: 'button', class: `member${c.pinned ? ' is-pinned' : ''}`, title: `${c.nickname}의 대분류${c.pinned ? ' · 손으로 옮김' : ''}${c.edited ? ' · 옮긴 뒤 이름이 바뀜' : ''}`,
        onclick: () => categoryMenu(c, col, others),
      }, c.name, h('span', { class: 'nick muted' }, ` · ${c.nickname}`), c.edited ? ' ✎' : '')),
    ),
  );
  // 열 머리를 다른 열 머리 위로 끌어 놓으면 합치기
  head.addEventListener('dragstart', (e) => { dragging = { kind: 'col', id: col.id }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', col.id); });
  head.addEventListener('dragend', () => { dragging = null; clearDrop(); });
  const el = h('section', { class: `col ${colorClass(index)}${selectedCols.has(col.id) ? ' is-selected' : ''}`, 'aria-label': col.name },
    head, h('div', { class: 'col__body' }, cards.length ? cards : h('p', { class: 'muted small', style: 'margin:0' }, '포스트잇 없음')));
  el.addEventListener('dragover', (e) => { if (dragging?.kind === 'col' && dragging.id !== col.id) { e.preventDefault(); el.classList.add('is-drop'); } });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('is-drop'); });
  el.addEventListener('drop', (e) => {
    if (dragging?.kind !== 'col' || dragging.id === col.id) return;
    e.preventDefault();
    const src = dragging.id;
    dragging = null;
    clearDrop();
    arrange({ action: 'merge_columns', column_ids: [col.id, src] }, `「${col.name}」 열로 합쳤어요`);
  });
  return el;
}

function clearDrop() { for (const x of document.querySelectorAll('.is-drop')) x.classList.remove('is-drop'); }

function decisionSelect(type, id, value, disabled = false) {
  return h('select', { class: 'ctl', 'aria-label': '결론', disabled, onchange: (e) => noteAction({ action: 'decision', type, id, decision: e.target.value || null }) },
    h('option', { value: '' }, '결론 —'),
    ...Object.entries(DECISION_LABEL).map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
}

function makeDraggable(el, key) {
  el.setAttribute('draggable', 'true');
  el.addEventListener('dragstart', (e) => { dragging = { kind: 'item', key }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', key); e.stopPropagation(); });
  el.addEventListener('dragend', () => { dragging = null; clearDrop(); });
  el.addEventListener('dragover', (e) => { if (dragging?.kind === 'item' && dragging.key !== key) { e.preventDefault(); e.stopPropagation(); el.classList.add('is-drop'); } });
  el.addEventListener('dragleave', () => el.classList.remove('is-drop'));
  el.addEventListener('drop', (e) => {
    if (dragging?.kind !== 'item' || dragging.key === key) return;
    e.preventDefault();
    e.stopPropagation();
    const src = dragging.key;
    dragging = null;
    clearDrop();
    const toItem = (k) => { const [type, id] = k.split(':'); return { type, id }; };
    arrange({ action: 'merge_notes', items: [toItem(key), toItem(src)] }, '합쳤어요');
  });
}

function selectBox(key, label) {
  return h('input', { type: 'checkbox', class: 'card__check ctl', 'aria-label': `${label} 선택`, checked: selected.has(key),
    onchange: (e) => { e.target.checked ? selected.add(key) : selected.delete(key); render(); } });
}

function noteCard(n, { compact = false } = {}) {
  const key = `note:${n.id}`;
  const el = h('article', { class: `card${selected.has(key) ? ' is-selected' : ''}${n.is_hidden ? ' is-hidden' : ''}` },
    !compact && selectBox(key, n.title),
    h('div', { class: 'card__title' }, n.title),
    n.body && h('div', { class: 'card__body' }, n.body),
    h('div', { class: 'card__meta' },
      h('span', { class: 'nick' }, n.nickname), h('span', { class: 'nick' }, '·'), h('span', {}, n.category_name),
      audienceBadges(n.audiences),
      n.is_hidden && h('span', { class: 'badge' }, '숨김'),
      n.decision && h('span', { class: `badge badge--${n.decision}` }, DECISION_LABEL[n.decision])),
    h('div', { class: 'card__tools ctl' },
      decisionSelect('note', n.id, n.decision, Boolean(n.group_id)),
      h('button', { class: 'mini', type: 'button', onclick: () => noteAction({ action: 'hide', note_id: n.id, hidden: !n.is_hidden }, n.is_hidden ? '다시 보이게 했어요' : '숨겼어요') }, n.is_hidden ? '보이기' : '숨기기')),
  );
  if (!compact) makeDraggable(el, key);
  return el;
}

function groupCard(g) {
  const key = `group:${g.id}`;
  const open = expanded.has(g.id);
  const multi = g.column_ids.length > 1;
  const hiddenCount = g.notes.filter((n) => n.is_hidden).length;
  const el = h('article', { class: `card group${selected.has(key) ? ' is-selected' : ''}` },
    selectBox(key, g.label),
    h('div', { class: 'row', style: 'gap:6px; flex-wrap:nowrap; align-items:flex-start' },
      h('button', { class: 'group__label', type: 'button', title: '대표 이름 바꾸기', onclick: () => renameGroup(g) }, g.label),
      h('span', { class: 'spacer' }),
      h('span', { class: 'badge badge--count', title: '묶인 포스트잇 수' }, g.notes.length)),
    h('div', { class: 'card__meta' },
      h('span', {}, `${new Set(g.notes.map((n) => n.participant_id)).size}명`),
      audienceBadges(g.audiences),
      g.notes.some((n) => n.edited) && h('span', { class: 'badge badge--edited' }, '묶은 뒤 수정됨'),
      hiddenCount ? h('span', { class: 'badge' }, `숨김 ${hiddenCount}`) : null,
      g.decision && h('span', { class: `badge badge--${g.decision}` }, DECISION_LABEL[g.decision])),
    h('div', { class: 'card__tools ctl' },
      decisionSelect('group', g.id, g.decision),
      h('button', { class: 'mini', type: 'button', 'aria-expanded': String(open), onclick: () => { open ? expanded.delete(g.id) : expanded.add(g.id); render(); } }, open ? '접기' : '펼치기'),
      multi && h('select', { 'aria-label': '그룹을 놓을 열', onchange: (e) => arrange({ action: 'set_group_column', group_id: g.id, column_id: e.target.value }, '그룹을 옮겼어요') },
        ...g.column_ids.map((cid) => h('option', { value: cid, selected: cid === g.column_id }, `열: ${data.columns.find((c) => c.id === cid)?.name || '?'}`))),
      h('button', { class: 'mini', type: 'button', onclick: () => dissolveGroup(g) }, '풀기')),
    open && h('div', { class: 'group__list' }, g.notes.map((n) => h('div', { class: `member-note${n.is_hidden ? ' is-hidden' : ''}` },
      h('div', { class: 'member-note__row' },
        h('div', {},
          h('strong', {}, n.title), n.body && h('div', { class: 'card__body' }, n.body),
          h('div', { class: 'card__meta' }, h('span', { class: 'nick' }, `${n.nickname} ·`), h('span', {}, n.category_name), audienceBadges(n.audiences),
            n.edited && h('span', { class: 'badge badge--edited' }, '수정됨'), n.is_hidden && h('span', { class: 'badge' }, '숨김'))),
        h('div', { class: 'ctl', style: 'display:grid; gap:4px' },
          h('button', { class: 'mini', type: 'button', onclick: () => arrange({ action: 'remove_from_group', note_id: n.id }, '그룹에서 뺐어요') }, '빼기'),
          h('button', { class: 'mini', type: 'button', onclick: () => noteAction({ action: 'hide', note_id: n.id, hidden: !n.is_hidden }) }, n.is_hidden ? '보이기' : '숨기기')),
      )))),
  );
  makeDraggable(el, key);
  return el;
}

// ----- 사람별 -----
function renderPeople() {
  const people = data.participants.filter((p) => !$('#who').value || p.id === $('#who').value);
  if (!people.length) return h('div', { class: 'panel muted' }, '참가자가 없어요.');
  return h('div', { class: 'stack' }, people.map((p) => {
    const notes = data.notes.filter((n) => n.participant_id === p.id && noteVisible(n));
    return h('section', { class: 'person' },
      h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, p.nickname), p.tagline && h('span', { class: 'muted' }, `— ${p.tagline}`),
        h('span', { class: 'spacer' }), h('span', { class: 'muted small' }, `대분류 ${p.categories.length} · 포스트잇 ${notes.length}`)),
      h('div', { class: 'person__cats' }, p.categories.map((c) => {
        const ci = data.columns.findIndex((x) => x.id === c.column_id);
        const cn = notes.filter((n) => n.category_id === c.id);
        return h('div', { class: `person__cat ${colorClass(Math.max(ci, 0))}` },
          h('h3', {}, c.name, h('span', { class: 'muted small' }, `→ 열 ${data.columns[ci]?.name || '?'}`)),
          audienceBadges(c.audiences),
          cn.map((n) => {
            const card = noteCard(n, { compact: true });
            if (n.group_id) card.querySelector('.card__meta').append(h('span', { class: 'badge badge--admin' }, `그룹: ${data.groups.find((g) => g.id === n.group_id)?.label}`));
            return card;
          }),
          !cn.length && h('p', { class: 'muted small' }, '없음'));
      })));
  }));
}

// ----- 결론별 -----
function renderDecisions() {
  const units = [
    ...data.groups.filter((g) => !$('#aud').value || g.audiences.includes($('#aud').value)).map((g) => ({ type: 'group', id: g.id, label: g.label, count: g.notes.length, decision: g.decision, column_id: g.column_id, audiences: g.audiences })),
    ...data.notes.filter((n) => !n.group_id && !n.is_hidden && noteVisible(n)).map((n) => ({ type: 'note', id: n.id, label: n.title, count: 1, decision: n.decision, column_id: n.column_id, nickname: n.nickname, audiences: n.audiences })),
  ];
  const lanes = [['adopt', '확정'], ['hold', '보류'], ['drop', '제외'], [null, '미정']];
  return h('div', { class: 'lanes' }, lanes.map(([d, label]) => {
    const list = units.filter((u) => (u.decision || null) === d).sort((a, b) => b.count - a.count);
    return h('section', { class: 'lane' },
      h('h2', {}, d ? h('span', { class: `badge badge--${d}` }, label) : label, h('span', { class: 'muted small' }, `${list.length}`)),
      list.map((u) => {
        const ci = data.columns.findIndex((c) => c.id === u.column_id);
        return h('article', { class: `card ${colorClass(Math.max(ci, 0))}` },
          h('div', { class: 'row', style: 'flex-wrap:nowrap' }, h('div', { class: 'card__title', style: 'flex:1' }, u.label), u.count > 1 && h('span', { class: 'badge badge--count' }, u.count)),
          h('div', { class: 'card__meta' }, h('span', {}, data.columns[ci]?.name || ''), u.nickname && h('span', { class: 'nick' }, `· ${u.nickname}`), audienceBadges(u.audiences)),
          h('div', { class: 'card__tools ctl' }, decisionSelect(u.type, u.id, u.decision)));
      }),
      !list.length && h('p', { class: 'muted small' }, '없음'));
  }));
}

// ---------- 동작 ----------
async function renameColumn(col) {
  const r = await dialog({ title: '열 이름 바꾸기', message: '대시보드와 공개 결과에 보이는 이름만 바뀌어요. 참가자 화면은 그대로예요.', fields: [{ name: 'name', label: '열 이름', value: col.name, max: 20 }] });
  if (r && r.name.trim() !== col.name) arrange({ action: 'rename_column', column_id: col.id, name: r.name });
}

async function categoryMenu(c, col, others) {
  const canDetach = col.categories.length > 1;
  const r = await dialog({
    title: `「${c.name}」 · ${c.nickname}`,
    message: [`지금 「${col.name}」 열에 있어요.${c.pinned ? ' (손으로 옮긴 대분류 — 참가자가 이름을 바꿔도 자동으로 옮기지 않아요)' : ''}`],
    fields: others.length ? [{ name: 'to', label: '다른 열로 옮기기', type: 'select', value: '', options: [['', '— 옮기지 않음 —'], ...others.map((o) => [o.id, o.name])] }] : [],
    ok: '옮기기', cancel: '닫기',
    extra: canDetach ? { label: '새 열로 빼기', action: 'detach' } : null,
  });
  if (!r) return;
  if (r._action === 'detach') return arrange({ action: 'detach_category', category_id: c.id }, `「${c.name}」을(를) 새 열로 뺐어요`);
  if (r.to) arrange({ action: 'move_category', category_id: c.id, column_id: r.to }, '옮겼어요');
}

async function renameGroup(g) {
  const r = await dialog({ title: '대표 이름 바꾸기', fields: [{ name: 'label', label: '대표 이름', value: g.label, max: 30, hint: '대시보드와 공개 결과에 이 이름으로 보여요' }] });
  if (r && r.label.trim() !== g.label) arrange({ action: 'rename_group', group_id: g.id, label: r.label });
}

async function dissolveGroup(g) {
  const msg = [`「${g.label}」에 묶인 ${g.notes.length}장이 모두 낱장으로 돌아가요.`];
  if (g.decision) msg.push(`이 그룹의 결론(${DECISION_LABEL[g.decision]})은 지워져요.`);
  if (await confirmBox('그룹 풀기', msg, '풀기')) arrange({ action: 'dissolve_group', group_id: g.id }, '그룹을 풀었어요');
}

async function mergeSelected() {
  if (selectedCols.size >= 2 && !selected.size) {
    const cols = data.columns.filter((c) => selectedCols.has(c.id));
    const r = await dialog({
      title: `열 ${cols.length}개 합치기`, message: [`${cols.map((c) => `「${c.name}」`).join(', ')}을(를) 한 열로 모아요. 나중에 대분류를 하나씩 뺄 수 있어요.`],
      fields: [{ name: 'name', label: '합친 열 이름', value: cols[0].name, max: 20 }], ok: '합치기',
    });
    if (!r) return;
    if (await arrange({ action: 'merge_columns', column_ids: cols.map((c) => c.id), name: r.name }, '열을 합쳤어요')) selectedCols.clear();
    render();
    return;
  }
  if (selected.size >= 2 && !selectedCols.size) {
    const items = [...selected].map((k) => { const [type, id] = k.split(':'); return { type, id }; });
    const firstGroup = items.find((i) => i.type === 'group');
    const first = firstGroup ? data.groups.find((g) => g.id === firstGroup.id)?.label : data.notes.find((n) => n.id === items[0].id)?.title;
    const r = await dialog({
      title: `${items.length}개 합치기`, message: ['같은 기능을 다르게 쓴 포스트잇을 그룹 하나로 묶어요. 원래 포스트잇은 그대로 있어서 언제든 뺄 수 있어요.'],
      fields: [{ name: 'label', label: '대표 이름', value: first || '', max: 30 }], ok: '합치기',
    });
    if (!r) return;
    if (await arrange({ action: 'merge_notes', items, label: r.label }, '합쳤어요')) selected.clear();
    render();
  }
}

// ---------- 도구 모음 ----------
for (const b of document.querySelectorAll('.seg button')) b.addEventListener('click', () => { view = b.dataset.view; render(); });
$('#aud').replaceChildren(h('option', { value: '' }, '모든 대상 사용자'), ...AUDIENCES.map(([v, l]) => h('option', { value: v }, l)));
for (const id of ['#q', '#who', '#aud', '#loose', '#adopted-only']) $(id).addEventListener('input', () => render());
$('#merge').addEventListener('click', mergeSelected);
$('#clear').addEventListener('click', () => { selected.clear(); selectedCols.clear(); render(); });
$('#undo').addEventListener('click', () => arrange({ action: 'undo' }, '되돌렸어요'));
$('#refresh').addEventListener('click', () => load(true).catch(showError));
$('#memo').addEventListener('input', (e) => { e.target.dataset.dirty = '1'; $('#memo-state').textContent = '(저장 안 됨)'; });
$('#memo-save').addEventListener('click', async () => {
  await noteAction({ action: 'memo', text: $('#memo').value }, '메모를 저장했어요');
  $('#memo').dataset.dirty = '';
  $('#memo-state').textContent = '';
});
const setPresent = (on) => { document.body.classList.toggle('present', on); zoom = null; render(); };
$('#present').addEventListener('click', () => setPresent(true));
$('#present-exit').addEventListener('click', () => setPresent(false));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
  if (panelOpen) { setPanel(false); render(); } else if (document.body.classList.contains('present')) setPresent(false);
});

try {
  await load(true);
} catch (err) {
  showError(err);
  if (err.status === 404) setTimeout(() => location.replace('/admin/workshops.html'), 1200);
}
poll(() => load(), 10_000);
