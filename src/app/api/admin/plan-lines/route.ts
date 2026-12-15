import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'

export const dynamic = 'force-dynamic'

// 계획 직접 입력용: 단품의 조립라인(가공비 '라인]' 행)과 재공의 작업설비(월 가공실적)를 찾아 줌. 못 찾으면 비워 둠 (화면에서 고침)
// body: { items: [{ code, color }], wips: [code] }
export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => ({}))
  const items: { code: string; color: string }[] = Array.isArray(b.items) ? b.items.slice(0, 200) : []
  const wips: string[] = Array.isArray(b.wips) ? b.wips.slice(0, 500).map(String) : []
  try {
    // 조립라인: 도장·쇼트(외부출고 등)가 아닌 '라인]'을 먼저, 없으면 아무 '라인]'
    const lines = (await pool.query(
      `select distinct on (pp.product_code, pp.product_color) pp.product_code as code, pp.product_color as color, p.proc_name as line, pp.product_name as name
       from st_product_proc pp join st_proc p using (proc_code)
       join unnest($1::text[], $2::text[]) as t(c, k) on pp.product_code = t.c and pp.product_color = t.k
       where p.kind = '라인' and p.proc_name like '라인]%'
       order by pp.product_code, pp.product_color, (p.proc_name ~ '도장|쇼트'), p.proc_name`,
      [items.map(i => i.code), items.map(i => i.color)])).rows
    // 재공 작업설비: 가장 최근 실적이 있는 설비
    const equips = (await pool.query(
      `select distinct on (wip_code) wip_code as code, equip as line from st_wip_equip
       where wip_code = any ($1::text[]) order by wip_code, last_date desc nulls last`, [wips])).rows
    return NextResponse.json({ ok: true, lines, equips })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: '라인을 찾지 못했어요: ' + (e?.message ?? e) }, { status: 500 })
  }
}
