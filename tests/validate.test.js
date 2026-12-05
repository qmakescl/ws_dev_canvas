import test from 'node:test';
import assert from 'node:assert/strict';
import { clean, nameKey, text, workshopCode } from '../api/_lib/validate.js';
import { dashboardCsv } from '../api/_lib/views.js';

test('clean: 제어문자 제거, 공백 정리', () => {
  assert.equal(clean('  로그인\u0000  기능 \n 하나 '), '로그인 기능 하나');
  assert.equal(clean('첫 줄\r\n\n\n\n둘째   줄', { multiline: true }), '첫 줄\n\n둘째 줄');
});

test('nameKey: 공백·대소문자 무시', () => {
  assert.equal(nameKey(' 로그 인 '), nameKey('로그인'));
  assert.equal(nameKey('Login'), nameKey('LOG IN'));
});

test('text: 길이 검사는 글자 수 기준', () => {
  assert.equal(text('가'.repeat(30), [1, 30], '이름'), '가'.repeat(30));
  assert.throws(() => text('가'.repeat(31), [1, 30], '이름'), /30자 이하/);
  assert.throws(() => text('  ', [1, 30], '이름'), /입력해 주세요/);
});

test('workshopCode: 대문자로, 형식 검사', () => {
  assert.equal(workshopCode('knu-1213'), 'KNU-1213');
  assert.throws(() => workshopCode('한글코드'));
  assert.throws(() => workshopCode('-AB'));
});

test('CSV: 수식으로 시작하는 값은 무력화', () => {
  const csv = dashboardCsv({
    groups: [], columns: [{ id: 'c', name: '열' }],
    notes: [{ title: '=HYPERLINK("x")', body: 'a,b', column_id: 'c', category_name: '대', nickname: '닉', created_at: 't' }],
  });
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/);
  assert.match(csv, /"a,b"/);
});
