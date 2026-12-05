// 참가자 본인의 대분류 — POST 만들기 · PATCH 이름/순서 · DELETE 지우기(안의 포스트잇도 함께)
// 대분류를 만들거나 이름을 바꾸면 대시보드 열에 자동으로 배치된다(arrange.js assignColumn).
import { handler, sendJson, readJson, getQuery, fail } from './_lib/http.js';
import { participantContext } from './_lib/participant.js';
import { Workspace } from './_lib/workspace.js';
import * as A from './_lib/arrange.js';
import { text, uuid, LIMITS } from './_lib/validate.js';
import { canvasView } from './_lib/views.js';

function own(ws, participant, id) {
  const c = ws.get('cv_categories', uuid(id, '대분류 id'));
  if (!c || c.participant_id !== participant.id) throw fail(404, '대분류를 찾을 수 없어요');
  return c;
}

export default handler('categories', ['POST', 'PATCH', 'DELETE'], async (req, res) => {
  const q = getQuery(req);
  const body = req.method === 'DELETE' ? {} : await readJson(req);
  const code = body.code || q.get('code');
  const { workshop, participant, db } = await participantContext(req, code, { write: true, create: req.method === 'POST' });
  const ws = await Workspace.load(db, workshop.id);

  if (req.method === 'POST') {
    const name = text(body.name, LIMITS.category, '대분류 이름');
    if (ws.categories.filter((c) => c.participant_id === participant.id).length >= LIMITS.maxCategories) {
      throw fail(400, `대분류는 ${LIMITS.maxCategories}개까지 만들 수 있어요`);
    }
    A.createCategory(ws, participant, name);
  } else if (req.method === 'PATCH') {
    const cat = own(ws, participant, body.id);
    if (body.name !== undefined) A.renameCategory(ws, cat, text(body.name, LIMITS.category, '대분류 이름'));
    if (body.move === 'up' || body.move === 'down') A.moveCategoryOrder(ws, cat, body.move);
  } else {
    A.deleteCategory(ws, own(ws, participant, q.get('id')));
  }
  await ws.commit();
  sendJson(res, req.method === 'POST' ? 201 : 200, canvasView(workshop, participant, ws));
});
