// Supabase에 시연용 워크숍 DEMO를 (다시) 만든다: npm run seed:demo
import { getDb } from '../api/_lib/db.js';
import { seedDemo } from './demo-data.js';

const w = await seedDemo(await getDb());
console.log(`시연용 워크숍 ${w.code}을(를) 만들었어요. 참가자 링크: /?w=${w.code}`);
