// POST /api/admin/arrange {w, action, ...} — 대시보드 정리(구축계획서 8절). 응답은 새 대시보드 자료.
// 모든 동작은 바뀌기 전 상태를 cv_audit_log에 남기고, 가장 최근 1회는 {action:'undo'}로 되돌릴 수 있다.
import { handler, sendJson, readJson, fail } from '../_lib/http.js';
import { getDb } from '../_lib/db.js';
import { requireAdmin } from '../_lib/auth.js';
import { findWorkshop, audit, lastUndoable, ARRANGE_ACTIONS } from '../_lib/common.js';
import { Workspace } from '../_lib/workspace.js';
import { loadDashboard } from '../_lib/dashboard.js';
import * as A from '../_lib/arrange.js';
import { text, uuid, LIMITS } from '../_lib/validate.js';

const ids = (list, label) => {
  if (!Array.isArray(list)) throw fail(400, `${label} 목록이 필요해요`);
  return list.map((v) => uuid(v, label));
};
const items = (list) => {
  if (!Array.isArray(list)) throw fail(400, '합칠 항목 목록이 필요해요');
  return list.map((it) => ({ type: it?.type === 'group' ? 'group' : 'note', id: uuid(it?.id, '항목 id') }));
};
const optional = (v, limits, label) => (v === undefined || v === null || v === '' ? null : text(v, limits, label));

export default handler('admin/arrange', ['POST'], async (req, res) => {
  await requireAdmin(req);
  const body = await readJson(req);
  const w = await findWorkshop(body.w);
  const db = await getDb();
  const ws = await Workspace.load(db, w.id);

  if (body.action === 'undo') {
    const entry = await lastUndoable(w.id);
    if (!entry) throw fail(400, '되돌릴 동작이 없어요');
    A.applyUndo(ws, entry);
    await ws.commit();
    await db.update('cv_audit_log', { id: entry.id }, { detail: { ...entry.detail, undone: true } });
    return sendJson(res, 200, await loadDashboard(w, ws));
  }

  if (!ARRANGE_ACTIONS.includes(body.action)) throw fail(400, '알 수 없는 정리 동작이에요');
  let target = null;
  switch (body.action) {
    case 'merge_columns':
      target = A.mergeColumns(ws, ids(body.column_ids, '열 id'), optional(body.name, LIMITS.columnName, '열 이름')).id; break;
    case 'rename_column':
      A.renameColumn(ws, uuid(body.column_id), text(body.name, LIMITS.columnName, '열 이름')); target = body.column_id; break;
    case 'move_column':
      if (!['left', 'right'].includes(body.dir)) throw fail(400, '방향 값이 올바르지 않아요');
      A.moveColumnOrder(ws, uuid(body.column_id), body.dir); target = body.column_id; break;
    case 'detach_category':
      target = A.detachCategory(ws, uuid(body.category_id)).id; break;
    case 'move_category':
      A.moveCategoryToColumn(ws, uuid(body.category_id), uuid(body.column_id)); target = body.category_id; break;
    case 'merge_notes':
      target = A.mergeNotes(ws, items(body.items), optional(body.label, LIMITS.groupLabel, '대표 이름')).id; break;
    case 'rename_group':
      A.renameGroup(ws, uuid(body.group_id), text(body.label, LIMITS.groupLabel, '대표 이름')); target = body.group_id; break;
    case 'set_group_column':
      A.setGroupColumn(ws, uuid(body.group_id), uuid(body.column_id)); target = body.group_id; break;
    case 'remove_from_group':
      A.removeFromGroup(ws, uuid(body.note_id)); target = body.note_id; break;
    case 'dissolve_group':
      A.dissolveGroup(ws, uuid(body.group_id)); target = body.group_id; break;
  }
  const { before, created, changed } = await ws.commit();
  if (changed) await audit(body.action, { workshopId: w.id, target, before, detail: { created } });
  sendJson(res, 200, await loadDashboard(w, ws));
});
