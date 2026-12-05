// API 함수들이 함께 쓰는 워크숍 찾기·기록 도구
import { getDb } from './db.js';
import { fail } from './http.js';
import { workshopCode } from './validate.js';

export const DEFAULT_EXAMPLES = ['로그인', '측정·응답', '결과·피드백', '데이터·관리'];

export async function findWorkshop(code, { required = true } = {}) {
  const db = await getDb();
  let c;
  try { c = workshopCode(code); } catch { if (required) throw fail(404, '워크숍을 찾을 수 없어요'); return null; }
  const w = await db.get('cv_workshops', { code: c });
  if (!w && required) throw fail(404, '워크숍을 찾을 수 없어요');
  return w;
}

// 관리 기록. 정리 동작(arrange)은 before/created를 남겨 되돌리기에 쓴다.
export async function audit(action, { workshopId = null, target = null, before = null, detail = null } = {}) {
  const db = await getDb();
  await db.insert('cv_audit_log', { workshop_id: workshopId, action, target, before, detail });
}

// 가장 최근 정리 동작이 아직 되돌리지 않은 것이면 그것을 돌려준다(되돌리기는 1회만)
export async function lastUndoable(workshopId) {
  const db = await getDb();
  const [last] = await db.list('cv_audit_log', { workshop_id: workshopId, action: ARRANGE_ACTIONS }, { order: 'seq', desc: true, limit: 1 });
  return last && !last.detail?.undone ? last : null;
}

export const ARRANGE_LABELS = {
  merge_columns: '열 합치기', rename_column: '열 이름 바꾸기', move_column: '열 순서 바꾸기',
  detach_category: '대분류 빼기', move_category: '대분류 옮기기',
  merge_notes: '포스트잇 합치기', rename_group: '그룹 이름 바꾸기', set_group_column: '그룹 열 바꾸기',
  remove_from_group: '그룹에서 빼기', dissolve_group: '그룹 풀기',
};
export const ARRANGE_ACTIONS = Object.keys(ARRANGE_LABELS);
