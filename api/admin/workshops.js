// 워크숍 관리
//   GET                     목록(참가자·포스트잇 수 포함)
//   GET ?code=              설정 화면용 상세(참가자 목록 포함)
//   POST {action:'create', title, code}
//   POST {action:'update', code, title?, is_open?, is_public?, example_categories?}
//   POST {action:'delete_participant', code, participant_id}
//   DELETE ?code=&confirm=   워크숍 삭제(코드를 다시 입력해야 함). 하위 자료 모두 삭제
import { handler, sendJson, readJson, getQuery, fail } from '../_lib/http.js';
import { getDb } from '../_lib/db.js';
import { requireAdmin } from '../_lib/auth.js';
import { findWorkshop, audit, DEFAULT_EXAMPLES } from '../_lib/common.js';
import { Workspace } from '../_lib/workspace.js';
import { cleanup } from '../_lib/arrange.js';
import { text, workshopCode, uuid, LIMITS, nameKey } from '../_lib/validate.js';

function examples(list) {
  if (!Array.isArray(list)) throw fail(400, '예시 목록 형식이 올바르지 않아요');
  const out = [];
  for (const v of list) {
    const s = text(v, LIMITS.category, '예시 대분류');
    if (!out.some((x) => nameKey(x) === nameKey(s))) out.push(s);
  }
  if (out.length > LIMITS.maxExamples) throw fail(400, `예시는 ${LIMITS.maxExamples}개까지예요`);
  return out;
}

async function summary(db, w) {
  return {
    id: w.id, code: w.code, title: w.title, is_open: w.is_open, is_public: w.is_public,
    example_categories: w.example_categories || [], created_at: w.created_at,
    participants: await db.count('cv_participants', { workshop_id: w.id }),
    notes: await db.count('cv_notes', { workshop_id: w.id }),
  };
}

export async function deleteWorkshopData(db, workshopId) {
  for (const t of ['cv_notes', 'cv_groups', 'cv_categories', 'cv_columns', 'cv_participants', 'cv_audit_log']) {
    await db.remove(t, { workshop_id: workshopId });
  }
  await db.remove('cv_workshops', { id: workshopId });
}

export default handler('admin/workshops', ['GET', 'POST', 'DELETE'], async (req, res) => {
  await requireAdmin(req);
  const db = await getDb();
  const q = getQuery(req);

  if (req.method === 'GET') {
    if (q.get('code')) {
      const w = await findWorkshop(q.get('code'));
      const participants = await db.list('cv_participants', { workshop_id: w.id }, { order: 'created_at' });
      const cats = await db.list('cv_categories', { workshop_id: w.id });
      const notes = await db.list('cv_notes', { workshop_id: w.id });
      return sendJson(res, 200, {
        workshop: await summary(db, w),
        participants: participants.map((p) => ({
          id: p.id, nickname: p.nickname, tagline: p.tagline, last_seen_at: p.last_seen_at, created_at: p.created_at,
          categories: cats.filter((c) => c.participant_id === p.id).length,
          notes: notes.filter((n) => n.participant_id === p.id).length,
        })),
      });
    }
    const list = await db.list('cv_workshops', {}, { order: 'created_at', desc: true });
    return sendJson(res, 200, { workshops: await Promise.all(list.map((w) => summary(db, w))) });
  }

  if (req.method === 'DELETE') {
    const w = await findWorkshop(q.get('code'));
    if (String(q.get('confirm') || '').toUpperCase() !== w.code) throw fail(400, '확인용 코드가 맞지 않아요');
    await deleteWorkshopData(db, w.id);
    await audit('workshop_delete', { target: w.code });
    return sendJson(res, 200, { ok: true });
  }

  const body = await readJson(req);
  if (body.action === 'create') {
    const title = text(body.title, LIMITS.workshopTitle, '워크숍 이름');
    const code = workshopCode(body.code);
    try {
      const w = await db.insert('cv_workshops', {
        code, title, is_open: true, is_public: false, example_categories: DEFAULT_EXAMPLES, conclusion_memo: '',
      });
      await audit('workshop_create', { workshopId: w.id, target: code });
      return sendJson(res, 201, { workshop: await summary(db, w) });
    } catch (err) {
      if (err.code === 'conflict') throw fail(409, '이미 있는 워크숍 코드예요');
      throw err;
    }
  }

  const w = await findWorkshop(body.code);
  if (body.action === 'update') {
    const fields = {};
    if (body.title !== undefined) fields.title = text(body.title, LIMITS.workshopTitle, '워크숍 이름');
    if (body.is_open !== undefined) fields.is_open = Boolean(body.is_open);
    if (body.is_public !== undefined) fields.is_public = Boolean(body.is_public);
    if (body.example_categories !== undefined) fields.example_categories = examples(body.example_categories);
    if (!Object.keys(fields).length) throw fail(400, '바꿀 값이 없어요');
    await db.update('cv_workshops', { id: w.id }, fields);
    if ('is_public' in fields && fields.is_public !== w.is_public) {
      await audit(fields.is_public ? 'workshop_publish' : 'workshop_unpublish', { workshopId: w.id, target: w.code });
    }
    return sendJson(res, 200, { workshop: await summary(db, { ...w, ...fields }) });
  }

  if (body.action === 'delete_participant') {
    const pid = uuid(body.participant_id, '참가자 id');
    const p = await db.get('cv_participants', { id: pid, workshop_id: w.id });
    if (!p) throw fail(404, '참가자를 찾을 수 없어요');
    const ws = await Workspace.load(db, w.id);
    for (const n of ws.notes.filter((x) => x.participant_id === pid)) ws.del('cv_notes', n.id);
    for (const c of ws.categories.filter((x) => x.participant_id === pid)) ws.del('cv_categories', c.id);
    cleanup(ws);
    await ws.commit();
    await db.remove('cv_participants', { id: pid });
    await audit('participant_delete', { workshopId: w.id, target: p.nickname });
    return sendJson(res, 200, { ok: true });
  }
  throw fail(400, '알 수 없는 요청이에요');
});
