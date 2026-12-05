// GET /api/admin/export?w=코드&format=csv|md — 워크숍 전체 내보내기(관리자만)
import { handler, sendFile, getQuery } from '../_lib/http.js';
import { requireAdmin } from '../_lib/auth.js';
import { findWorkshop } from '../_lib/common.js';
import { loadDashboard } from '../_lib/dashboard.js';
import { dashboardCsv, dashboardMarkdown } from '../_lib/views.js';

export default handler('admin/export', ['GET'], async (req, res) => {
  await requireAdmin(req);
  const q = getQuery(req);
  const w = await findWorkshop(q.get('w'));
  const view = await loadDashboard(w);
  const day = new Date().toISOString().slice(0, 10);
  if (q.get('format') === 'csv') return sendFile(res, `기능캔버스_${w.code}_${day}.csv`, 'text/csv', dashboardCsv(view));
  sendFile(res, `기능캔버스_${w.code}_${day}.md`, 'text/markdown', dashboardMarkdown(view));
});
