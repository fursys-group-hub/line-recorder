import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { NEEDS_MIGRATION } from '@/lib/st-db'

export const dynamic = 'force-dynamic'
const EXCLUDE_RE = /^설비](쇼트|도장|우레탄)/   // ST 관리에서 빼는 설비 (우레탄 성형도 설비 공정이라 ST 입력 안 함) (처음 들어올 때 기본값, 설비 기준표에서 바꿀 수 있음)
const fail = (e: any, msg: string) => NEEDS_MIGRATION.has(e?.code)
  ? NextResponse.json({ ok: false, needsMigration: true })
  : NextResponse.json({ ok: false, error: msg }, { status: 500 })

// 공정 ST 상태 (재공 묶음이면 대표 재공의 ST): 최신 버전 상태 + 인원별 편성(확정 여부, 요소작업이 바뀌어 다시 확정해야 하는지)
const ST_COLS = `
  (select json_build_object('st_code', i.st_code, 'grouped', i.st_code <> w.wip_code, 'status', v.status, 'version_no', v.version_no,
     'balances', coalesce((select json_agg(json_build_object('headcount', b.headcount, 'cycle_sec', b.cycle_sec::float8, 'status', b.status,
        'stale', b.version_id <> v.version_id) order by b.headcount) from st_balance b where b.st_code = i.st_code), '[]'))
   from st_item i left join lateral (select version_id, version_no, status from st_version where st_code = i.st_code order by version_no desc limit 1) v on true
   where i.kind = '공정' and (i.st_code = w.wip_code or w.wip_code = any (i.product_codes))
   order by (i.st_code = w.wip_code) desc limit 1) as st`

// ?logs=1            올리기 이력 (가공비·가공실적)
// ?lines=1           조립라인 목록 (설비 기준표)
// ?list=1            설비 목록 (드롭다운·설비 기준표)
// ?equip=설비명       그 설비를 거치는 재공
// ?q=글자             재공코드·재공명·설비명으로 찾기
// ?product=단품코드   그 단품의 재공이 거치는 설비
export async function GET(req: NextRequest) {
  const sp = new URL(req.url).searchParams
  try {
    if (sp.get('logs')) {
      const { rows } = await pool.query(`select kind, file_name, summary, created_at from st_upload_log order by created_at desc limit 20`)
      return NextResponse.json({ ok: true, logs: rows })
    }
    if (sp.get('lines')) {
      // 조립라인 = 가공비의 라인 행 (라인]T80 등). 새 라인 = 마지막 가공비 올리기에서 처음 나온 것 (두 번째 올리기부터)
      const logs = (await pool.query(`select created_at from st_upload_log where kind = '가공비' order by created_at desc limit 2`)).rows
      const { rows } = await pool.query(
        `select p.proc_code, p.proc_name, p.first_seen,
                (select count(distinct product_code)::int from st_product_proc pp where pp.proc_code = p.proc_code) as products,
                (select count(*)::int from st_item i where i.kind = '라인 조립' and i.line_code = p.proc_code) as st_items,
                ($1::timestamptz is not null and p.first_seen >= $1::timestamptz) as is_new
         from st_proc p where p.kind = '라인' and p.proc_name like '라인]%' and p.proc_name !~ '도장|쇼트' order by p.proc_name   -- 도장·쇼트 라인은 설비라 ST 대상 아님`, [logs.length === 2 ? logs[0].created_at : null])
      return NextResponse.json({ ok: true, lines: rows })
    }
    if (sp.get('list')) {
      const { rows } = await pool.query(
        `select e.equip, e.plant, e.excluded, e.last_date, e.first_seen,
                (select count(*)::int from st_wip_equip w where w.equip = e.equip) as wips
         from st_equip e order by e.excluded, e.plant nulls last, e.equip`)
      return NextResponse.json({ ok: true, equips: rows })
    }
    const wage = Number((await pool.query(`select value from st_setting where key = 'wage_rate'`)).rows[0]?.value) || 6.62
    const equip = (sp.get('equip') ?? '').trim()
    const q = (sp.get('q') ?? '').trim()
    const product = (sp.get('product') ?? '').trim().toUpperCase()
    let where = '', args: any[] = []
    if (equip) { where = 'w.equip = $1'; args = [equip] }
    else if (q) { where = `(w.wip_code ilike $1 or p.proc_name ilike $2 or w.equip ilike $2)`; args = [`${q}%`, `%${q}%`] }
    else if (product) { where = `w.wip_code in (select proc_code from st_product_proc where product_code = $1)`; args = [product] }
    else return NextResponse.json({ ok: true, rows: [] })
    const { rows } = await pool.query(
      `select w.wip_code, w.equip, w.last_date, w.headcount, w.std_sec::float8 as std_sec, coalesce(p.proc_name, w.part_name) as wip_name, e.plant, coalesce(e.excluded, false) as excluded,
              (select avg(unit_price)::float8 from st_product_proc pp where pp.proc_code = w.wip_code and pp.unit_price > 0) / ${wage} as erp_sec,
              ${ST_COLS}
       from st_wip_equip w left join st_proc p on p.proc_code = w.wip_code left join st_equip e on e.equip = w.equip
       where ${where} ${equip ? '' : 'and not coalesce(e.excluded, false)'} order by w.equip, w.wip_code limit 500`, args)
    return NextResponse.json({ ok: true, rows })
  } catch (e: any) { return fail(e, '조회 실패') }
}

// 월 가공실적 올리기 (데이터링크 쿼리 결과). body: { file_name, rows: [제품코드, 색상, 설비명, 생산처, 부품명, 건수, 최근생산일, 공정명, 기준인원, 표준시간, 생산량][] }
// 제품코드는 대부분 단품코드라서, 부품명 = 가공비 재공 이름으로 재공코드를 찾음
//   ① 그 단품의 재공 중 이름이 같은 것  ② 제품코드가 재공(ASSY)이면 같은 단품을 이루는 형제 재공 중 이름이 같은 것  ③ 없으면 제품코드가 재공이면 그 자체
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const rows: unknown[][] = Array.isArray(body.rows) ? body.rows : []
  if (!rows.length || rows.length > 50000) return NextResponse.json({ ok: false, error: '행이 없거나 5만 행을 넘어요' }, { status: 400 })
  const c: string[][] = [[], [], [], [], [], [], [], [], [], []]
  for (const r of rows) {
    const p = String(r?.[0] ?? '').trim().toUpperCase(), eq = String(r?.[2] ?? '').trim()
    if (!p || !eq) continue
    c[0].push(p); c[1].push(eq.slice(0, 100)); c[2].push(String(r?.[3] ?? '').trim().slice(0, 100)); c[3].push(String(r?.[4] ?? '').trim().slice(0, 200))
    const d = String(r?.[6] ?? '').replace(/\D/g, '').slice(0, 8); c[4].push(d.length === 8 ? d : '')
    const n = (v: unknown) => { const x = String(v ?? '').replace(/[,\s]/g, ''); return /^\d+(\.\d+)?$/.test(x) ? x : '' }
    c[5].push(String(r?.[7] ?? '').trim().slice(0, 100)); c[6].push(n(r?.[8])); c[7].push(n(r?.[9])); c[8].push(n(r?.[5])); c[9].push(n(r?.[10]))
  }
  const client = await pool.connect()
  try {
    await client.query('begin')
    await client.query(`create temp table up (p text, equip text, plant text, part text, last text, step text, hc text, sec text, cnt text, qty text) on commit drop`)
    await client.query(`insert into up select * from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[])`, c)
    const before = (await client.query(`select count(*)::int as n from st_equip`)).rows[0].n
    // 설비: 새 설비 추가, 마지막 실적일 갱신
    const newEq = (await client.query(
      `insert into st_equip (equip, plant, excluded, last_date)
       select equip, max(plant), bool_or(equip ~ $1), nullif(max(last), '') from up group by equip
       on conflict (equip) do update set plant = coalesce(excluded.plant, st_equip.plant),
         last_date = greatest(st_equip.last_date, excluded.last_date), updated_at = now()
       returning equip, (xmax = 0) as inserted`, [EXCLUDE_RE.source])).rows.filter(r => r.inserted).map(r => r.equip)
    // 재공 찾기
    await client.query(
      `create temp table m on commit drop as
       select u.*, coalesce(
           (select pp.proc_code from st_product_proc pp join st_proc pr using (proc_code)
             where pp.product_code = u.p and pr.kind = '공정'
               and regexp_replace(coalesce(pp.proc_name, pr.proc_name), '[[:space:]]', '', 'g') = regexp_replace(u.part, '[[:space:]]', '', 'g') limit 1),
           (select pp.proc_code from st_product_proc pp join st_proc pr using (proc_code)
             where pp.product_code in (select product_code from st_product_proc where proc_code = u.p) and pr.kind = '공정'
               and regexp_replace(coalesce(pp.proc_name, pr.proc_name), '[[:space:]]', '', 'g') = regexp_replace(u.part, '[[:space:]]', '', 'g') limit 1),
           (select proc_code from st_proc where proc_code = u.p and kind = '공정')) as wip
       from up u`)
    const linked = await client.query(
      `insert into st_wip_equip (wip_code, equip, part_name, last_date, step_name, headcount, std_sec, cnt, qty)
       select wip, equip, max(part), nullif(max(last), ''),
              (array_agg(nullif(step, '') order by last desc) filter (where step <> ''))[1],
              (array_agg(hc::numeric::int order by last desc) filter (where hc <> ''))[1],
              (array_agg(sec::numeric order by last desc) filter (where sec <> ''))[1],
              (sum(cnt::numeric) filter (where qty <> '' and cnt <> ''))::int, sum(qty::numeric) filter (where qty <> '' and cnt <> '')
       from m where wip is not null group by wip, equip
       -- 기준인원·표준시간: 더 최근 값이거나, 저장된 값이 비어 있으면 채움 (빈 실적이 먼저 들어와 최근일만 앞서면 영영 못 채우던 문제)
       on conflict (wip_code, equip) do update set part_name = excluded.part_name,
         last_date = greatest(st_wip_equip.last_date, excluded.last_date),
         step_name = case when excluded.std_sec is not null and (st_wip_equip.std_sec is null or excluded.last_date >= coalesce(st_wip_equip.last_date, '')) then excluded.step_name else st_wip_equip.step_name end,
         headcount = case when excluded.std_sec is not null and (st_wip_equip.std_sec is null or excluded.last_date >= coalesce(st_wip_equip.last_date, '')) then excluded.headcount else st_wip_equip.headcount end,
         std_sec   = case when excluded.std_sec is not null and (st_wip_equip.std_sec is null or excluded.last_date >= coalesce(st_wip_equip.last_date, '')) then excluded.std_sec else st_wip_equip.std_sec end,
         -- 투입 건수·생산량: 이번에 올린 기간 값으로 바꿈 (생산량 칸이 없는 예전 쿼리 CSV면 그대로 둠)
         cnt = coalesce(excluded.cnt, st_wip_equip.cnt), qty = coalesce(excluded.qty, st_wip_equip.qty),
         updated_at = now()`)
    const cnt = (await client.query(
      `select count(*)::int as rows, count(*) filter (where wip is null and not (equip ~ $1))::int as unlinked,
              count(*) filter (where wip is null and not (equip ~ $1) and not exists (select 1 from st_product_proc where product_code = m.p))::int as unknown
       from m`, [EXCLUDE_RE.source])).rows[0]
    const summary = { rows: cnt.rows, links: linked.rowCount, unlinked_rows: cnt.unlinked, unknown_product_rows: cnt.unknown, new_equips: newEq, equips_before: before }
    await client.query(`insert into st_upload_log (kind, file_name, summary) values ('가공실적', $1, $2)`, [String(body.file_name ?? '').slice(0, 200), summary])
    await client.query('commit')
    return NextResponse.json({ ok: true, summary })
  } catch (e: any) {
    await client.query('rollback').catch(() => {})
    return fail(e, '저장 실패')
  } finally { client.release() }
}

// 설비 기준표: ST 관리 대상 켜기/끄기  body: { equip, excluded }
export async function PATCH(req: NextRequest) {
  const b = await req.json().catch(() => ({}))
  if (!b.equip) return NextResponse.json({ ok: false, error: '설비명 필요' }, { status: 400 })
  try {
    await pool.query(`update st_equip set excluded = $2, updated_at = now() where equip = $1`, [String(b.equip), b.excluded === true])
    return NextResponse.json({ ok: true })
  } catch (e: any) { return fail(e, '저장 실패') }
}
