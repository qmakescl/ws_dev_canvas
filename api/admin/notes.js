// POST /api/admin/notes {w, action, ...} — 포스트잇 숨기기와 결론
//   {action:'hide', note_id, hidden}
//   {action:'decision', type:'group'|'note', id, decision: 'adopt'|'hold'|'drop'|null}
//   {action:'memo', text}  워크숍 결론 메모
import { handler, sendJson, readJson, fail } from '../_lib/http.js';
import { getDb } from '../_lib/db.js';
import { requireAdmin } from '../_lib/auth.js';
import { findWorkshop } from '../_lib/common.js';
import { loadDashboard } from '../_lib/dashboard.js';
import { text, uuid, decision, LIMITS } from '../_lib/validate.js';

export default handler('admin/notes', ['POST'], async (req, res) => {
  await requireAdmin(req);
  const body = await readJson(req);
  let w = await findWorkshop(body.w);
  const db = await getDb();

  if (body.action === 'hide') {
    const n = await db.update('cv_notes', { id: uuid(body.note_id), workshop_id: w.id }, { is_hidden: Boolean(body.hidden) });
    if (!n) throw fail(404, '포스트잇을 찾을 수 없어요');
  } else if (body.action === 'decision') {
    const d = decision(body.decision);
    if (body.type === 'group') {
      if (!(await db.update('cv_groups', { id: uuid(body.id), workshop_id: w.id }, { decision: d }))) throw fail(404, '그룹을 찾을 수 없어요');
    } else {
      const note = await db.get('cv_notes', { id: uuid(body.id), workshop_id: w.id });
      if (!note) throw fail(404, '포스트잇을 찾을 수 없어요');
      if (note.group_id) throw fail(400, '그룹에 묶인 포스트잇은 그룹에 결론을 달아 주세요');
      await db.update('cv_notes', { id: note.id }, { decision: d });
    }
  } else if (body.action === 'memo') {
    const memo = text(body.text, LIMITS.memo, '결론 메모', { multiline: true });
    await db.update('cv_workshops', { id: w.id }, { conclusion_memo: memo });
    w = { ...w, conclusion_memo: memo };
  } else {
    throw fail(400, '알 수 없는 요청이에요');
  }
  sendJson(res, 200, await loadDashboard(w));
});
