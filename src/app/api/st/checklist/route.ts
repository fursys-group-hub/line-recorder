import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { NEEDS_MIGRATION } from '@/lib/st-db'
import { isCustomCode } from '@/lib/st'

export const dynamic = 'force-dynamic'

// 시리즈별 ST 점검표: 출고량 CSV의 단품코드(주문품 제외)를 시리즈별로, 조립 ST 점검 상태를 매김
//   done = 연결된 조립 ST에 지금 버전으로 확정된 인원별 편성이 있음
//   st   = 조립 ST는 있지만 아직 확정 편성이 없음 (또는 요소작업이 바뀌어 다시 확정 필요)
//   none = 연결된 조립 ST가 없음
// 연결: 단품 묶음(product_codes)에 있으면 그것, 없으면 시리즈로 연결된 조립 ST (단품별 ST 화면과 같은 규칙)
// '사용 코드' = 최근 12개월 출고량(qty12) > 0. 출고량을 아직 qty와 함께 안 올렸으면(qty12 없음) 모두 사용 코드로 봄
// 사별단품마스터(st_item_type)를 올렸으면 상/제품구분 '제품'만 집계 (상품·마스터에 없는 코드는 건수만 알려 줌)
export async function GET() {
  try {
    const all = (await pool.query(
      `select c.item_code, c.series, c.item_name, c.source, c.qty12::float8 as qty12, t.prod_type
       from st_code_series c left join st_item_type t using (item_code)`)).rows
      .filter(c => !isCustomCode(c.item_code, c.item_name))
    const hasType = (await pool.query(`select exists (select 1 from st_item_type) as e`)).rows[0].e
    const codes = hasType ? all.filter(c => c.prod_type === '제품') : all
    const live = all.some(c => c.qty12 != null) ? all.filter(c => (c.qty12 ?? 0) > 0) : all   // 제외 건수도 사용 코드 기준
    const skipped = hasType ? {
      goods: live.filter(c => c.prod_type && c.prod_type !== '제품').length,
      unknown: live.filter(c => !c.prod_type).length,
    } : null
    const items = (await pool.query(
      `with latest as (select distinct on (st_code) st_code, version_id, status from st_version order by st_code, version_no desc)
       select i.st_code, i.name, i.product_codes, i.series,
              exists (select 1 from st_balance b where b.st_code = i.st_code and b.status = '확정' and b.version_id = l.version_id) as fixed
       from st_item i left join latest l using (st_code) where i.kind = '라인 조립'`)).rows
    const direct = new Map<string, any[]>(), bySeries = new Map<string, any[]>()
    for (const it of items) {
      for (const c of it.product_codes) direct.set(c, [...(direct.get(c) ?? []), it])
      for (const s of it.series) bySeries.set(s.toUpperCase(), [...(bySeries.get(s.toUpperCase()) ?? []), it])
    }
    const hasQty = codes.some(c => c.qty12 != null)
    const groups = new Map<string, any[]>()
    for (const c of codes) {
      const d = direct.get(c.item_code)
      const linked = d ?? bySeries.get(String(c.series).toUpperCase()) ?? []
      const status = linked.some(x => x.fixed) ? 'done' : linked.length ? 'st' : 'none'
      const row = { code: c.item_code, name: c.item_name, qty: c.qty12, used: hasQty ? (c.qty12 ?? 0) > 0 : true, status,
        via: d ? '묶음' : linked.length ? '시리즈' : null, st: linked.map(x => ({ st_code: x.st_code, name: x.name, fixed: x.fixed })) }
      groups.set(c.series, [...(groups.get(c.series) ?? []), row])
    }
    // 출고 없는 코드(단종 등)는 빼고 사용 코드만
    const series = Array.from(groups.entries()).map(([name, all]) => {
      const rows = all.filter(r => r.used), used = rows
      return {
        series: name, total: rows.length, used: used.length,
        done: used.filter(r => r.status === 'done').length, st: used.filter(r => r.status === 'st').length,
        qty: used.reduce((s, r) => s + (r.qty ?? 0), 0), qtyDone: used.filter(r => r.status === 'done').reduce((s, r) => s + (r.qty ?? 0), 0),
        rows: rows.sort((a, b) => (b.qty ?? 0) - (a.qty ?? 0) || a.code.localeCompare(b.code)),
      }
    }).filter(s => s.used).sort((a, b) => b.qty - a.qty || b.used - a.used)
    return NextResponse.json({ ok: true, hasQty, hasType, skipped, series })
  } catch (e: any) {
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '조회 실패' }, { status: 500 })
  }
}
