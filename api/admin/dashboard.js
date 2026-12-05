// GET /api/admin/dashboard?w=코드 — 대시보드 전체 자료(관리자만)
import { handler, sendJson, getQuery } from '../_lib/http.js';
import { requireAdmin } from '../_lib/auth.js';
import { findWorkshop } from '../_lib/common.js';
import { loadDashboard } from '../_lib/dashboard.js';

export default handler('admin/dashboard', ['GET'], async (req, res) => {
  await requireAdmin(req);
  const w = await findWorkshop(getQuery(req).get('w'));
  sendJson(res, 200, await loadDashboard(w));
});
