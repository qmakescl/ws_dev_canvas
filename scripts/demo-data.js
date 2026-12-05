// 시연용 워크숍 'DEMO' — 로컬 서버(메모리 DB)는 켤 때 자동으로, Supabase는 npm run seed:demo로 만든다.
// 참가자 4명이 대분류 이름을 서로 다르게 쓴 상황을 흉내 낸다(대시보드에서 합치기를 연습할 수 있게).
import crypto from 'node:crypto';
import { Workspace } from '../api/_lib/workspace.js';
import { createCategory } from '../api/_lib/arrange.js';
import { nameKey, audiences as normAudiences } from '../api/_lib/validate.js';
import { sha256 } from '../api/_lib/auth.js';
import { DEFAULT_EXAMPLES } from '../api/_lib/common.js';

export const DEMO_CODE = 'DEMO';

const PEOPLE = [
  ['별빛', '대학생 스트레스 자가점검 앱', {
    '로그인': [['아이디·비밀번호로 가입', '', ['user', 'staff']], ['익명으로 응답하기', '로그인 없이 바로 응답', ['visitor']]],
    '측정·응답': [['한 화면에 한 문항', '휴대폰에서 스크롤 없이 응답'], ['중간 저장', '나갔다 와도 이어서']],
    '결과·피드백': [['점수 해석 문장', '진단 표현 없이'], ['상담센터 안내', '고위험 점수일 때', ['user', 'staff']]],
  }],
  ['도토리', '연구실 설문 수집 사이트', {
    '회원가입': [['회원가입', '학번으로', ['user']], ['비밀번호 찾기', '', ['user', 'staff', 'admin']]],
    '설문': [['문항 순서 섞기', '순서 효과 줄이기'], ['응답 시간 기록', '불성실 응답 거르기']],
    '데이터': [['CSV 내려받기', '연구자만', ['admin']], ['응답 수 실시간 보기', '', ['admin', 'staff']]],
  }],
  ['파랑새', '청소년 진로 흥미 검사', {
    '계정': [['소셜 로그인', '카카오', ['user', 'visitor']], ['보호자 동의', '만 14세 미만', ['user']]],
    '결과': [['결과 그래프', '흥미 유형 6개'], ['결과 PDF 저장', '']],
    '관리자': [['응답 데이터 다운로드', '엑셀로', ['admin']], ['문항 수정 화면', '', ['admin']]],
  }],
  ['모래시계', '', {
    '로그인': [['학교 이메일 인증', '']],
    '측정·응답': [['진행률 막대', '몇 번째 문항인지']],
  }],
];

export async function seedDemo(db) {
  const old = await db.get('cv_workshops', { code: DEMO_CODE });
  if (old) {
    for (const t of ['cv_notes', 'cv_groups', 'cv_categories', 'cv_columns', 'cv_participants', 'cv_audit_log']) await db.remove(t, { workshop_id: old.id });
    await db.remove('cv_workshops', { id: old.id });
  }
  const w = await db.insert('cv_workshops', {
    code: DEMO_CODE, title: '시연용 워크숍', is_open: true, is_public: false,
    example_categories: DEFAULT_EXAMPLES, conclusion_memo: '',
  });
  const ws = await Workspace.load(db, w.id);
  let minute = 0;
  for (const [nickname, tagline, cats] of PEOPLE) {
    const p = await db.insert('cv_participants', {
      workshop_id: w.id, nickname, nickname_key: nameKey(nickname), tagline,
      token_hash: sha256(crypto.randomBytes(16).toString('hex')), last_seen_at: new Date().toISOString(), last_write_at: null,
    });
    for (const [catName, notes] of Object.entries(cats)) {
      const cat = createCategory(ws, p, catName);
      for (const [title, body, audiences = ['user']] of notes) {
        const t = new Date(Date.now() - (60 - minute++) * 60_000).toISOString();
        ws.add('cv_notes', {
          participant_id: p.id, category_id: cat.id, title, body, audiences: normAudiences(audiences),
          group_id: null, grouped_at: null, decision: null, is_hidden: false, updated_at: t, created_at: t,
        });
      }
    }
  }
  await ws.commit();
  return w;
}
