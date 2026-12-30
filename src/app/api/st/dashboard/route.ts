import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { NEEDS_MIGRATION } from '@/lib/st-db'

export const dynamic = 'force-dynamic'

// 대시보드: ST 현황 · 다시 확정할 것 · 새 조립라인 · 실적 끊긴 설비 · 최근 올리기
export async function GET() {
  try {
    const q = async (sql: string, args: any[] = []) => (await pool.query(sql, args)).rows
    const st = (await q(
      `with latest as (select distinct on (st_code) st_code, version_id, status from st_version order by st_code, version_no desc)
       select i.kind,
              count(*)::int as total,
              count(*) filter (where exists (select 1 from st_balance b where b.st_code = i.st_code and b.status = '확정' and b.version_id = l.version_id))::int as fixed
       from st_item i left join latest l using (st_code) group by i.kind`))
    // 요소작업이 바뀌어 확정 편성을 다시 확정해야 하는 것
    const restale = await q(
      `with latest as (select distinct on (st_code) st_code, version_id, version_no from st_version order by st_code, version_no desc)
       select i.st_code, i.name, i.kind, l.version_no, array_agg(b.headcount order by b.headcount) as heads
       from st_balance b join st_item i using (st_code) join latest l using (st_code)
       where b.status = '확정' and b.version_id <> l.version_id
       group by i.st_code, i.name, i.kind, l.version_no order by i.st_code limit 50`)
    const uploads = await q(`select distinct on (kind) kind, file_name, created_at from st_upload_log order by kind, created_at desc`)
    // 새 조립라인: 가공비를 두 번 이상 올렸을 때, 마지막 올리기에서 처음 나온 라인
    const procLogs = await q(`select created_at from st_upload_log where kind = '가공비' order by created_at desc limit 2`)
    const newLines = procLogs.length === 2 ? await q(
      `select p.proc_code, p.proc_name, (select count(distinct product_code)::int from st_product_proc pp where pp.proc_code = p.proc_code) as products
       from st_proc p where p.kind = '라인' and p.proc_name like '라인]%' and p.proc_name !~ '도장|쇼트' and p.first_seen >= $1 order by p.proc_name`, [procLogs[0].created_at]) : []
    // 새 설비: 마지막 가공실적 올리기에서 처음 나온 설비 / 실적 끊긴 설비: 마지막 실적이 전체 최신 실적보다 3개월 넘게 전
    const eqLog = (await q(`select summary from st_upload_log where kind = '가공실적' order by created_at desc limit 1`))[0]
    const latest = (await q(`select max(last_date) as d from st_equip`))[0]?.d as string | null
    let staleEquips: any[] = []
    if (latest) {
      const t = new Date(+latest.slice(0, 4), +latest.slice(4, 6) - 1 - 3, +latest.slice(6, 8))
      const cut = `${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}`
      staleEquips = await q(`select equip, plant, last_date from st_equip where not excluded and last_date < $1 order by last_date`, [cut])
    }
    const kpi = await stKpi(q)
    return NextResponse.json({
      ok: true, st, restale, uploads, newLines, staleEquips, latestRecord: latest, kpi,
      newEquips: eqLog?.summary?.equips_before > 0 ? eqLog.summary.new_equips ?? [] : [],
    })
  } catch (e: any) {
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '조회 실패' }, { status: 500 })
  }
}

// ── ST 입력 KPI: 최근 3개월 생산한 것 중 ST가 있어야 할 것 대비 입력·확정 비율 (라인·설비별) ──
// 조립 = 생산일지_포장실적상세(st_product_pack)에 최근 실적이 있는 제품 단품(상품·A/S 재공 제외) → 그 단품을 묶은 조립 ST(단품코드 묶음 또는 시리즈)
// 가공 = 생산일지_가공(st_wip_equip)에 최근 실적이 있는 재공 (쇼트·도장 등 제외 설비, 이름에 도장·쇼트 제외) → 그 재공의 공정 ST(자기 ST 또는 재공 묶음)
// 입력 = ST가 있고 최신 버전 요소작업 시간 합계 > 0 (묶음만 만든 '전체 작업' 0초 ST는 미입력), 확정 = 최신 버전에 확정 편성이 있음. 목표(%)는 st_setting kpi_target_조립 / kpi_target_가공
const cutOf = (latest: string | null, months = 3) => {
  if (!latest) return '00000000'
  const t = new Date(+latest.slice(0, 4), +latest.slice(4, 6) - 1 - months, +latest.slice(6, 8))
  return `${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}`
}
async function stKpi(q: (sql: string, args?: any[]) => Promise<any[]>) {
  const fixedSql = (alias: string) => `exists (select 1 from st_balance b where b.st_code = ${alias}.st_code and b.status = '확정'
      and b.version_id = (select version_id from st_version v where v.st_code = ${alias}.st_code order by version_no desc limit 1))`
  const enteredSql = (alias: string) => `coalesce((select sum(e.sec) from st_element e where e.version_id =
      (select version_id from st_version v where v.st_code = ${alias}.st_code order by version_no desc limit 1)), 0) > 0`
  const packLatest = (await q(`select max(last_date) as d from st_product_pack`))[0]?.d ?? null
  const asm = await q(
    `with p as (   -- 단품마다 최근 3개월 생산량이 가장 많은 조립라인 하나
       select distinct on (product_code) product_code, line, qty, last_date from (
         select product_code, line, sum(qty)::float8 as qty, max(last_date) as last_date from st_product_pack pk
         where last_date >= $1 and line !~ '도장|쇼트'   -- 제품만 (사별단품마스터 상/제품구분), 도장·쇼트 외부출고 라인 제외
           and exists (select 1 from st_item_type t where t.item_code = split_part(pk.product_code, '-', 1) and t.prod_type = '제품')
         group by product_code, line) x
       order by product_code, qty desc nulls last)
     select p.*, (select c.item_name from st_code_series c where c.item_code = p.product_code limit 1) as name, s.st_code, (s.st_code is not null and ${enteredSql('s')}) as entered, (s.st_code is not null and ${fixedSql('s')}) as fixed
     from p left join lateral (
       select i.st_code from st_item i where i.kind = '라인 조립'
         and (p.product_code = any (i.product_codes)
              or exists (select 1 from st_code_series c where c.item_code = p.product_code and upper(c.series) = any (select upper(x) from unnest(i.series) x)))
       order by (p.product_code = any (i.product_codes)) desc, i.st_code limit 1) s on true`, [cutOf(packLatest)])
  const eqLatest = (await q(`select max(last_date) as d from st_wip_equip`))[0]?.d ?? null
  const proc = await q(
    `select w.equip as line, w.wip_code as product_code, coalesce(pr.proc_name, w.part_name) as name, w.last_date, s.st_code, (s.st_code is not null and ${enteredSql('s')}) as entered, (s.st_code is not null and ${fixedSql('s')}) as fixed
     from st_wip_equip w join st_equip e on e.equip = w.equip and not e.excluded
     join st_proc pr on pr.proc_code = w.wip_code and pr.kind = '공정' and pr.proc_name !~ '도장|쇼트'
     left join lateral (select i.st_code from st_item i where i.kind = '공정' and (i.st_code = w.wip_code or w.wip_code = any (i.product_codes))
                        order by (i.st_code = w.wip_code) desc limit 1) s on true
     where w.last_date >= $1`, [cutOf(eqLatest)])
  const targets = Object.fromEntries((await q(`select key, value from st_setting where key in ('kpi_target_조립', 'kpi_target_가공')`)).map(r => [r.key, Number(r.value)]))
  const sum = (rows: any[], kind: string, from: string | null) => {
    const by = new Map<string, any[]>()
    for (const r of rows) by.set(r.line ?? '(라인 없음)', [...(by.get(r.line ?? '(라인 없음)') ?? []), r])
    const lines = Array.from(by.entries()).map(([line, rs]) => ({
      line, total: rs.length, entered: rs.filter(r => r.entered).length, fixed: rs.filter(r => r.fixed).length,
      // 아직 ST 시간이 없는 것: 최근 생산이 많은(조립)·최근(가공) 순으로 20개까지
      missing: rs.filter(r => !r.entered).sort((a, b) => (b.qty ?? 0) - (a.qty ?? 0) || String(b.last_date).localeCompare(String(a.last_date))).slice(0, 20)
        .map(r => ({ code: r.product_code, name: r.name ?? null, qty: r.qty ?? null, last_date: r.last_date })),
    })).sort((a, b) => (b.total - b.entered) - (a.total - a.entered))
    return { kind, from, target: targets[`kpi_target_${kind}`] || 80, total: rows.length, entered: rows.filter(r => r.entered).length, fixed: rows.filter(r => r.fixed).length, lines }
  }
  return [sum(asm, '조립', cutOf(packLatest)), sum(proc, '가공', cutOf(eqLatest))]
}

// 목표 바꾸기: { kind: '조립' | '가공', target: 0~100 }
export async function PATCH(req: NextRequest) {
  const b = await req.json().catch(() => ({}))
  const t = Math.round(Number(b.target))
  if (!['조립', '가공'].includes(b.kind) || !(t >= 0 && t <= 100)) return NextResponse.json({ ok: false, error: '목표는 0~100%' }, { status: 400 })
  try {
    await pool.query(`insert into st_setting (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [`kpi_target_${b.kind}`, String(t)])
    return NextResponse.json({ ok: true })
  } catch (e: any) {
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '저장 실패' }, { status: 500 })
  }
}
