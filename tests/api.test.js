// API 흐름 테스트 — 메모리 DB로 로컬 서버를 띄우고 실제 HTTP 요청을 보낸다.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.DB_DRIVER = 'memory';
const PORT = 3998;
const BASE = `http://localhost:${PORT}`;
let server;

before(async () => {
  const mod = await import('../scripts/dev-server.js');
  await mod.ready;
  server = mod.default;
  delete process.env.LOCAL_HTTP_COOKIES; // 테스트는 배포(https)와 같은 쿠키를 검사한다
  await new Promise((r) => server.listen(PORT, r));
});
after(() => server.close());

// 쿠키를 기억하는 간단한 브라우저 흉내
function client(origin = BASE) {
  const jar = {};
  const call = async (method, path, body) => {
    const headers = { Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
    if (method !== 'GET' && origin) headers.Origin = origin;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(BASE + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      const k = pair.slice(0, i);
      if (/Max-Age=0/.test(c)) delete jar[k]; else jar[k] = pair.slice(i + 1);
    }
    const ct = res.headers.get('content-type') || '';
    return { status: res.status, data: ct.includes('json') ? await res.json() : await res.text(), headers: res.headers, jar };
  };
  return {
    get: (p) => call('GET', p), post: (p, b) => call('POST', p, b ?? {}),
    patch: (p, b) => call('PATCH', p, b ?? {}), del: (p) => call('DELETE', p),
  };
}

async function adminClient() {
  const a = client();
  const r = await a.post('/api/admin/session', { action: 'login', username: 'admin', password: 'local-admin-pass' });
  assert.equal(r.status, 200);
  return a;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let CODE;

test('관리자: 로그인 쿠키는 HttpOnly·Secure·SameSite=Strict, 틀린 비밀번호는 같은 문구', async () => {
  const a = client();
  const bad = await a.post('/api/admin/session', { action: 'login', username: 'admin', password: 'wrong-password' });
  assert.equal(bad.status, 401);
  const noUser = await a.post('/api/admin/session', { action: 'login', username: 'nobody', password: 'wrong-password' });
  assert.equal(noUser.data.error, bad.data.error);
  const ok = await a.post('/api/admin/session', { action: 'login', username: 'admin', password: 'local-admin-pass' });
  assert.equal(ok.status, 200);
  const cookie = ok.headers.getSetCookie().join(';');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Strict/);
  assert.equal((await a.get('/api/admin/session')).status, 200);
});

test('관리자 API는 로그인 없이 401, 다른 출처의 쓰기 요청은 403', async () => {
  assert.equal((await client().get('/api/admin/workshops')).status, 401);
  assert.equal((await client().get('/api/admin/dashboard?w=DEMO')).status, 401);
  const evil = client('https://evil.example');
  assert.equal((await evil.post('/api/admin/session', { action: 'login', username: 'admin', password: 'local-admin-pass' })).status, 403);
});

test('워크숍 만들기 — 기본 예시 대분류 4개, 코드 중복 거절', async () => {
  const a = await adminClient();
  const r = await a.post('/api/admin/workshops', { action: 'create', title: '테스트 워크숍', code: 'test-1' });
  assert.equal(r.status, 201);
  CODE = r.data.workshop.code;
  assert.equal(CODE, 'TEST-1');
  assert.deepEqual(r.data.workshop.example_categories, ['로그인', '측정·응답', '결과·피드백', '데이터·관리']);
  assert.equal((await a.post('/api/admin/workshops', { action: 'create', title: 'x', code: 'TEST-1' })).status, 409);
  const u = await a.post('/api/admin/workshops', { action: 'update', code: CODE, example_categories: ['로그인', '측정', '측정 '] });
  assert.deepEqual(u.data.workshop.example_categories, ['로그인', '측정']);
});

test('참가자: 입장 → 대분류·포스트잇 입력·수정·삭제, 남의 것은 안 보임', async () => {
  const p1 = client();
  const p2 = client();
  assert.equal((await p1.post('/api/join', { code: CODE, nickname: '별빛' })).status, 201);
  assert.equal((await p2.post('/api/join', { code: CODE, nickname: ' 별빛 ' })).status, 409);
  assert.equal((await p2.post('/api/join', { code: CODE, nickname: '도토리' })).status, 201);
  assert.equal((await p1.get(`/api/workshop?code=${CODE}`)).data.joined, true);

  let r = await p1.post('/api/categories', { code: CODE, name: '로그인' });
  assert.equal(r.status, 201);
  const cat = r.data.categories[0];
  await wait(1050);
  // 대상 사용자 없이는 붙일 수 없다
  assert.equal((await p1.post('/api/notes', { code: CODE, category_id: cat.id, title: '아이디로 가입' })).status, 400);
  await wait(1050);
  assert.equal((await p1.post('/api/notes', { code: CODE, category_id: cat.id, title: '아이디로 가입', audiences: ['root'] })).status, 400);
  await wait(1050);
  r = await p1.post('/api/notes', { code: CODE, category_id: cat.id, title: '아이디로 가입', body: '학번', audiences: ['visitor', 'user', 'user'] });
  assert.equal(r.status, 201);
  assert.deepEqual(r.data.notes[0].audiences, ['user', 'visitor']); // 정해진 순서, 중복 제거
  assert.deepEqual(r.data.categories[0].audiences, ['user', 'visitor']);
  const note = r.data.notes[0];
  assert.equal((await p1.post('/api/notes', { code: CODE, category_id: cat.id, title: '너무 빠름', audiences: ['user'] })).status, 429);
  // 대분류의 대상 사용자 = 소분류들의 합
  await wait(1050);
  r = await p1.post('/api/notes', { code: CODE, category_id: cat.id, title: '관리자 승인', audiences: ['admin', 'staff'] });
  assert.deepEqual(r.data.categories[0].audiences, ['admin', 'staff', 'user', 'visitor']);
  r = await p1.del(`/api/notes?code=${CODE}&id=${r.data.notes[1].id}`);
  assert.deepEqual(r.data.categories[0].audiences, ['user', 'visitor']);
  assert.equal((await p1.patch('/api/notes', { code: CODE, id: note.id, audiences: [] })).status, 400);

  r = await p1.patch('/api/notes', { code: CODE, id: note.id, title: '아이디·비밀번호로 가입', audiences: ['user'] });
  assert.equal(r.data.notes[0].title, '아이디·비밀번호로 가입');
  assert.deepEqual(r.data.categories[0].audiences, ['user']);
  r = await p1.patch('/api/notes', { code: CODE, tagline: '스트레스 자가점검' });
  assert.equal(r.data.me.tagline, '스트레스 자가점검');

  // p2는 p1의 포스트잇을 보거나 고치거나 지울 수 없다
  r = await p2.get(`/api/notes?code=${CODE}`);
  assert.equal(r.data.notes.length, 0);
  assert.equal((await p2.patch('/api/notes', { code: CODE, id: note.id, title: '해킹' })).status, 404);
  assert.equal((await p2.del(`/api/notes?code=${CODE}&id=${note.id}`)).status, 404);
  assert.equal((await p2.del(`/api/categories?code=${CODE}&id=${cat.id}`)).status, 404);

  // 같은 이름 대분류 거절(공백 무시)
  await wait(1050);
  assert.equal((await p1.post('/api/categories', { code: CODE, name: '로 그 인' })).status, 409);
  const md = await p1.get(`/api/notes?code=${CODE}&format=md`);
  assert.match(md.data, /## 로그인\n대상 사용자: 일반사용자\n\n- 아이디·비밀번호로 가입 \[일반사용자\] — 학번/);
  assert.match(md.headers.get('content-disposition'), /attachment/);
});

test('대시보드: 열·그룹·참가자 대분류에 대상 사용자 합이 실린다', async () => {
  const a = await adminClient();
  const d = (await a.get('/api/admin/dashboard?w=DEMO')).data;
  const col = d.columns.find((c) => c.name === '데이터');
  assert.deepEqual(col.audiences, ['admin', 'staff']);
  assert.deepEqual(col.categories[0].audiences, ['admin', 'staff']);
  const csv = await a.get('/api/admin/export?w=DEMO&format=csv');
  assert.match(csv.data, /대상_사용자/);
  assert.match(csv.data, /CSV 내려받기,연구자만,관리자,/);
});

test('대시보드: 같은 이름 대분류는 한 열로 자동 배치, 다른 이름은 다른 열', async () => {
  const a = await adminClient();
  const p3 = client();
  await p3.post('/api/join', { code: CODE, nickname: '파랑새' });
  await p3.post('/api/categories', { code: CODE, name: '로그인 ' });
  await wait(1050);
  await p3.post('/api/categories', { code: CODE, name: '회원가입' });
  const d = (await a.get(`/api/admin/dashboard?w=${CODE}`)).data;
  assert.deepEqual(d.columns.map((c) => c.name), ['로그인', '회원가입']);
  assert.equal(d.columns[0].categories.length, 2);
});

test('열 합치기 → 같은 이름 새 대분류도 따라감 → 빼기 → 되돌리기', async () => {
  const a = await adminClient();
  let d = (await a.get(`/api/admin/dashboard?w=${CODE}`)).data;
  const [login, signup] = d.columns;
  d = (await a.post('/api/admin/arrange', { w: CODE, action: 'merge_columns', column_ids: [login.id, signup.id], name: '로그인·계정' })).data;
  assert.equal(d.columns.length, 1);
  assert.equal(d.columns[0].name, '로그인·계정');
  assert.equal(d.columns[0].categories.length, 3);
  assert.equal(d.can_undo, true);

  // 새 참가자가 '회원가입'을 만들면 합친 열로 들어간다
  const p4 = client();
  await p4.post('/api/join', { code: CODE, nickname: '모래시계' });
  await p4.post('/api/categories', { code: CODE, name: '회원가입' });
  d = (await a.get(`/api/admin/dashboard?w=${CODE}`)).data;
  assert.equal(d.columns.length, 1);
  assert.equal(d.columns[0].categories.length, 4);

  // 하나 빼기 → 새 열
  const one = d.columns[0].categories.find((c) => c.nickname === '모래시계');
  d = (await a.post('/api/admin/arrange', { w: CODE, action: 'detach_category', category_id: one.id })).data;
  assert.equal(d.columns.length, 2);
  // 되돌리기 → 다시 한 열, 두 번째 되돌리기는 없음
  d = (await a.post('/api/admin/arrange', { w: CODE, action: 'undo' })).data;
  assert.equal(d.columns.length, 1);
  assert.equal(d.can_undo, false);
  assert.equal((await a.post('/api/admin/arrange', { w: CODE, action: 'undo' })).status, 400);
});

test('포스트잇 합치기 → 하나 빼기 → 1장 남으면 자동 해제, 결론과 공개 결과', async () => {
  const a = await adminClient();
  // DEMO 워크숍(시드)을 쓴다: 대분류 이름이 서로 다른 참가자 4명
  let d = (await a.get('/api/admin/dashboard?w=DEMO')).data;
  const find = (t) => d.notes.find((n) => n.title === t);
  const n1 = find('아이디·비밀번호로 가입');
  const n2 = find('회원가입');
  const n3 = find('학교 이메일 인증');
  d = (await a.post('/api/admin/arrange', { w: 'DEMO', action: 'merge_notes', items: [{ type: 'note', id: n1.id }, { type: 'note', id: n2.id }], label: '회원가입' })).data;
  assert.equal(d.groups.length, 1);
  const g = d.groups[0];
  assert.equal(g.notes.length, 2);
  // 그룹에 낱장을 더 넣기
  d = (await a.post('/api/admin/arrange', { w: 'DEMO', action: 'merge_notes', items: [{ type: 'group', id: g.id }, { type: 'note', id: n3.id }] })).data;
  assert.equal(d.groups[0].notes.length, 3);
  // 결론
  d = (await a.post('/api/admin/notes', { w: 'DEMO', action: 'decision', type: 'group', id: g.id, decision: 'adopt' })).data;
  assert.equal(d.groups[0].decision, 'adopt');
  assert.equal((await a.post('/api/admin/notes', { w: 'DEMO', action: 'decision', type: 'note', id: n1.id, decision: 'drop' })).status, 400);
  // 빼기 두 번 → 1장 남아 그룹 자동 해제
  d = (await a.post('/api/admin/arrange', { w: 'DEMO', action: 'remove_from_group', note_id: n3.id })).data;
  assert.equal(d.groups[0].notes.length, 2);
  d = (await a.post('/api/admin/arrange', { w: 'DEMO', action: 'remove_from_group', note_id: n2.id })).data;
  assert.equal(d.groups.length, 0);
  assert.ok(d.notes.every((n) => !n.group_id));
  // 되돌리기 → 그룹(2장)이 돌아옴
  d = (await a.post('/api/admin/arrange', { w: 'DEMO', action: 'undo' })).data;
  assert.equal(d.groups.length, 1);
  assert.equal(d.groups[0].notes.length, 2);
  assert.equal(d.groups[0].decision, 'adopt');
});

test('결과 공개: 비공개면 403, 공개면 닉네임·원문 없이 대표 이름·수만', async () => {
  const a = await adminClient();
  const p = client();
  // DEMO는 작성 받는 중이라 입장 가능
  assert.equal((await p.post('/api/join', { code: 'DEMO', nickname: '구경꾼' })).status, 201);
  assert.equal((await p.get('/api/result?code=DEMO')).status, 403);
  assert.equal((await client().get('/api/result?code=DEMO')).status, 401);
  await a.post('/api/admin/workshops', { action: 'update', code: 'DEMO', is_public: true });
  const r = await p.get('/api/result?code=DEMO');
  assert.equal(r.status, 200);
  const json = JSON.stringify(r.data);
  for (const secret of ['별빛', '도토리', '학번으로', '휴대폰에서 스크롤 없이 응답', 'participant_id', 'nickname']) {
    assert.ok(!json.includes(secret), `결과에 ${secret}가 들어 있음`);
  }
  const all = r.data.columns.flatMap((c) => c.items);
  const g = all.find((i) => i.label === '회원가입' && i.count === 2 && i.decision === 'adopt');
  assert.ok(g);
  assert.deepEqual(g.audiences, ['staff', 'user']); // 묶인 두 장의 대상 사용자 합
  assert.ok(r.data.columns.every((c) => Array.isArray(c.audiences)));
});

test('숨긴 포스트잇은 결과에서 빠지고, 마감하면 참가자는 쓸 수 없다', async () => {
  const a = await adminClient();
  let d = (await a.get('/api/admin/dashboard?w=DEMO')).data;
  const n = d.notes.find((x) => x.title === '문항 수정 화면');
  await a.post('/api/admin/notes', { w: 'DEMO', action: 'hide', note_id: n.id, hidden: true });
  const p = client();
  await p.post('/api/join', { code: 'DEMO', nickname: '나중손님' });
  const r = await p.get('/api/result?code=DEMO');
  assert.ok(!JSON.stringify(r.data).includes('문항 수정 화면'));

  await a.post('/api/admin/workshops', { action: 'update', code: 'DEMO', is_open: false });
  assert.equal((await p.post('/api/categories', { code: 'DEMO', name: '새 칸' })).status, 403);
  assert.equal((await client().post('/api/join', { code: 'DEMO', nickname: '늦은손님' })).status, 403);
  assert.equal((await p.get('/api/notes?code=DEMO')).status, 200);
});

test('참가자 대분류 삭제는 포스트잇도 함께 지우고, 빈 열은 사라진다', async () => {
  const a = await adminClient();
  const r0 = await a.post('/api/admin/workshops', { action: 'create', title: '삭제 시험', code: 'DEL-1' });
  assert.equal(r0.status, 201);
  const p = client();
  await p.post('/api/join', { code: 'DEL-1', nickname: '하나' });
  const c = (await p.post('/api/categories', { code: 'DEL-1', name: '혼자만' })).data.categories[0];
  await wait(1050);
  await p.post('/api/notes', { code: 'DEL-1', category_id: c.id, title: '기능', audiences: ['user'] });
  let d = (await a.get('/api/admin/dashboard?w=DEL-1')).data;
  assert.equal(d.columns.length, 1);
  const r = await p.del(`/api/categories?code=DEL-1&id=${c.id}`);
  assert.equal(r.data.notes.length, 0);
  d = (await a.get('/api/admin/dashboard?w=DEL-1')).data;
  assert.equal(d.columns.length, 0);
  assert.equal(d.notes.length, 0);
});

test('내보내기 CSV·MD, 워크숍 삭제는 코드 확인 필요', async () => {
  const a = await adminClient();
  const csv = await a.get('/api/admin/export?w=DEMO&format=csv');
  assert.equal(csv.status, 200);
  assert.match(csv.data, /대시보드_대분류,그룹/);
  const md = await a.get('/api/admin/export?w=DEMO&format=md');
  assert.match(md.data, /# 기능 캔버스 정리 — 시연용 워크숍/);
  assert.equal((await a.del('/api/admin/workshops?code=DEL-1&confirm=WRONG')).status, 400);
  assert.equal((await a.del('/api/admin/workshops?code=DEL-1&confirm=del-1')).status, 200);
  assert.equal((await a.get('/api/admin/dashboard?w=DEL-1')).status, 404);
});

test('기능 구성 .md: 확정만 F코드로, 보류·제외는 따로, 닉네임·미정·숨김은 없다', async () => {
  const a = await adminClient();
  let d = (await a.get('/api/admin/dashboard?w=DEMO')).data;
  const loose = d.notes.filter((n) => !n.group_id && !n.decision);
  const [hold, drop, adoptHidden, undecided] = loose;
  await a.post('/api/admin/notes', { w: 'DEMO', action: 'decision', type: 'note', id: hold.id, decision: 'hold' });
  await a.post('/api/admin/notes', { w: 'DEMO', action: 'decision', type: 'note', id: drop.id, decision: 'drop' });
  await a.post('/api/admin/notes', { w: 'DEMO', action: 'decision', type: 'note', id: adoptHidden.id, decision: 'adopt' });
  d = (await a.post('/api/admin/notes', { w: 'DEMO', action: 'hide', note_id: adoptHidden.id, hidden: true })).data;
  const adopted = d.groups.filter((g) => g.decision === 'adopt');
  assert.ok(adopted.length >= 1);

  const r = await a.get('/api/admin/export?w=DEMO&format=spec');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /markdown/);
  assert.match(decodeURIComponent(r.headers.get('content-disposition')), /기능구성_DEMO_/);
  const md = r.data;
  assert.match(md, /^# 기능 구성 — 시연용 워크숍/);
  assert.match(md, /## 확정 기능/);
  assert.match(md, /#### F\d+-1\. /);
  for (const g of adopted) assert.ok(md.includes(g.label), g.label);
  assert.match(md, /## 보류/);
  assert.ok(md.split('## 보류')[1].includes(hold.title));
  assert.match(md, /## 제외/);
  assert.ok(md.split('## 제외')[1].includes(drop.title));
  assert.ok(!md.includes(adoptHidden.title), '숨긴 포스트잇은 빠진다');
  assert.ok(!md.includes(undecided.title), '미정은 빠진다');
  for (const p of d.participants) assert.ok(!md.includes(p.nickname), `닉네임 ${p.nickname}`);
});

test('비밀번호 변경: 규칙 검사, 바꾸면 다른 세션이 끊긴다', async () => {
  const a = await adminClient();
  const b = await adminClient();
  assert.equal((await a.post('/api/admin/session', { action: 'password', current: 'local-admin-pass', next: 'short' })).status, 400);
  assert.equal((await a.post('/api/admin/session', { action: 'password', current: 'wrong', next: 'a-new-long-password' })).status, 400);
  assert.equal((await a.post('/api/admin/session', { action: 'password', current: 'local-admin-pass', next: 'a-new-long-password' })).status, 200);
  assert.equal((await a.get('/api/admin/session')).status, 200); // 바꾼 기기는 새 세션
  assert.equal((await b.get('/api/admin/session')).status, 401); // 다른 기기는 끊김
  // 원래대로
  await a.post('/api/admin/session', { action: 'password', current: 'a-new-long-password', next: 'local-admin-pass' });
});

test('로그인 5회 실패하면 잠긴다', async () => {
  const a = client();
  for (let i = 0; i < 5; i++) await a.post('/api/admin/session', { action: 'login', username: 'locktest', password: 'wrong-password' });
  const r = await a.post('/api/admin/session', { action: 'login', username: 'locktest', password: 'wrong-password' });
  assert.equal(r.status, 429);
});
