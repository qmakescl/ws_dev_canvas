// Supabase(Postgres) 연결. 비밀 키는 Vercel 환경변수 SUPABASE_SECRET_KEY에만 있다.
// 비밀 키는 RLS를 거치지 않으므로, '누가 무엇을 볼 수 있나'는 각 API 함수가 직접 검사한다.
import { createClient } from '@supabase/supabase-js';
import { conflictError } from './db.js';

const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function check({ data, error, count }) {
  if (error) {
    if (error.code === '23505') throw conflictError();
    const e = new Error(`DB 오류: ${error.message}`);
    e.code = error.code;
    throw e;
  }
  return count !== undefined && count !== null && data === null ? count : data;
}

function applyWhere(q, where = {}) {
  for (const [k, v] of Object.entries(where)) {
    if (v === undefined) continue;
    if (v === null) q = q.is(k, null);
    else if (Array.isArray(v)) q = q.in(k, v.length ? v : ['00000000-0000-0000-0000-000000000000']);
    else if (typeof v === 'object') {
      if ('gte' in v) q = q.gte(k, v.gte);
      if ('lt' in v) q = q.lt(k, v.lt);
    } else q = q.eq(k, v);
  }
  return q;
}

export async function list(table, where = {}, { order, desc = false, limit } = {}) {
  let q = applyWhere(sb.from(table).select('*'), where);
  if (order) q = q.order(order, { ascending: !desc });
  if (limit) q = q.limit(limit);
  return check(await q);
}

export async function get(table, where) {
  return (await list(table, where, { limit: 1 }))[0] || null;
}

export async function count(table, where = {}) {
  const res = await applyWhere(sb.from(table).select('*', { count: 'exact', head: true }), where);
  if (res.error) check(res);
  return res.count || 0;
}

export async function insert(table, rowOrRows) {
  const rows = check(await sb.from(table).insert(rowOrRows).select('*'));
  return Array.isArray(rowOrRows) ? rows : rows[0];
}

export async function update(table, where, fields) {
  if (!Object.keys(where).length) throw new Error('조건 없는 update는 하지 않습니다');
  const rows = check(await applyWhere(sb.from(table).update(fields), where).select('id'));
  return rows.length;
}

export async function upsert(table, rows) {
  if (rows.length) check(await sb.from(table).upsert(rows, { onConflict: 'id' }));
}

export async function remove(table, where) {
  if (!Object.keys(where).length) throw new Error('조건 없는 delete는 하지 않습니다');
  const rows = check(await applyWhere(sb.from(table).delete(), where).select('id'));
  return rows.length;
}
