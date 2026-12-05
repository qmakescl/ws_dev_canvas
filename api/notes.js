// 참가자 본인의 캔버스
//   GET    ?code=            내 대분류·포스트잇(다른 사람 것은 보내지 않는다)
//   GET    ?code=&format=md  내 캔버스 마크다운 내려받기
//   POST   {code, category_id, title, body, audiences}         포스트잇 붙이기(대상 사용자 1개 이상)
//   PATCH  {code, id, title?, body?, audiences?, category_id?} 고치기·다른 대분류로 옮기기
//   PATCH  {code, tagline}                       내 서비스 한 줄 소개
//   DELETE ?code=&id=                            지우기
import { handler, sendJson, sendFile, readJson, getQuery, fail } from './_lib/http.js';
import { participantContext } from './_lib/participant.js';
import { Workspace } from './_lib/workspace.js';
import { cleanup } from './_lib/arrange.js';
import { text, uuid, audiences, LIMITS } from './_lib/validate.js';
import { canvasView, participantMarkdown } from './_lib/views.js';

function ownNote(ws, participant, id) {
  const n = ws.get('cv_notes', uuid(id, '포스트잇 id'));
  if (!n || n.participant_id !== participant.id) throw fail(404, '포스트잇을 찾을 수 없어요');
  return n;
}
function ownCategory(ws, participant, id) {
  const c = ws.get('cv_categories', uuid(id, '대분류 id'));
  if (!c || c.participant_id !== participant.id) throw fail(404, '대분류를 찾을 수 없어요');
  return c;
}

export default handler('notes', ['GET', 'POST', 'PATCH', 'DELETE'], async (req, res) => {
  const q = getQuery(req);
  const body = ['POST', 'PATCH'].includes(req.method) ? await readJson(req) : {};
  const code = body.code || q.get('code');
  const write = req.method !== 'GET';
  const ctx = await participantContext(req, code, { write, create: req.method === 'POST' });
  const { workshop, db } = ctx;
  let { participant } = ctx;
  const ws = await Workspace.load(db, workshop.id);
  const t = new Date().toISOString();

  if (req.method === 'GET') {
    const view = canvasView(workshop, participant, ws);
    if (q.get('format') === 'md') return sendFile(res, `기능캔버스_${participant.nickname}.md`, 'text/markdown', participantMarkdown(view));
    return sendJson(res, 200, view);
  }

  if (req.method === 'POST') {
    const cat = ownCategory(ws, participant, body.category_id);
    if (ws.notes.filter((n) => n.participant_id === participant.id).length >= LIMITS.maxNotes) {
      throw fail(400, `포스트잇은 ${LIMITS.maxNotes}장까지 붙일 수 있어요`);
    }
    ws.add('cv_notes', {
      participant_id: participant.id, category_id: cat.id,
      title: text(body.title, LIMITS.title, '기능 이름'), body: text(body.body, LIMITS.body, '설명', { multiline: true }),
      audiences: audiences(body.audiences ?? [], { required: true }),
      group_id: null, grouped_at: null, decision: null, is_hidden: false, updated_at: t,
    });
  } else if (req.method === 'PATCH' && body.tagline !== undefined && body.id === undefined) {
    const tagline = text(body.tagline, LIMITS.tagline, '한 줄 소개');
    await db.update('cv_participants', { id: participant.id }, { tagline });
    participant = { ...participant, tagline };
  } else if (req.method === 'PATCH') {
    const n = ownNote(ws, participant, body.id);
    const fields = { updated_at: t };
    if (body.title !== undefined) fields.title = text(body.title, LIMITS.title, '기능 이름');
    if (body.body !== undefined) fields.body = text(body.body, LIMITS.body, '설명', { multiline: true });
    if (body.audiences !== undefined) fields.audiences = audiences(body.audiences, { required: true });
    if (body.category_id !== undefined) fields.category_id = ownCategory(ws, participant, body.category_id).id;
    ws.set('cv_notes', n.id, fields);
    cleanup(ws);
  } else {
    ws.del('cv_notes', ownNote(ws, participant, q.get('id')).id);
    cleanup(ws);
  }
  await ws.commit();
  sendJson(res, req.method === 'POST' ? 201 : 200, canvasView(workshop, participant, ws));
});
