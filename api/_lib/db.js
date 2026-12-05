// DB 연결 선택. 배포는 Supabase, 로컬 연습(npm run dev)과 테스트는 메모리 DB.
// 두 드라이버(db-supabase.js, db-memory.js)는 같은 함수를 가진다:
//   list(table, where, {order, desc, limit})  get(table, where)  count(table, where)
//   insert(table, rowOrRows)  update(table, where, fields)  upsert(table, rows)  remove(table, where)
// where: { 열: 값 } — 값이 배열이면 그중 하나, null이면 비어 있음, { gte, lt }면 범위.
// 같은 값이 이미 있으면(고유 제약) err.code === 'conflict' 오류를 던진다.

let driver;

export async function getDb() {
  if (!driver) {
    if (process.env.DB_DRIVER === 'memory') {
      driver = await import('./db-memory.js');
    } else {
      if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) {
        throw new Error('SUPABASE_URL 또는 SUPABASE_SECRET_KEY 환경변수가 없습니다');
      }
      driver = await import('./db-supabase.js');
    }
  }
  return driver;
}

export function conflictError(message = '이미 있는 값입니다') {
  return Object.assign(new Error(message), { code: 'conflict' });
}
