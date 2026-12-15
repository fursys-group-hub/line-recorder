-- BOM 중복 금지 규칙 (ST_SCHEMA_SQL 18번과 같음)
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
