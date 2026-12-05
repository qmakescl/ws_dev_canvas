// 정리 규칙(구축계획서 8절). 모든 함수는 Workspace를 고치기만 하고, 저장은 호출한 쪽이 commit()으로 한다.
//
// 두 층:
//   열(cv_columns)        = 대시보드 대분류. 참가자 대분류(cv_categories)가 하나씩 속한다.
//   그룹(cv_groups)        = 같은 기능을 다르게 쓴 포스트잇(cv_notes) 묶음.
// 원래 데이터(참가자가 쓴 이름·내용)는 고치지 않고 소속(column_id, group_id)만 바꾸므로 언제든 다시 뺄 수 있다.
import { fail } from './http.js';
import { nameKey } from './validate.js';

const now = () => new Date().toISOString();

// ---------- 행 만들기(같은 표의 행 모양을 늘 같게 — DB에 한 번에 넣을 때 필요) ----------
function newColumn(ws, name) {
  const order = Math.max(-1, ...ws.columns.map((c) => c.sort_order)) + 1;
  return ws.add('cv_columns', { name, name_key: nameKey(name), sort_order: order });
}

function newGroup(ws, label, columnId) {
  return ws.add('cv_groups', { label, column_id: columnId, decision: null });
}

// ---------- 참가자 대분류 → 열 자동 배치 ----------
// 1) 같은 이름의 다른 참가자 대분류가 이미 있으면 그 열로(관리자가 합친 결과를 따라가게)
// 2) 같은 이름의 열이 있으면 그 열로
// 3) 없으면 새 열
export function assignColumn(ws, category) {
  if (category.pinned_at && ws.get('cv_columns', category.column_id)) return;
  const others = ws.categories.filter((c) => c.id !== category.id && c.name_key === category.name_key && ws.get('cv_columns', c.column_id));
  const free = others.find((c) => !c.pinned_at);
  const byName = ws.columns.find((c) => c.name_key === category.name_key);
  const pinned = others[0];
  const column = (free && ws.get('cv_columns', free.column_id)) || byName || (pinned && ws.get('cv_columns', pinned.column_id)) || newColumn(ws, category.name);
  ws.set('cv_categories', category.id, { column_id: column.id, pinned_at: null });
}

export function columnOfNote(ws, note) {
  return ws.get('cv_categories', note.category_id)?.column_id || null;
}

export function notesOfGroup(ws, groupId) {
  return ws.notes.filter((n) => n.group_id === groupId);
}

function mostCommonColumn(ws, notes) {
  const tally = new Map();
  for (const n of notes) {
    const col = columnOfNote(ws, n);
    if (col) tally.set(col, (tally.get(col) || 0) + 1);
  }
  return [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

// ---------- 정리 후 뒷정리 ----------
// 포스트잇이 1장 이하인 그룹은 풀고, 그룹이 놓인 열이 묶인 포스트잇의 열이 아니면 가장 많은 열로 옮기고, 빈 열은 지운다
export function cleanup(ws) {
  for (const g of ws.groups) {
    const notes = notesOfGroup(ws, g.id);
    if (notes.length < 2) {
      for (const n of notes) ws.set('cv_notes', n.id, { group_id: null, grouped_at: null });
      ws.del('cv_groups', g.id);
      continue;
    }
    const cols = new Set(notes.map((n) => columnOfNote(ws, n)));
    if (!cols.has(g.column_id)) ws.set('cv_groups', g.id, { column_id: mostCommonColumn(ws, notes) });
  }
  const used = new Set(ws.categories.map((c) => c.column_id));
  for (const col of ws.columns) if (!used.has(col.id)) ws.del('cv_columns', col.id);
}

// ---------- 참가자 동작 ----------
export function createCategory(ws, participant, name) {
  const mine = ws.categories.filter((c) => c.participant_id === participant.id);
  const key = nameKey(name);
  if (mine.some((c) => c.name_key === key)) throw fail(409, '이미 같은 이름의 대분류가 있어요');
  const order = Math.max(-1, ...mine.map((c) => c.sort_order)) + 1;
  const cat = ws.add('cv_categories', {
    participant_id: participant.id, name, name_key: key, sort_order: order,
    column_id: null, pinned_at: null, updated_at: now(),
  });
  assignColumn(ws, cat);
  return cat;
}

export function renameCategory(ws, category, name) {
  const key = nameKey(name);
  if (ws.categories.some((c) => c.participant_id === category.participant_id && c.id !== category.id && c.name_key === key)) {
    throw fail(409, '이미 같은 이름의 대분류가 있어요');
  }
  ws.set('cv_categories', category.id, { name, name_key: key, updated_at: now() });
  assignColumn(ws, category);
  cleanup(ws);
}

export function moveCategoryOrder(ws, category, dir) {
  const mine = ws.categories.filter((c) => c.participant_id === category.participant_id).sort((a, b) => a.sort_order - b.sort_order);
  const i = mine.findIndex((c) => c.id === category.id);
  const j = dir === 'up' ? i - 1 : i + 1;
  if (j < 0 || j >= mine.length) return;
  [mine[i], mine[j]] = [mine[j], mine[i]];
  mine.forEach((c, k) => ws.set('cv_categories', c.id, { sort_order: k }));
}

export function deleteCategory(ws, category) {
  for (const n of ws.notes.filter((x) => x.category_id === category.id)) ws.del('cv_notes', n.id);
  ws.del('cv_categories', category.id);
  cleanup(ws);
}

// ---------- 관리자: 열(대분류) 정리 ----------
export function mergeColumns(ws, columnIds, name) {
  const cols = [...new Set(columnIds)].map((id) => ws.get('cv_columns', id));
  if (cols.length < 2 || cols.some((c) => !c)) throw fail(400, '합칠 열을 2개 이상 골라 주세요');
  const [target, ...rest] = cols;
  const t = now();
  for (const col of rest) {
    for (const c of ws.categories.filter((x) => x.column_id === col.id)) ws.set('cv_categories', c.id, { column_id: target.id, pinned_at: t });
    for (const g of ws.groups.filter((x) => x.column_id === col.id)) ws.set('cv_groups', g.id, { column_id: target.id });
    ws.del('cv_columns', col.id);
  }
  if (name) ws.set('cv_columns', target.id, { name, name_key: nameKey(name) });
  cleanup(ws);
  return target;
}

export function renameColumn(ws, columnId, name) {
  if (!ws.get('cv_columns', columnId)) throw fail(404, '열을 찾을 수 없어요');
  ws.set('cv_columns', columnId, { name, name_key: nameKey(name) });
}

export function moveColumnOrder(ws, columnId, dir) {
  const cols = ws.columns.sort((a, b) => a.sort_order - b.sort_order);
  const i = cols.findIndex((c) => c.id === columnId);
  if (i < 0) throw fail(404, '열을 찾을 수 없어요');
  const j = dir === 'left' ? i - 1 : i + 1;
  if (j < 0 || j >= cols.length) return;
  [cols[i], cols[j]] = [cols[j], cols[i]];
  cols.forEach((c, k) => ws.set('cv_columns', c.id, { sort_order: k }));
}

// 참가자 대분류 하나를 자기 이름의 새 열로 뺀다
export function detachCategory(ws, categoryId) {
  const cat = ws.get('cv_categories', categoryId);
  if (!cat) throw fail(404, '대분류를 찾을 수 없어요');
  if (ws.categories.filter((c) => c.column_id === cat.column_id).length < 2) throw fail(400, '이 열에 대분류가 하나뿐이라 뺄 수 없어요');
  const col = newColumn(ws, cat.name);
  ws.set('cv_categories', cat.id, { column_id: col.id, pinned_at: now() });
  cleanup(ws);
  return col;
}

export function moveCategoryToColumn(ws, categoryId, columnId) {
  const cat = ws.get('cv_categories', categoryId);
  if (!cat) throw fail(404, '대분류를 찾을 수 없어요');
  if (!ws.get('cv_columns', columnId)) throw fail(404, '열을 찾을 수 없어요');
  ws.set('cv_categories', cat.id, { column_id: columnId, pinned_at: now() });
  cleanup(ws);
}

// ---------- 관리자: 포스트잇 정리 ----------
// items: [{ type: 'note'|'group', id }]. 그룹이 섞여 있으면 첫 그룹으로 모으고, 없으면 새 그룹을 만든다.
export function mergeNotes(ws, items, label) {
  const groups = [];
  const notes = [];
  for (const it of items) {
    if (it.type === 'group') {
      const g = ws.get('cv_groups', it.id);
      if (!g) throw fail(404, '그룹을 찾을 수 없어요');
      if (!groups.includes(g)) groups.push(g);
    } else {
      const n = ws.get('cv_notes', it.id);
      if (!n) throw fail(404, '포스트잇을 찾을 수 없어요');
      if (!notes.includes(n)) notes.push(n);
    }
  }
  const all = [...notes, ...groups.flatMap((g) => notesOfGroup(ws, g.id))];
  if (groups.length + notes.length < 2 || new Set(all.map((n) => n.id)).size < 2) throw fail(400, '합칠 포스트잇을 2개 이상 골라 주세요');
  const target = groups[0] || newGroup(ws, label || notes[0].title, mostCommonColumn(ws, notes));
  const t = now();
  for (const n of all) ws.set('cv_notes', n.id, { group_id: target.id, grouped_at: t, decision: null });
  for (const g of groups.slice(1)) ws.del('cv_groups', g.id);
  if (label) ws.set('cv_groups', target.id, { label });
  cleanup(ws);
  return target;
}

export function renameGroup(ws, groupId, label) {
  if (!ws.get('cv_groups', groupId)) throw fail(404, '그룹을 찾을 수 없어요');
  ws.set('cv_groups', groupId, { label });
}

export function setGroupColumn(ws, groupId, columnId) {
  const g = ws.get('cv_groups', groupId);
  if (!g) throw fail(404, '그룹을 찾을 수 없어요');
  const allowed = new Set(notesOfGroup(ws, groupId).map((n) => columnOfNote(ws, n)));
  if (!allowed.has(columnId)) throw fail(400, '그룹은 묶인 포스트잇이 있는 열에만 놓을 수 있어요');
  ws.set('cv_groups', groupId, { column_id: columnId });
}

export function removeFromGroup(ws, noteId) {
  const n = ws.get('cv_notes', noteId);
  if (!n || !n.group_id) throw fail(400, '그룹에 묶인 포스트잇이 아니에요');
  ws.set('cv_notes', noteId, { group_id: null, grouped_at: null });
  cleanup(ws);
}

export function dissolveGroup(ws, groupId) {
  if (!ws.get('cv_groups', groupId)) throw fail(404, '그룹을 찾을 수 없어요');
  for (const n of notesOfGroup(ws, groupId)) ws.set('cv_notes', n.id, { group_id: null, grouped_at: null });
  ws.del('cv_groups', groupId);
  cleanup(ws);
}

// ---------- 되돌리기 ----------
// 참가자가 그사이 고친 내용(이름·글)은 건드리지 않고 정리 관련 열만 되돌린다. 참가자가 지운 포스트잇·대분류는 되살리지 않는다.
const ARRANGE_FIELDS = {
  cv_categories: ['column_id', 'pinned_at'],
  cv_notes: ['group_id', 'grouped_at', 'decision'],
};

export function applyUndo(ws, entry) {
  const before = entry.before || {};
  const created = entry.detail?.created || {};
  for (const table of ['cv_columns', 'cv_groups']) {
    for (const old of before[table] || []) {
      if (ws.get(table, old.id)) ws.set(table, old.id, old);
      else ws.add(table, structuredClone(old));
    }
  }
  for (const table of ['cv_categories', 'cv_notes']) {
    for (const old of before[table] || []) {
      if (!ws.get(table, old.id)) continue;
      const fields = Object.fromEntries(ARRANGE_FIELDS[table].map((k) => [k, old[k] ?? null]));
      // 되살린 열·그룹이 아직 없으면(다른 사유로 지워짐) 소속을 옮기지 않는다
      if (table === 'cv_categories' && !ws.get('cv_columns', fields.column_id)) continue;
      if (table === 'cv_notes' && fields.group_id && !ws.get('cv_groups', fields.group_id)) { fields.group_id = null; fields.grouped_at = null; }
      ws.set(table, old.id, fields);
    }
  }
  // 그 동작이 만든 그룹·열은 지운다(그 안의 포스트잇·대분류는 위에서 원래 자리로 돌아감)
  for (const id of created.cv_groups || []) {
    for (const n of notesOfGroup(ws, id)) ws.set('cv_notes', n.id, { group_id: null, grouped_at: null });
    ws.del('cv_groups', id);
  }
  for (const id of created.cv_columns || []) {
    if (!ws.categories.some((c) => c.column_id === id)) ws.del('cv_columns', id);
  }
  for (const c of ws.categories) if (!ws.get('cv_columns', c.column_id)) assignColumn(ws, c);
  cleanup(ws);
}
