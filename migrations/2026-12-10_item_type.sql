-- 시디즈 사별단품마스터목록의 상/제품구분 (ST_SCHEMA_SQL 17번과 같음)
create table if not exists st_item_type (
  item_code text primary key,
  prod_type text not null,
  updated_at timestamptz default now()
);
