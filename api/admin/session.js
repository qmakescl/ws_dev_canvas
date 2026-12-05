// 관리자 세션(1인 운영)
//   GET                                   내 정보 + 최근 로그인 기록 10건 (로그인 안 됐으면 401)
//   POST {action:'login', username, password}
//   POST {action:'password', current, next}  비밀번호 변경 → 다른 기기 세션 모두 끊고 이 기기는 새로 로그인
//   DELETE                                로그아웃
import { handler, sendJson, readJson, fail, clientIp } from '../_lib/http.js';
import { getDb } from '../_lib/db.js';
import { audit } from '../_lib/common.js';
import {
  requireAdmin, verifyPassword, hashPassword, checkPasswordRule, isLocked, recordAttempt,
  startAdminSession, endAdminSession, endAllAdminSessions, LOCK_MINUTES,
} from '../_lib/auth.js';

const GENERIC = '아이디 또는 비밀번호가 다릅니다';

export default handler('admin/session', ['GET', 'POST', 'DELETE'], async (req, res) => {
  const db = await getDb();
  if (req.method === 'GET') {
    const admin = await requireAdmin(req);
    const logins = await db.list('cv_login_attempts', { username: admin.username }, { order: 'created_at', desc: true, limit: 10 });
    return sendJson(res, 200, {
      username: admin.username,
      recent_logins: logins.map((l) => ({ at: l.created_at, ip: l.ip, succeeded: l.succeeded })),
    });
  }
  if (req.method === 'DELETE') {
    await endAdminSession(req, res);
    return sendJson(res, 200, { ok: true });
  }

  const body = await readJson(req);
  if (body.action === 'login') {
    const username = String(body.username || '').trim();
    const ip = clientIp(req);
    if (await isLocked(username, ip)) throw fail(429, `로그인 실패가 많아 ${LOCK_MINUTES}분 동안 잠겼어요`);
    const admin = await db.get('cv_admin', {});
    const ok = Boolean(admin && admin.username === username && (await verifyPassword(body.password, admin.password_hash)));
    if (!admin) await verifyPassword(body.password, 'scrypt$00$00'); // 계정이 없을 때도 비슷한 시간이 걸리게
    await recordAttempt(username, ip, ok);
    if (!ok) throw fail(401, GENERIC);
    await startAdminSession(res);
    await audit('login', { target: username });
    return sendJson(res, 200, { username });
  }

  if (body.action === 'password') {
    const admin = await requireAdmin(req);
    if (!(await verifyPassword(body.current, admin.password_hash))) throw fail(400, '현재 비밀번호가 다릅니다');
    const problem = checkPasswordRule(body.next, admin.username);
    if (problem) throw fail(400, problem);
    if (body.next === body.current) throw fail(400, '지금과 다른 비밀번호를 써 주세요');
    await db.update('cv_admin', { id: admin.id }, { password_hash: await hashPassword(body.next), updated_at: new Date().toISOString() });
    await endAllAdminSessions();
    await startAdminSession(res);
    await audit('password_change', { target: admin.username });
    return sendJson(res, 200, { ok: true });
  }
  throw fail(400, '알 수 없는 요청이에요');
});
