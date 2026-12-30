// ST 조회 공통 (서버 전용)
import pool from '@/lib/db'

export const NEEDS_MIGRATION = new Set(['42P01', '42703'])

export type StFull = {
  st_code: string; kind: string; name: string | null; line: string | null; line_code: string | null
  product_codes: string[]; series: string[]; crew: number[][] | null; video_url: string | null; note: string | null
  allowance_pct: number; prep_sec: number | null; lot_qty: number | null
  version: { version_id: number; version_no: number; status: string; method: string | null; source: string | null; reason: string | null; created_at: string } | null
  elements: { seq: number; wp_no: number | null; wp_name: string | null; element_name: string; sec: number; meas: number[]; meas_excluded: boolean[]; waste: string | null; value_class: string | null; note: string | null }[]
  balances: { headcount: number; assign: number[]; cycle_sec: number | null; status: string; note: string | null; version_id: number; updated_at: string }[]
}

/** ST 항목 여러 개를 요소작업·편성안까지 한 번에 */
export async function loadSt(codes: string[]): Promise<StFull[]> {
  if (!codes.length) return []
  const items = (await pool.query(
    `select i.st_code, i.kind, i.name, i.line, i.line_code, i.product_codes, i.series, i.crew, i.video_url, i.note, i.prep_sec::float8 as prep_sec, i.lot_qty::float8 as lot_qty,
            coalesce(s.allowance_pct, 0)::float8 as allowance_pct
     from st_item i left join st_line_setting s on s.line = i.line where i.st_code = any ($1::text[])`, [codes])).rows
  if (!items.length) return []
  const vers = (await pool.query(
    `select distinct on (st_code) st_code, version_id, version_no, status, method, source, reason, created_at
     from st_version where st_code = any ($1::text[]) order by st_code, version_no desc`, [codes])).rows
  const vids = vers.map(v => v.version_id)
  const els = vids.length ? (await pool.query(
    `select version_id, seq, wp_no, wp_name, element_name, sec::float8 as sec, meas::float8[] as meas, meas_excluded, waste, value_class, note, diff, diff_note, clip::float8[] as clip
     from st_element where version_id = any ($1::int[]) order by version_id, seq`, [vids])).rows : []
  const bals = (await pool.query(
    `select st_code, headcount, assign, cycle_sec::float8 as cycle_sec, status, note, version_id, updated_at
     from st_balance where st_code = any ($1::text[]) order by st_code, headcount`, [codes])).rows
  return items.map(it => {
    const v = vers.find(x => x.st_code === it.st_code) ?? null
    return {
      ...it,
      version: v && { version_id: v.version_id, version_no: v.version_no, status: v.status, method: v.method, source: v.source, reason: v.reason, created_at: v.created_at },
      elements: v ? els.filter(e => e.version_id === v.version_id).map(({ version_id, ...e }) => e) : [],
      balances: bals.filter(b => b.st_code === it.st_code).map(({ st_code, ...b }) => b),
    }
  })
}

/** 라인레코더 기록 (읽기 전용): 품목코드로 ST·메모·영상이 있는 로트 */
export async function loadRecords(itemCodes: string[]) {
  if (!itemCodes.length) return []
  return (await pool.query(
    `select id::text as id, recorded_at, mode, item_code, color_code, item_name, production_line, worker,
            st_seconds::float8 as st_seconds, input_qty, memo, video_url
     from line_records
     where item_code = any ($1::text[]) and (st_seconds is not null or coalesce(memo,'') <> '' or video_url is not null)
     order by recorded_at desc limit 300`, [itemCodes])).rows
}

/** 단품코드 → 그 단품을 조립하는 ST 항목 코드 (단품코드 묶음 우선, 없으면 시리즈) */
export async function assemblyFor(productCode: string): Promise<string[]> {
  const direct = (await pool.query(
    `select st_code from st_item where kind = '라인 조립' and $1 = any (product_codes) order by st_code`, [productCode])).rows
  if (direct.length) return direct.map(r => r.st_code)
  const bySeries = (await pool.query(
    `select i.st_code from st_item i, st_code_series c
     where i.kind = '라인 조립' and c.item_code = $1 and upper(c.series) = any (select upper(x) from unnest(i.series) x)
     order by i.st_code`, [productCode])).rows
  return bySeries.map(r => r.st_code)
}
