// 관리자 계정 만들기·비밀번호 재설정(1인 운영). 비밀번호는 터미널에서 입력받고 해시만 DB에 저장한다.
//   npm run admin:create   계정이 없을 때 한 번
//   npm run admin:reset    비밀번호를 잊었을 때 — 모든 로그인 세션을 끊는다
// .env.local의 SUPABASE_URL·SUPABASE_SECRET_KEY로 접속한다.
import readline from 'node:readline';
import { getDb } from '../api/_lib/db.js';
import { hashPassword, checkPasswordRule, endAllAdminSessions } from '../api/_lib/auth.js';
import { audit } from '../api/_lib/common.js';

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(s); }; // 입력한 글자를 화면에 보이지 않게
    }
    rl.question(question, (answer) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(answer); });
  });
}

async function askPassword(username) {
  for (;;) {
    const p1 = await ask('새 비밀번호(10자 이상): ', { hidden: true });
    const problem = checkPasswordRule(p1, username);
    if (problem) { console.log(`  ✗ ${problem}`); continue; }
    const p2 = await ask('한 번 더: ', { hidden: true });
    if (p1 !== p2) { console.log('  ✗ 두 번 입력한 값이 달라요'); continue; }
    return p1;
  }
}

const mode = process.argv[2];
const db = await getDb();
const existing = await db.get('cv_admin', {});

if (mode === 'create') {
  if (existing) { console.error(`이미 관리자 계정(${existing.username})이 있어요. 비밀번호를 바꾸려면 npm run admin:reset`); process.exit(1); }
  const username = (await ask('관리자 아이디(영문·숫자 4–20자): ')).trim();
  if (!/^[A-Za-z0-9]{4,20}$/.test(username)) { console.error('아이디 형식이 올바르지 않아요'); process.exit(1); }
  const password = await askPassword(username);
  await db.insert('cv_admin', { username, password_hash: await hashPassword(password), updated_at: new Date().toISOString() });
  await audit('admin_create', { target: username });
  console.log(`관리자 계정 ${username}을(를) 만들었어요.`);
} else if (mode === 'reset') {
  if (!existing) { console.error('관리자 계정이 없어요. 먼저 npm run admin:create'); process.exit(1); }
  console.log(`관리자 계정: ${existing.username}`);
  const password = await askPassword(existing.username);
  await db.update('cv_admin', { id: existing.id }, { password_hash: await hashPassword(password), updated_at: new Date().toISOString() });
  await endAllAdminSessions();
  await audit('password_reset', { target: existing.username });
  console.log('비밀번호를 재설정하고 모든 로그인 세션을 끊었어요.');
} else {
  console.error('사용법: node scripts/admin-account.js create|reset');
  process.exit(1);
}
