-- 워크숍 자료 지우기. 보통은 관리자 화면의 '워크숍 삭제'를 쓴다. 이 파일은 화면을 쓸 수 없을 때 SQL Editor에서 실행한다.
-- 아래 'KNU-1213'을 지울 워크숍 코드로 바꾼다. 하위 자료(참가자·대분류·열·그룹·포스트잇·기록)는 cascade로 함께 지워진다.
delete from cv_workshops where code = 'KNU-1213';

-- 오래된 로그인 기록·만료된 세션 정리
delete from cv_login_attempts where created_at < now() - interval '30 days';
delete from cv_admin_sessions where expires_at < now();
