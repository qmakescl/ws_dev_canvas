// GET /api/result?code= — 공개된 워크숍의 정리 결과. 그 워크숍에 입장한 참가자만 볼 수 있다.
// 닉네임·설명 원문·참가자가 쓴 대분류 이름은 응답에 넣지 않는다(views.js resultView).
import { handler, sendJson, getQuery, fail } from './_lib/http.js';
import { getDb } from './_lib/db.js';
import { findWorkshop } from './_lib/common.js';
import { requireParticipant } from './_lib/auth.js';
import { Workspace } from './_lib/workspace.js';
import { resultView } from './_lib/views.js';

export default handler('result', ['GET'], async (req, res) => {
  const w = await findWorkshop(getQuery(req).get('code'));
  await requireParticipant(req, w);
  if (!w.is_public) throw fail(403, '아직 결과가 공개되지 않았어요');
  const ws = await Workspace.load(await getDb(), w.id);
  sendJson(res, 200, resultView(w, ws));
});
