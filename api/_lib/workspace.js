// 워크숍 한 개의 정리 대상(열·그룹·대분류·포스트잇)을 통째로 읽어 와서 고친 뒤, 바뀐 행만 저장한다.
// 워크숍 하나의 자료는 수백 행 정도라 한 번에 읽는 편이 단순하고, 무엇이 바뀌었는지(되돌리기용 이전 상태)도 자동으로 남는다.
import crypto from 'node:crypto';

export const TABLES = ['cv_columns', 'cv_groups', 'cv_categories', 'cv_notes'];
// 저장 순서: 새 행은 참조되는 쪽(열·그룹)부터 넣고, 지울 때는 참조하는 쪽(포스트잇·대분류)부터 지운다
const INSERT_ORDER = TABLES;
const DELETE_ORDER = [...TABLES].reverse();

export class Workspace {
  constructor(db, workshopId, data) {
    this.db = db;
    this.workshopId = workshopId;
    this.rows = {};
    this.orig = {};
    this.created = {};
    this.deleted = {};
    for (const table of TABLES) {
      this.rows[table] = new Map(data[table].map((r) => [r.id, r]));
      this.orig[table] = new Map(data[table].map((r) => [r.id, structuredClone(r)]));
      this.created[table] = new Set();
      this.deleted[table] = new Map();
    }
  }

  static async load(db, workshopId) {
    const lists = await Promise.all(TABLES.map((t) => db.list(t, { workshop_id: workshopId })));
    return new Workspace(db, workshopId, Object.fromEntries(TABLES.map((t, i) => [t, lists[i]])));
  }

  all(table) { return [...this.rows[table].values()]; }
  get(table, id) { return this.rows[table].get(id) || null; }
  get columns() { return this.all('cv_columns'); }
  get groups() { return this.all('cv_groups'); }
  get categories() { return this.all('cv_categories'); }
  get notes() { return this.all('cv_notes'); }

  add(table, row) {
    const full = { id: crypto.randomUUID(), workshop_id: this.workshopId, created_at: new Date().toISOString(), ...row };
    this.rows[table].set(full.id, full);
    if (this.deleted[table].has(full.id)) this.deleted[table].delete(full.id); // 되돌리기로 되살리는 경우
    else this.created[table].add(full.id);
    return full;
  }

  set(table, id, fields) {
    const row = this.rows[table].get(id);
    if (row) Object.assign(row, fields);
    return row;
  }

  del(table, id) {
    if (!this.rows[table].has(id)) return;
    this.rows[table].delete(id);
    if (this.created[table].has(id)) this.created[table].delete(id);
    else this.deleted[table].set(id, this.orig[table].get(id));
  }

  // 바뀐 것을 저장하고, 되돌리기에 쓸 이전 상태를 돌려준다: { before: {표: [이전 행]}, created: {표: [id]} }
  async commit() {
    const before = {};
    const created = {};
    const updates = [];
    for (const table of TABLES) {
      before[table] = [];
      created[table] = [...this.created[table]];
      for (const [id, row] of this.rows[table]) {
        if (this.created[table].has(id)) continue;
        const old = this.orig[table].get(id);
        if (!old) { // 지웠던 행을 되살림
          updates.push({ table, id, insertBack: row });
          continue;
        }
        const patch = {};
        for (const k of Object.keys(row)) if (JSON.stringify(row[k]) !== JSON.stringify(old[k])) patch[k] = row[k];
        if (Object.keys(patch).length) {
          before[table].push(old);
          updates.push({ table, id, patch });
        }
      }
      for (const old of this.deleted[table].values()) before[table].push(old);
    }

    for (const table of INSERT_ORDER) {
      const rows = [...this.created[table]].map((id) => this.rows[table].get(id));
      const back = updates.filter((u) => u.table === table && u.insertBack).map((u) => u.insertBack);
      if (rows.length) await this.db.insert(table, rows);
      if (back.length) await this.db.upsert(table, back);
    }
    for (const u of updates) if (u.patch) await this.db.update(u.table, { id: u.id }, u.patch);
    for (const table of DELETE_ORDER) {
      const ids = [...this.deleted[table].keys()];
      if (ids.length) await this.db.remove(table, { id: ids });
    }

    // 저장한 상태를 새 기준으로
    for (const table of TABLES) {
      this.orig[table] = new Map([...this.rows[table]].map(([id, r]) => [id, structuredClone(r)]));
      this.created[table] = new Set();
      this.deleted[table] = new Map();
    }
    const changed = TABLES.some((t) => before[t].length || created[t].length);
    return { before, created, changed };
  }
}
