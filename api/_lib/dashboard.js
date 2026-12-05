// 대시보드 자료 만들기 — dashboard·arrange·notes·export 관리자 API가 함께 쓴다
import { getDb } from './db.js';
import { lastUndoable, ARRANGE_LABELS } from './common.js';
import { Workspace } from './workspace.js';
import { dashboardView } from './views.js';

export async function loadDashboard(w, ws = null) {
  const db = await getDb();
  ws ||= await Workspace.load(db, w.id);
  const participants = await db.list('cv_participants', { workshop_id: w.id });
  const undo = await lastUndoable(w.id);
  return dashboardView(w, ws, participants, { canUndo: Boolean(undo), undoLabel: undo ? ARRANGE_LABELS[undo.action] : null });
}
