// GET /api/workshop?code= — 입장 화면이 쓰는 워크숍 기본 정보. 이 브라우저가 이미 입장했는지도 알려 준다.
import { handler, sendJson, getQuery } from './_lib/http.js';
import { findWorkshop } from './_lib/common.js';
import { getParticipant } from './_lib/auth.js';
import { workshopPublic } from './_lib/views.js';

export default handler('workshop', ['GET'], async (req, res) => {
  const w = await findWorkshop(getQuery(req).get('code'));
  const p = await getParticipant(req, w);
  sendJson(res, 200, { workshop: workshopPublic(w), joined: Boolean(p), nickname: p?.nickname || null });
});
