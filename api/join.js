// POST /api/join {code, nickname} — 닉네임으로 입장. 비밀번호 없이, 이 브라우저에만 쿠키로 입장 표시를 남긴다.
import { handler, sendJson, readJson, fail } from './_lib/http.js';
import { getDb } from './_lib/db.js';
import { findWorkshop } from './_lib/common.js';
import { getParticipant, setParticipantCookie, newToken, sha256 } from './_lib/auth.js';
import { text, nameKey, LIMITS } from './_lib/validate.js';

export default handler('join', ['POST'], async (req, res) => {
  const body = await readJson(req);
  const w = await findWorkshop(body.code);
  const already = await getParticipant(req, w);
  if (already) return sendJson(res, 200, { nickname: already.nickname, code: w.code });
  if (!w.is_open) throw fail(403, '작성이 마감된 워크숍이에요');
  const nickname = text(body.nickname, LIMITS.nickname, '닉네임');
  const db = await getDb();
  const token = newToken();
  try {
    await db.insert('cv_participants', {
      workshop_id: w.id, nickname, nickname_key: nameKey(nickname), tagline: '',
      token_hash: sha256(token), last_seen_at: new Date().toISOString(), last_write_at: null,
    });
  } catch (err) {
    if (err.code === 'conflict') throw fail(409, '이미 쓰고 있는 닉네임이에요. 다른 닉네임을 골라 주세요');
    throw err;
  }
  setParticipantCookie(res, w.code, token);
  sendJson(res, 201, { nickname, code: w.code });
});
