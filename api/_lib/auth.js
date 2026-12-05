// 로그인 상태 관리. 외부 인증 라이브러리 없이 Node 기본 crypto만 쓴다.
//
// 관리자: 아이디·비밀번호(scrypt 해시) → 무작위 토큰 → 토큰의 해시만 cv_admin_sessions에 저장, 원문은 HttpOnly 쿠키
// 참가자: 로그인 없음. 입장할 때 무작위 토큰을 워크숍별 쿠키로 주고, 해시를 cv_participants.token_hash에 저장
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { getDb } from './db.js';
import { parseCookies, setCookie, fail, clientIp } from './http.js';

const scrypt = promisify(crypto.scrypt);
export const ADMIN_COOKIE = 'cv_admin';
const ADMIN_LIFETIME = 12 * 3600;        // 12시간
const PARTICIPANT_LIFETIME = 30 * 86400; // 30일 — 워크숍 기간 동안 같은 브라우저에서 이어 쓰기
export const LOCK_LIMIT = 5;
export const LOCK_MINUTES = 5;

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const newToken = () => crypto.randomBytes(32).toString('base64url');

// ---------- 비밀번호 ----------
export async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = (await scrypt(password, salt, 64)).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export async function verifyPassword(password, stored) {
  const [, salt, hash] = String(stored || '').split('$');
  if (!salt || !hash) return false;
  const candidate = await scrypt(String(password), salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === candidate.length && crypto.timingSafeEqual(expected, candidate);
}

export function checkPasswordRule(password, username) {
  if (typeof password !== 'string' || password.length < 10) return '비밀번호는 10자 이상이어야 해요';
  if (password.length > 200) return '비밀번호가 너무 길어요';
  if (username && password.toLowerCase() === String(username).toLowerCase()) return '아이디와 같은 비밀번호는 쓸 수 없어요';
  return null;
}

// ---------- 관리자 로그인 잠금 ----------
// 같은 아이디 또는 같은 IP에서 최근 5분 동안 5회 실패하면 잠근다(그 아이디의 마지막 성공 이후 실패만 센다).
export async function isLocked(username, ip) {
  const db = await getDb();
  const since = new Date(Date.now() - LOCK_MINUTES * 60_000).toISOString();
  const byUser = await db.list('cv_login_attempts', { username, created_at: { gte: since } }, { order: 'created_at' });
  const lastOk = byUser.filter((a) => a.succeeded).pop();
  const userFails = byUser.filter((a) => !a.succeeded && (!lastOk || a.created_at > lastOk.created_at)).length;
  const ipFails = await db.count('cv_login_attempts', { ip, succeeded: false, created_at: { gte: since } });
  return userFails >= LOCK_LIMIT || ipFails >= LOCK_LIMIT;
}

export async function recordAttempt(username, ip, succeeded) {
  const db = await getDb();
  await db.insert('cv_login_attempts', { username: String(username).slice(0, 40), ip, succeeded });
}

// ---------- 관리자 세션 ----------
export async function startAdminSession(res) {
  const db = await getDb();
  const token = newToken();
  await db.insert('cv_admin_sessions', { token_hash: sha256(token), expires_at: new Date(Date.now() + ADMIN_LIFETIME * 1000).toISOString() });
  setCookie(res, ADMIN_COOKIE, token, ADMIN_LIFETIME, 'Strict');
}

export async function getAdmin(req) {
  const token = parseCookies(req)[ADMIN_COOKIE];
  if (!token) return null;
  const db = await getDb();
  const s = await db.get('cv_admin_sessions', { token_hash: sha256(token) });
  if (!s) return null;
  if (Date.parse(s.expires_at) < Date.now()) {
    await db.remove('cv_admin_sessions', { token_hash: s.token_hash });
    return null;
  }
  const admin = await db.get('cv_admin', {});
  return admin ? { id: admin.id, username: admin.username, password_hash: admin.password_hash, session: s } : null;
}

export async function requireAdmin(req) {
  const admin = await getAdmin(req);
  if (!admin) throw fail(401, '관리자 로그인이 필요해요');
  return admin;
}

export async function endAdminSession(req, res) {
  const token = parseCookies(req)[ADMIN_COOKIE];
  if (token) await (await getDb()).remove('cv_admin_sessions', { token_hash: sha256(token) });
  setCookie(res, ADMIN_COOKIE, '', 0, 'Strict');
}

// 비밀번호를 바꾸거나 재설정하면 모든 기기의 세션을 끊는다
export async function endAllAdminSessions() {
  const db = await getDb();
  await db.remove('cv_admin_sessions', { expires_at: { gte: '1970-01-01' } });
}

// ---------- 참가자 ----------
export const participantCookie = (code) => `cv_p_${code}`;

export function setParticipantCookie(res, code, token) {
  setCookie(res, participantCookie(code), token, PARTICIPANT_LIFETIME, 'Lax');
}

export async function getParticipant(req, workshop) {
  const token = parseCookies(req)[participantCookie(workshop.code)];
  if (!token) return null;
  const db = await getDb();
  return db.get('cv_participants', { workshop_id: workshop.id, token_hash: sha256(token) });
}

export async function requireParticipant(req, workshop) {
  const p = await getParticipant(req, workshop);
  if (!p) throw fail(401, '먼저 워크숍에 입장해 주세요');
  return p;
}

export { clientIp };
