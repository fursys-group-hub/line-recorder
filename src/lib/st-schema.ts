// ST(표준시간) 관리 DB 구조. 관리자 화면 'DB 준비하기'(/api/st/setup)가 이 SQL을 실행한다.
// 여러 번 실행해도 안전(if not exists). 같은 내용: migrations/2026-11-17_st_manager.sql
// 라인레코더 기존 표(line_records 등)의 기존 칸은 바꾸지 않는다 — 처리 추적용 칸(16)만 더한다.
export const ST_SCHEMA_SQL = `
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

-- 10) 설비 (데이터링크 월 가공실적 = 생산일지_가공 PRS0020 의 설비명). 쇼트·도장·우레탄 등은 excluded = ST 관리 제외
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

-- 16) 불량 기록 처리 추적 (제품기술팀 검토): 상태(진행/종결/보류)·개선 일정·조치 내용·종결 시각
alter table line_records add column if not exists review_status text;
alter table line_records add column if not exists improve_due date;
alter table line_records add column if not exists review_comment text;
alter table line_records add column if not exists review_closed_at timestamptz;

-- 17) 시디즈 사별단품마스터목록의 상/제품구분 (색상 뗀 단품코드 단위, 색상 중 하나라도 '제품'이면 제품).
--     시리즈별 ST 점검표는 '제품'만 집계 (상품은 외주·수입이라 라인 ST 대상 아님)
create table if not exists st_item_type (
  item_code text primary key,
  prod_type text not null,
  updated_at timestamptz default now()
);

-- 18) BOM 중복 금지 규칙. 운영 DB에는 빠져 있어 BOM 저장(CSV·API)의 on conflict가 실패했음.
--     규칙이 없을 때만: 같은 자재(코드+색상)는 먼저 생긴 것 하나로 합치고, 같은 BOM 줄은 최근 것 하나만 남긴 뒤 규칙 추가
do $$
declare has_m boolean; has_b boolean;
begin
  select exists (select 1 from pg_index i where i.indrelid = 'materials'::regclass and i.indisunique and i.indnatts = 2
    and (select array_agg(a.attname::text order by a.attname) from pg_attribute a where a.attrelid = i.indrelid and a.attnum = any (i.indkey))
        = array['material_code', 'material_color']) into has_m;
  select exists (select 1 from pg_index i where i.indrelid = 'bom'::regclass and i.indisunique and i.indnatts = 3
    and (select array_agg(a.attname::text order by a.attname) from pg_attribute a where a.attrelid = i.indrelid and a.attnum = any (i.indkey))
        = array['color_code', 'item_code', 'material_id']) into has_b;
  if not has_m then
    create temp table mat_keep on commit drop as
      select id, first_value(id) over (partition by material_code, material_color order by created_at nulls last, id) as keep from materials;
    delete from bom where id in (select id from (
      select b.id, row_number() over (partition by b.item_code, b.color_code, k.keep order by b.created_at desc nulls last, b.id) rn
      from bom b join mat_keep k on k.id = b.material_id) x where rn > 1);
    update bom b set material_id = k.keep from mat_keep k where b.material_id = k.id and k.id <> k.keep;
    delete from materials m using mat_keep k where m.id = k.id and k.id <> k.keep;
    create unique index materials_code_color_uq on materials (material_code, material_color);
  end if;
  if not has_b then
    delete from bom where id in (select id from (
      select id, row_number() over (partition by item_code, color_code, material_id order by created_at desc nulls last, id) rn
      from bom where material_id is not null) x where rn > 1);
    create unique index bom_item_color_material_uq on bom (item_code, color_code, material_id);
  end if;
end $$;

-- 19) BOM 표 기본값. 운영 DB에는 빠져 있어 새 자재·BOM 줄 저장이 id null 로 실패했음 (supabase_schema_v3 와 같게)
alter table materials alter column id set default gen_random_uuid();
alter table materials alter column is_active set default true;
alter table materials alter column created_at set default now();
alter table bom alter column id set default gen_random_uuid();
alter table bom alter column quantity set default 1;
alter table bom alter column is_active set default true;
alter table bom alter column created_at set default now();

-- 20) 계획 표 기본값·중복 금지 규칙. 운영 DB에는 빠져 있어 계획 직접 입력 저장이 id null 로 실패했음 (supabase_schema_v3 와 같게)
--     규칙이 없을 때만: 같은 계획(단품·색상·계획일·Lot)은 먼저 생긴 것 하나로 합치고(기록은 남긴 계획으로 옮김) 규칙 추가
alter table production_plans alter column id set default gen_random_uuid();
alter table production_plans alter column status set default 'active';
alter table production_plans alter column created_at set default now();
alter table production_plans alter column updated_at set default now();
do $$
begin
  if not exists (select 1 from pg_index i where i.indrelid = 'production_plans'::regclass and i.indisunique and i.indnatts = 4
    and (select array_agg(a.attname::text order by a.attname) from pg_attribute a where a.attrelid = i.indrelid and a.attnum = any (i.indkey))
        = array['color_code', 'item_code', 'lot_number', 'pack_plan_date']) then
    create temp table plan_keep on commit drop as
      select id, first_value(id) over (partition by item_code, color_code, pack_plan_date, lot_number order by created_at nulls last, id) as keep
      from production_plans where pack_plan_date is not null and lot_number is not null;
    update line_records r set plan_id = k.keep from plan_keep k where r.plan_id = k.id and k.id <> k.keep;
    delete from production_plans p using plan_keep k where p.id = k.id and k.id <> k.keep;
    create unique index production_plans_plan_uq on production_plans (item_code, color_code, pack_plan_date, lot_number);
  end if;
end $$;

-- 21) 현장 이슈 구분: '불량' / '개선 요청' (비어 있으면 예전 기록 = 불량)
alter table line_records add column if not exists issue_kind text;

-- 22) 생산일지_포장실적상세(PRS0010): 단품·색상·조립라인별 가장 최근 실적의 기준인원·표준작업시간(개당 초) = 조립 ERP 기준
create table if not exists st_product_pack (
  product_code text not null,
  color        text not null default '',
  line         text not null,
  headcount    int,
  std_sec      numeric,
  cnt          int,
  qty          numeric,
  last_date    text,
  updated_at   timestamptz default now(),
  primary key (product_code, color, line)
);

-- 23) 단품·색상별 사용구분 (사별단품마스터 TII0040: 사용 / 개발 / 단종) — 단품별 ST 색상 거르기
create table if not exists st_color_use (
  item_code  text not null,
  color      text not null,
  use_kind   text not null,
  primary key (item_code, color)
);

-- 24) 단품별 재공 색상·이름 (가공비의 자재컬러·자재명칭). 같은 재공코드라도 색상마다 이름이 다름
--     예: ETHW001274-R000 SG = [1층]중심봉 포장(70G, SG), WGR = [2층]중심봉 포장(70G, WGR, BK스핀들 사양)
alter table st_product_proc add column if not exists proc_color text;
alter table st_product_proc add column if not exists proc_name text;

-- 25) 요소작업 조립 난이도 (Human·방향·Align·Handling·치공구 각 1~5, 0 = 판단 못 함) + 근거·개선 Point
alter table st_element add column if not exists diff smallint[];
alter table st_element add column if not exists diff_note text;

-- 26) 요소작업 영상 구간 [시작초, 완료초] — AI 영상 분석 기준 회차의 구간 (버전 측정 근거 영상 기준)
alter table st_element add column if not exists clip numeric[];

-- 28) 로트 수량 — 로트 작업(요소작업 lot = 로트마다 한 번: 철물 책상 위 준비 등)은 C/T에서 빼고 개당 공수에 시간 ÷ 로트 수량을 더함
alter table st_item add column if not exists prep_sec numeric;   -- (안 씀: 요소작업 lot 로 바꿈)
alter table st_item add column if not exists lot_qty numeric;
alter table st_element add column if not exists lot boolean not null default false;
-- 월 가공실적의 투입 건수·생산량 (올린 기간) → 로트 수량 추천 = 생산량 ÷ 건수
alter table st_wip_equip add column if not exists cnt int;
alter table st_wip_equip add column if not exists qty numeric;

-- 27) 재공 BOM 1레벨 자재 (ERP 통합BOM 조회 결과 보관) — 묶음 관리에서 BOM이 비슷한 재공 추천
create table if not exists st_wip_bom (
  wip_code   text not null,
  color      text not null,
  store      text not null,
  mats       jsonb not null,               -- [{ code, color, name, qty }]
  fetched_at timestamptz default now(),
  primary key (wip_code, color, store)
);
`
