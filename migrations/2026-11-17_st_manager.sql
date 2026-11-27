-- =====================================================================
-- ST(표준시간) 관리 — 라인레코더 관리자 메뉴 (2026-11-17 ~ 11-18)
-- 실행 방법: 관리자 > ST 관리 > 'DB 준비하기' 버튼 (앱이 이 SQL과 초기 데이터를 넣음)
-- 원본: src/lib/st-schema.ts 와 같은 내용. 여러 번 실행해도 안전. 기존 line_records 는 바꾸지 않음.
-- =====================================================================
-- 1) 단품코드 ↔ 시리즈 (출고량 CSV로 갱신, 출고 없는 신제품은 직접 추가) — 조립 ST를 단품에 연결할 때 보조로 씀
create table if not exists st_code_series (
  item_code   text primary key,
  series      text not null,
  item_name   text,
  source      text not null default '출고량' check (source in ('출고량','직접 추가')),
  updated_at  timestamptz default now()
);
create index if not exists st_code_series_series_idx on st_code_series (upper(series));

-- 2) ST 항목: 조립(라인) ST 또는 공정(재공) ST
--    조립 ST는 같은 조립 작업을 하는 단품코드들을 product_codes 로 묶는다
--    공정 ST는 st_code = 공정(재공) 코드 (가공비 데이터의 자재코드, 라인레코더 기록의 품목코드와 같음)
create table if not exists st_item (
  st_code         text primary key,
  kind            text not null default '라인 조립',
  name            text,
  line            text,
  line_code       text,
  product_codes   text[] not null default '{}',
  series          text[] not null default '{}',
  match_prefixes  text[] not null default '{}',
  crew            jsonb,
  video_url       text,
  note            text,
  updated_at      timestamptz default now()
);
create index if not exists st_item_products_idx on st_item using gin (product_codes);

-- 3) 작업내용 버전 (요소작업을 고치면 새 버전)
create table if not exists st_version (
  version_id  serial primary key,
  st_code     text not null references st_item(st_code) on delete cascade on update cascade,
  version_no  int  not null,
  status      text not null check (status in ('추정','측정','확정','검증')),
  method      text,
  source      text,
  reason      text,
  created_by  text,
  created_at  timestamptz default now(),
  unique (st_code, version_no)
);

-- 4) 요소작업 (정미시간 = 제외 안 한 측정 회차 평균, 1회도 인정)
create table if not exists st_element (
  element_id    serial primary key,
  version_id    int not null references st_version(version_id) on delete cascade,
  seq           int not null,
  wp_no         int,
  wp_name       text,
  element_name  text not null,
  sec           numeric(6,1) not null,
  meas          numeric[] default '{}',
  meas_excluded boolean[] default '{}',
  waste         text
);
create index if not exists st_element_version_idx on st_element(version_id, seq);
alter table st_element add column if not exists value_class text;   -- VA / BVA / NVA
alter table st_element add column if not exists note text;

-- 4-1) AI 영상 분석 (Gemini) — 유튜브 공개 링크로 요소작업 초안을 받아 사람이 검토 후 적용
create table if not exists st_ai_job (
  job_id      serial primary key,
  st_code     text not null references st_item(st_code) on delete cascade on update cascade,
  video_url   text not null,
  context     text,                       -- 촬영 메모 (예: 1회차 중반부 시작, 2회차 풀사이클, 3회차 중단)
  model       text,
  status      text not null default '분석 중' check (status in ('분석 중','완료','실패','적용')),
  result      jsonb,                      -- { cycles:[…], rows:[…], summary }
  error       text,
  created_at  timestamptz default now(),
  finished_at timestamptz
);
create index if not exists st_ai_job_st_idx on st_ai_job (st_code, job_id desc);

-- 5) 인원별 편성안 (1인·2인·3인 … 요소작업을 작업자에게 나눈 안. 수정·확정 가능)
create table if not exists st_balance (
  balance_id  serial primary key,
  st_code     text not null references st_item(st_code) on delete cascade on update cascade,
  version_id  int  not null references st_version(version_id) on delete cascade,
  headcount   int  not null check (headcount between 1 and 30),
  assign      int[] not null,
  cycle_sec   numeric(7,1),
  status      text not null default '초안' check (status in ('초안','확정')),
  note        text,
  updated_at  timestamptz default now(),
  unique (st_code, headcount)
);

-- 6) 라인별 여유율 (표준시간 = 정미 × (1 + 여유율/100))
create table if not exists st_line_setting (
  line          text primary key,
  allowance_pct numeric(4,1) not null default 0,
  updated_at    timestamptz default now()
);

-- 7) 제품별 필요한 공정 (데이터링크 가공비 추출 결과를 관리자 화면에서 올림)
create table if not exists st_proc (
  proc_code   text primary key,
  proc_name   text,
  kind        text not null check (kind in ('라인','공정')),
  updated_at  timestamptz default now()
);
create table if not exists st_product_proc (
  product_code  text not null,
  product_color text not null default '',
  proc_code     text not null,
  product_name  text,
  product_kind  text,
  qty           numeric(8,2),
  unit_price    numeric(12,2),
  updated_at    timestamptz default now(),
  primary key (product_code, product_color, proc_code)
);
create index if not exists st_product_proc_proc_idx on st_product_proc (proc_code);

-- 8) ERP 라인 기준인원 (공장판매가 양식 '공정_라인별 작업인원 기준')
create table if not exists st_line_std (
  line_code      text primary key,
  line_name      text,
  base_headcount int
);

-- 9) 설정 (임율 원/초 등)
create table if not exists st_setting (
  key        text primary key,
  value      text,
  updated_at timestamptz default now()
);
