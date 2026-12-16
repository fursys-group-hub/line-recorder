import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { NEEDS_MIGRATION, loadSt, loadRecords, assemblyFor } from '@/lib/st-db'

export const dynamic = 'force-dynamic'

// ?q=            단품 찾기 (가공비 데이터 + ST 단품코드 묶음 + 시리즈표)
// ?code=&color=  단품 한 개: 필요한 공정(ERP 가공비) + 조립 ST + 공정 ST + 라인레코더 기록
export async function GET(req: NextRequest) {
  const sp = new URL(req.url).searchParams
  const q = (sp.get('q') ?? '').trim()
  const code = (sp.get('code') ?? '').trim().toUpperCase()
  let color = (sp.get('color') ?? '').trim().toUpperCase()
  try {
    if (!code) {
      if (!q) return NextResponse.json({ ok: true, products: [] })
      const { rows } = await pool.query(
        `select product_code, max(product_name) as product_name from (
           select product_code, product_name from st_product_proc where product_code ilike $1 or product_name ilike $2
           union all select unnest(product_codes), null from st_item
           union all select item_code, item_name from st_code_series where item_code ilike $1 or item_name ilike $2
         ) x where product_code ilike $1 or product_name ilike $2
         group by product_code order by product_code limit 60`, [`${q}%`, `%${q}%`])
      return NextResponse.json({ ok: true, products: rows })
    }
    const wage = Number((await pool.query(`select value from st_setting where key = 'wage_rate'`)).rows[0]?.value) || 6.62
    // 색상별 사용구분(사별단품마스터: 사용/개발/단종). 처음 열 때는 '사용' 색상 중 공정 행이 가장 많은 것
    const colors = (await pool.query(
      `select pp.product_color, count(*)::int as procs, max(u.use_kind) as use_kind
       from st_product_proc pp left join st_color_use u on u.item_code = pp.product_code and u.color = pp.product_color
       where pp.product_code = $1 group by pp.product_color order by pp.product_color`, [code])).rows
    const rank = (c: any) => (c.use_kind === '사용' ? 1e6 : 0) + c.procs
    if (!color || !colors.some((c: any) => c.product_color === color)) color = colors.reduce((a: any, c: any) => (!a || rank(c) > rank(a) ? c : a), null)?.product_color ?? ''
    const meta = (await pool.query(`select series, item_name from st_code_series where item_code = $1`, [code])).rows[0] ?? null
    const procs = (await pool.query(
      `select pp.proc_code, coalesce(pp.proc_name, p.proc_name) as proc_name, pp.proc_color, p.kind, pp.qty::float8 as qty, pp.unit_price::float8 as unit_price,
              pp.product_name, ls.line_name, ls.base_headcount,
              -- 도장·쇼트는 설비라 ST 대상 아님: 이름에 '도장'·'쇼트'가 있거나, 거치는 설비가 모두 제외 설비(쇼트·도장)
              (coalesce(pp.proc_name, p.proc_name) ~ '도장|쇼트' or (exists (select 1 from st_wip_equip w join st_equip e using (equip) where w.wip_code = pp.proc_code)
                 and not exists (select 1 from st_wip_equip w join st_equip e using (equip) where w.wip_code = pp.proc_code and not e.excluded))) as no_st
       from st_product_proc pp join st_proc p using (proc_code)
       left join st_line_std ls on ls.line_code = pp.proc_code
       where pp.product_code = $1 and pp.product_color = $2
       order by (p.kind = '라인') desc, pp.proc_code`, [code, color])).rows
    const assembly = await loadSt(await assemblyFor(code))
    const procCodes = procs.filter(p => p.kind === '공정').map(p => p.proc_code)
    // 재공 묶음에 들어 있는 재공은 대표 재공의 공정 ST를 같이 씀
    const reps = procCodes.length ? (await pool.query(
      `select st_code from st_item where kind = '공정' and product_codes && $1::text[]`, [procCodes])).rows.map(r => r.st_code) : []
    const procSt = await loadSt(Array.from(new Set([...procCodes, ...reps])))
    const records = await loadRecords([code, ...procCodes])
    // 생산일지_가공의 세부 공정별 기준인원·표준시간 (월 가공실적 올릴 때 저장)
    const steps = procCodes.length ? (await pool.query(
      `select w.wip_code, w.equip, w.step_name, w.headcount, w.std_sec::float8 as std_sec, w.last_date,
              coalesce(e.excluded, false) as excluded   -- 쇼트·도장 등 ST 대상 아닌 설비
       from st_wip_equip w left join st_equip e using (equip)
       where w.wip_code = any($1) and w.std_sec is not null order by w.wip_code, w.step_name, w.equip`, [procCodes])).rows : []
    // 생산일지_포장실적상세의 조립라인별 기준인원·표준시간 (조립 실적 올릴 때 저장). 이 색상이 없으면 화면이 다른 색상 최근 값을 씀
    const packs = (await pool.query(
      `select color, line, headcount, std_sec::float8 as std_sec, cnt, qty::float8 as qty, last_date
       from st_product_pack where product_code = $1 and std_sec > 0 order by last_date desc nulls last`, [code])).rows
    return NextResponse.json({
      ok: true, code, color, colors, wage, series: meta?.series ?? null,
      product_name: procs[0]?.product_name ?? meta?.item_name ?? null,
      procs, assembly, procSt, records, steps, packs,
    })
  } catch (e: any) {
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '조회 실패' }, { status: 500 })
  }
}
