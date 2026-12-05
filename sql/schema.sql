-- 기능 캔버스 — Supabase 표 만들기. Supabase → SQL Editor에서 한 번 실행한다.
-- 기존 프로젝트에 함께 두므로 모든 표 이름에 cv_ 접두어를 붙인다.
-- 서버 함수는 비밀 키(RLS를 거치지 않음)로만 접근한다. 브라우저용 공개 키로는 아무것도 못 읽도록
-- RLS를 켜고 정책은 만들지 않는다.

create extension if not exists pgcrypto;

-- 관리자(1인 운영 — 행 하나만)
create table if not exists cv_admin (
  id uuid primary key default gen_random_uuid(),
  one_row boolean not null default true unique check (one_row),
  username text not null unique,
  password_hash text not null,               -- scrypt$소금$해시
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists cv_admin_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,           -- 쿠키 토큰의 SHA-256 (원문은 저장하지 않음)
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists cv_login_attempts (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  ip text not null,
  succeeded boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists cv_login_attempts_user_idx on cv_login_attempts (username, created_at);
create index if not exists cv_login_attempts_ip_idx on cv_login_attempts (ip, created_at);

create table if not exists cv_workshops (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                 -- 참가자 입장 코드 (영문 대문자·숫자·하이픈)
  title text not null,
  is_open boolean not null default true,     -- 작성 받는 중
  is_public boolean not null default false,  -- 참가자에게 정리 결과 공개
  example_categories jsonb not null default '[]'::jsonb,  -- 참가자 화면의 예시 대분류(제안일 뿐)
  conclusion_memo text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists cv_participants (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references cv_workshops(id) on delete cascade,
  nickname text not null,
  nickname_key text not null,                -- 중복 비교용(공백 제거·소문자)
  tagline text not null default '',          -- 내 서비스 한 줄
  token_hash text not null unique,           -- 이 브라우저 쿠키 토큰의 SHA-256
  last_seen_at timestamptz,
  last_write_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workshop_id, nickname_key)
);

-- 대시보드 대분류(열). 참가자 대분류가 하나씩 속한다.
create table if not exists cv_columns (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references cv_workshops(id) on delete cascade,
  name text not null,
  name_key text not null,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists cv_columns_ws_idx on cv_columns (workshop_id);

-- 참가자 대분류
create table if not exists cv_categories (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references cv_workshops(id) on delete cascade,
  participant_id uuid not null references cv_participants(id) on delete cascade,
  name text not null,
  name_key text not null,
  sort_order int not null default 0,
  column_id uuid references cv_columns(id) on delete set null,
  pinned_at timestamptz,                     -- 관리자가 손으로 옮긴 때(있으면 자동 배치하지 않음)
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (participant_id, name_key)
);
create index if not exists cv_categories_ws_idx on cv_categories (workshop_id);

-- 포스트잇 그룹(같은 기능 묶음)
create table if not exists cv_groups (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references cv_workshops(id) on delete cascade,
  label text not null,
  column_id uuid references cv_columns(id) on delete set null,
  decision text check (decision in ('adopt', 'hold', 'drop')),
  created_at timestamptz not null default now()
);
create index if not exists cv_groups_ws_idx on cv_groups (workshop_id);

-- 포스트잇
create table if not exists cv_notes (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references cv_workshops(id) on delete cascade,
  participant_id uuid not null references cv_participants(id) on delete cascade,
  category_id uuid not null references cv_categories(id) on delete cascade,
  title text not null,                       -- 소분류(기능 이름)
  body text not null default '',             -- 설명
  audiences jsonb not null default '[]'::jsonb,  -- 대상 사용자: ["admin","staff","user","visitor"] 중 1개 이상
  group_id uuid references cv_groups(id) on delete set null,
  grouped_at timestamptz,
  decision text check (decision in ('adopt', 'hold', 'drop')),  -- 낱장일 때만
  is_hidden boolean not null default false,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists cv_notes_ws_idx on cv_notes (workshop_id);

-- 관리 기록(정리 동작은 되돌리기용 이전 상태 포함)
create table if not exists cv_audit_log (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,   -- 기록 순서(같은 시각에 두 동작이 있어도 순서가 분명하게)
  workshop_id uuid references cv_workshops(id) on delete cascade,
  action text not null,
  target text,
  before jsonb,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index if not exists cv_audit_log_ws_idx on cv_audit_log (workshop_id, seq);

-- v0.5에서 추가한 열 — 이미 표를 만든 프로젝트에서도 이 파일을 다시 실행하면 붙는다
alter table cv_notes add column if not exists audiences jsonb not null default '[]'::jsonb;

alter table cv_admin enable row level security;
alter table cv_admin_sessions enable row level security;
alter table cv_login_attempts enable row level security;
alter table cv_workshops enable row level security;
alter table cv_participants enable row level security;
alter table cv_columns enable row level security;
alter table cv_categories enable row level security;
alter table cv_groups enable row level security;
alter table cv_notes enable row level security;
alter table cv_audit_log enable row level security;
