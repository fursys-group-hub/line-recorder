-- 통합 앱 1단계: 설비·재공↔설비·올리기 이력 (앱의 DB 준비하기가 같은 SQL을 실행)
-- 10) 설비 (데이터링크 월 가공실적 = 생산일지_가공 PRS0020 의 설비명). 쇼트·도장 등은 excluded = ST 관리 제외
create table if not exists st_equip (
  equip       text primary key,
  plant       text,                         -- 생산처 (설비의 상위 그룹)
  excluded    boolean not null default false,
  last_date   text,                         -- 마지막 실적일 YYYYMMDD
  first_seen  timestamptz default now(),
  updated_at  timestamptz default now()
);

-- 11) 재공 ↔ 설비 (월 가공실적의 제품코드+부품명을 가공비 재공으로 바꿔 연결)
create table if not exists st_wip_equip (
  wip_code    text not null,
  equip       text not null,
  part_name   text,
  last_date   text,
  updated_at  timestamptz default now(),
  primary key (wip_code, equip)
);
create index if not exists st_wip_equip_equip_idx on st_wip_equip (equip);

-- 12) 데이터 올리기 이력
create table if not exists st_upload_log (
  log_id      serial primary key,
  kind        text not null,                -- 가공비 / 가공실적
  file_name   text,
  summary     jsonb,
  created_at  timestamptz default now()
);

-- 13) 새 조립라인 찾기용: 가공비에 처음 나온 때
alter table st_proc add column if not exists first_seen timestamptz default now();

-- 14) 시리즈별 ST 점검표: 최근 12개월 출고량 (출고량 CSV에서). 0보다 크면 '사용 코드'
alter table st_code_series add column if not exists qty12 numeric;

-- 15) 생산일지_가공의 세부 공정·기준인원·표준시간(개당 초) — 가장 최근 실적 값
alter table st_wip_equip add column if not exists step_name text;
alter table st_wip_equip add column if not exists headcount int;
alter table st_wip_equip add column if not exists std_sec numeric;
