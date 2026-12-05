// 입력 검사. 화면에서도 검사하지만, 서버가 다시 검사해야 믿을 수 있다.
import { fail } from './http.js';

export const LIMITS = {
  nickname: [2, 12],
  tagline: [0, 60],
  category: [1, 20],
  title: [1, 30],
  body: [0, 140],
  workshopTitle: [1, 40],
  columnName: [1, 20],
  groupLabel: [1, 30],
  memo: [0, 2000],
  maxCategories: 10,
  maxNotes: 30,
  maxExamples: 12,
};

// 제어문자·보이지 않는 문자(줄바꿈 외)를 거른다
const INVISIBLE = (c) => (c <= 0x1f && c !== 0x0a) || c === 0x7f || (c >= 0x200b && c <= 0x200f) || (c >= 0x2028 && c <= 0x202e) || c === 0xfeff;

// 제어문자를 지우고, 줄바꿈 외의 공백을 한 칸으로, 앞뒤 공백을 자른다
export function clean(value, { multiline = false } = {}) {
  if (value === undefined || value === null) return '';
  let s = String(value).normalize('NFC');
  s = multiline ? s.replace(/\r\n?/g, '\n') : s.replace(/[\r\n]+/g, ' ');
  s = [...s].filter((ch) => !INVISIBLE(ch.codePointAt(0))).join('');
  s = multiline ? s.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n') : s.replace(/\s+/g, ' ');
  return s.trim();
}

export function text(value, [min, max], label, opts) {
  const s = clean(value, opts);
  const len = [...s].length;
  if (len < min) throw fail(400, min <= 1 ? `${label}을(를) 입력해 주세요` : `${label}은(는) ${min}자 이상이어야 해요`);
  if (len > max) throw fail(400, `${label}은(는) ${max}자 이하로 써 주세요`);
  return s;
}

// 같은 이름인지 비교할 때 쓰는 열쇠: 공백을 모두 지우고 영문은 소문자로
export function nameKey(s) {
  return clean(s).toLowerCase().replace(/\s+/g, '');
}

export function workshopCode(value) {
  const s = clean(value).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]{2,19}$/.test(s)) throw fail(400, '워크숍 코드는 영문·숫자·하이픈 3–20자예요');
  return s;
}

export function uuid(value, label = 'id') {
  if (typeof value !== 'string' || !/^[0-9a-f-]{36}$/i.test(value)) throw fail(400, `${label} 값이 올바르지 않아요`);
  return value;
}

// 대상 사용자(소분류마다 여러 개 고를 수 있음). 순서는 화면·내보내기에서 늘 이 순서로.
export const AUDIENCES = ['admin', 'staff', 'user', 'visitor'];
export const AUDIENCE_LABEL = { admin: '관리자', staff: '스태프', user: '일반사용자', visitor: '방문자' };

export function audiences(value, { required = false } = {}) {
  if (!Array.isArray(value)) throw fail(400, '대상 사용자 형식이 올바르지 않아요');
  if (value.some((v) => !AUDIENCES.includes(v))) throw fail(400, '대상 사용자 값이 올바르지 않아요');
  const out = AUDIENCES.filter((a) => value.includes(a));
  if (required && !out.length) throw fail(400, '대상 사용자를 하나 이상 골라 주세요');
  return out;
}

// 여러 소분류의 대상 사용자를 합친다(대분류·열·그룹에 보여 줄 값)
export function unionAudiences(notes) {
  const set = new Set(notes.flatMap((n) => n.audiences || []));
  return AUDIENCES.filter((a) => set.has(a));
}

export const DECISIONS = ['adopt', 'hold', 'drop'];
export function decision(value) {
  if (value === null || value === '' || value === undefined) return null;
  if (!DECISIONS.includes(value)) throw fail(400, '결론 값이 올바르지 않아요');
  return value;
}
