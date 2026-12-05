// 메모리 DB — 로컬 연습(npm run dev)과 테스트용. 서버를 끄면 모두 사라진다.
// db-supabase.js와 같은 함수를 가지므로 API 코드는 어느 쪽인지 모른 채 동작한다.
import crypto from 'node:crypto';
import { conflictError } from './db.js';

let tables = {};
let seq = 0;
const UNIQUE = {
  cv_admin: [['username']],
  cv_workshops: [['code']],
  cv_participants: [['workshop_id', 'nickname_key'], ['token_hash']],
  cv_categories: [['participant_id', 'name_key']],
  cv_admin_sessions: [['token_hash']],
};
const clone = (o) => structuredClone(o);
const t = (name) => (tables[name] ||= []);

function matches(row, where = {}) {
  for (const [k, v] of Object.entries(where)) {
    if (v === undefined) continue;
    if (v === null) { if (row[k] != null) return false; continue; }
    if (Array.isArray(v)) { if (!v.includes(row[k])) return false; continue; }
    if (typeof v === 'object') {
      if ('gte' in v && !(row[k] >= v.gte)) return false;
      if ('lt' in v && !(row[k] < v.lt)) return false;
      continue;
    }
    if (row[k] !== v) return false;
  }
  return true;
}

function checkUnique(table, row, ignoreId) {
  for (const cols of UNIQUE[table] || []) {
    if (cols.some((c) => row[c] == null)) continue;
    if (t(table).some((r) => r.id !== ignoreId && cols.every((c) => r[c] === row[c]))) throw conflictError();
  }
}

export async function list(table, where = {}, { order, desc = false, limit } = {}) {
  let rows = t(table).filter((r) => matches(r, where)).map(clone);
  if (order) rows.sort((a, b) => (a[order] < b[order] ? -1 : a[order] > b[order] ? 1 : 0) * (desc ? -1 : 1));
  return limit ? rows.slice(0, limit) : rows;
}

export async function get(table, where) {
  return (await list(table, where))[0] || null;
}

export async function count(table, where = {}) {
  return t(table).filter((r) => matches(r, where)).length;
}

export async function insert(table, rowOrRows) {
  const rows = [].concat(rowOrRows).map((r) => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...clone(r) }));
  if (table === 'cv_audit_log') for (const r of rows) r.seq = ++seq; // Supabase의 identity 열 흉내
  for (const r of rows) checkUnique(table, r);
  t(table).push(...rows);
  return Array.isArray(rowOrRows) ? rows.map(clone) : clone(rows[0]);
}

export async function update(table, where, fields) {
  let n = 0;
  for (const r of t(table)) {
    if (!matches(r, where)) continue;
    checkUnique(table, { ...r, ...fields }, r.id);
    Object.assign(r, clone(fields));
    n++;
  }
  return n;
}

export async function upsert(table, rows) {
  for (const row of rows) {
    const cur = t(table).find((r) => r.id === row.id);
    if (cur) Object.assign(cur, clone(row));
    else t(table).push(clone(row));
  }
}

export async function remove(table, where) {
  const before = t(table).length;
  tables[table] = t(table).filter((r) => !matches(r, where));
  return before - tables[table].length;
}

// 테스트용
export function _reset() { tables = {}; }
