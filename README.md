# 기능 캔버스 (ws_dev_canvas)

워크숍 참가자가 **만들고 싶은 웹서비스에 넣을 기능**을 자기 말로 대분류·소분류를 정해 포스트잇처럼 적고, 진행자가 대시보드에서 모아 정리하는 웹 앱입니다. 강원대학교 대학원 심리학과 「심리측정 웹서비스 사전과정」에서 쓰려고 만들었습니다.

- **참가자**: 로그인 없이 워크숍 코드와 닉네임으로 입장합니다. 자기 대분류와 포스트잇만 만들고·고치고·지우고·봅니다. 다른 사람의 것은 보이지 않습니다.
- **진행자(관리자 1인)**: 대시보드에서 모든 포스트잇을 보고, 표현만 다른 대분류(열)와 기능(포스트잇)을 합치거나 다시 빼고, 채택·보류·제외로 결론을 냅니다.
- **결과 공개**: 진행자가 워크숍을 공개로 바꾸면 참가자가 정리 결과(대표 이름·포스트잇 수·결론)를 볼 수 있습니다. 닉네임과 원문은 보내지 않습니다.

## 로컬에서 실행

```bash
npm install
npm run dev          # http://localhost:3000
npm test
```

`.env.local`이 없으면 메모리 DB로 실행되고(서버를 끄면 자료가 사라짐), 시연용 워크숍 `DEMO`와 로컬 전용 관리자 계정이 자동으로 만들어집니다.

| 화면 | 주소 |
| --- | --- |
| 참가자 입장 | `/?w=DEMO` |
| 관리자 | `/admin/` — 로컬 전용 계정 `admin` / `local-admin-pass` |

## 구조

```
index.html canvas.html result.html   참가자: 입장 · 내 캔버스 · 공개 결과
admin/                               관리자: 로그인 · 워크숍 목록 · 설정 · 대시보드 · 내 계정
app/                                 화면 JS (사용자 글은 textContent로만 넣는다)
api/                                 Vercel 서버 함수 11개 (파일 하나 = 주소 하나)
api/_lib/                            함께 쓰는 코드 — DB 드라이버, 인증, 입력 검사, 정리 규칙(arrange.js), 화면 자료(views.js)
sql/schema.sql                       Supabase 표 (접두어 cv_)
scripts/                             로컬 서버, 관리자 계정, 시연 자료, 비밀값 검사
tests/                               node --test
```

정리 규칙(자동 배치·합치기·빼기·되돌리기)은 `api/_lib/arrange.js` 한 곳에 있습니다. 워크숍 하나의 자료를 통째로 읽어(`workspace.js`) 고친 뒤 바뀐 행만 저장하고, 바뀌기 전 상태를 `cv_audit_log`에 남겨 최근 1회를 되돌립니다.

## 배포 (Vercel + Supabase)

1. **Supabase** → SQL Editor에서 `sql/schema.sql` 실행(기존 프로젝트에 `cv_` 표가 추가됨).
2. `.env.example`을 `.env.local`로 복사하고 `SUPABASE_URL`, `SUPABASE_SECRET_KEY`(서버용 비밀 키)를 채웁니다.
3. `npm run admin:create` — 관리자 아이디·비밀번호를 터미널에서 입력합니다. DB에는 scrypt 해시만 저장됩니다.
4. **Vercel**에서 이 저장소를 가져오고 환경변수 `SUPABASE_URL`, `SUPABASE_SECRET_KEY`를 넣습니다. 서버 함수 지역은 `vercel.json`의 `icn1`(서울)입니다.
5. (선택) `npm run seed:demo` — 시연용 워크숍 `DEMO`를 만듭니다.

비밀번호를 잊었으면 `npm run admin:reset`(모든 로그인 세션이 끊김). 웹 화면의 ‘내 계정’에서도 바꿀 수 있습니다.

## 보안·개인정보 원칙

- **공개 저장소**입니다. `.env.local`은 커밋되지 않습니다(`.gitignore`). `npm run setup:hooks`를 한 번 실행하면 커밋할 때마다 `npm run check:secrets`가 비밀 키 모양 문자열을 검사합니다.
- 비밀 키는 RLS를 거치지 않으므로, 누가 무엇을 볼 수 있는지는 API 코드가 검사합니다. 표에는 RLS를 켜고 정책을 만들지 않아 브라우저용 공개 키로는 읽을 수 없습니다.
- 관리자: scrypt 해시, HttpOnly·Secure·SameSite=Strict 쿠키, 5회 실패 시 5분 잠금, 비밀번호를 바꾸면 다른 세션 종료.
- 참가자: 닉네임과 포스트잇 내용만 저장합니다. 같은 브라우저의 쿠키로만 이어서 쓸 수 있습니다(다른 기기 이어 쓰기 없음).
- 워크숍이 끝나면 7일 안에 관리자 화면에서 워크숍을 삭제합니다(하위 자료 모두 삭제).

설계 문서: 과정 폴더의 `기능캔버스_구축계획서.md`.
