// 로컬 연습용 서버: npm run dev → http://localhost:3000
// Vercel이 하는 일(정적 파일 제공 + /api/* 를 api/ 폴더의 함수로 연결)을 흉내 낸다.
// .env.local에 SUPABASE_URL이 없으면 메모리 DB를 쓰고(서버를 끄면 자료가 사라짐), 시연용 워크숍 DEMO와
// 로컬 전용 관리자 계정(admin / local-admin-pass)을 만든다.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT) || 3000;
if (!process.env.SUPABASE_URL) process.env.DB_DRIVER = 'memory';
// 로컬은 https가 아니므로 쿠키에서 Secure를 뺀다(배포에서는 항상 Secure).
process.env.LOCAL_HTTP_COOKIES = '1';

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const BLOCKED = /^\/(api\/_lib|scripts|tests|sql|node_modules|\.)/;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/_')) {
      const file = path.join(root, `${url.pathname.replace(/\/$/, '')}.js`);
      if (!file.startsWith(path.join(root, 'api'))) throw new Error('blocked');
      await stat(file);
      const mod = await import(pathToFileURL(file).href);
      return await mod.default(req, res);
    }
    if (BLOCKED.test(url.pathname)) throw new Error('blocked');
    let file = path.join(root, decodeURIComponent(url.pathname));
    if (!file.startsWith(root)) throw new Error('blocked');
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.end(await readFile(file));
  } catch {
    res.statusCode = 404;
    res.end('Not found');
  }
});

export const ready = (async () => {
  if (process.env.DB_DRIVER === 'memory' && !process.env.NO_SEED) {
    const { getDb } = await import('../api/_lib/db.js');
    const { hashPassword } = await import('../api/_lib/auth.js');
    const { seedDemo } = await import('./demo-data.js');
    const db = await getDb();
    if (!(await db.get('cv_admin', {}))) {
      await db.insert('cv_admin', { username: 'admin', password_hash: await hashPassword('local-admin-pass'), updated_at: new Date().toISOString() });
    }
    await seedDemo(db);
  }
})();

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  await ready;
  server.listen(port, () => {
    console.log(`[로컬] http://localhost:${port}  참가자 입장: /?w=DEMO  관리자: /admin/`);
    if (process.env.DB_DRIVER === 'memory') console.log('[로컬] 메모리 DB — 관리자 admin / local-admin-pass (로컬 전용, 서버를 끄면 자료가 사라짐)');
  });
}
export default server;
