// 공개 저장소에 비밀값이 올라가지 않도록 검사한다: npm run check:secrets (pre-commit 훅에서도 실행)
// 커밋하려고 올린(staged) 변경에서 키 모양 문자열을 찾는다. git이 없거나 staged가 없으면 추적 중인 파일 전체를 본다.
import { execSync } from 'node:child_process';

const PATTERNS = [
  [/sb_secret_[A-Za-z0-9_-]{10,}/, 'Supabase 비밀 키(sb_secret_…)'],
  [/eyJhbGciOi[A-Za-z0-9_-]{20,}/, 'JWT 형식 키(eyJ…)'],
  [/SUPABASE_SECRET_KEY\s*=\s*\S{8,}/, 'SUPABASE_SECRET_KEY 값'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, '개인 키'],
];
const run = (cmd) => { try { return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return ''; } };

let text = run('git diff --cached -U0 --no-color');
let source = 'staged 변경';
if (!text.trim()) {
  const files = run('git ls-files').split('\n').filter((f) => f && !f.startsWith('node_modules/'));
  text = files.map((f) => run(`git show :${JSON.stringify(f)}`).split('\n').map((l) => `+${l}`).join('\n')).join('\n');
  source = '추적 중인 파일';
}
const added = text.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++') && !l.includes('check-secrets: ignore'));
const hits = [];
for (const line of added) for (const [re, label] of PATTERNS) if (re.test(line)) hits.push(`${label}: ${line.slice(0, 80)}`);
if (hits.length) {
  console.error(`✗ ${source}에서 비밀값으로 보이는 문자열을 찾았어요. 커밋하지 마세요.\n  ${hits.join('\n  ')}`);
  process.exit(1);
}
console.log(`✓ ${source}에서 비밀값을 찾지 못했어요`);
