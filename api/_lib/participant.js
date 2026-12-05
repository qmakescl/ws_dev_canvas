// 참가자 쓰기 요청의 공통 준비: 워크숍 확인 → 입장 확인 → 작성 받는 중인지 → 너무 빠른 반복 요청 막기
import { getDb } from './db.js';
import { fail } from './http.js';
import { findWorkshop } from './common.js';
import { requireParticipant } from './auth.js';

const MIN_INTERVAL_MS = 1000; // 새로 만들기는 1초에 1건

export async function participantContext(req, code, { write = false, create = false } = {}) {
  const workshop = await findWorkshop(code);
  const participant = await requireParticipant(req, workshop);
  const db = await getDb();
  const nowIso = new Date().toISOString();
  if (write && !workshop.is_open) throw fail(403, '작성이 마감되었어요. 지금은 볼 수만 있어요');
  if (create && participant.last_write_at && Date.now() - Date.parse(participant.last_write_at) < MIN_INTERVAL_MS) {
    throw fail(429, '조금 천천히 눌러 주세요');
  }
  await db.update('cv_participants', { id: participant.id }, create ? { last_seen_at: nowIso, last_write_at: nowIso } : { last_seen_at: nowIso });
  return { workshop, participant, db };
}
