import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { erpQuery } from '@/lib/erp'

export const dynamic = 'force-dynamic'

// 계획 직접 입력용: 단품의 조립라인(가공비 '라인]' 행)과 재공의 작업설비(월 가공실적)를 찾아 줌. 못 찾으면 비워 둠 (화면에서 고침)
// 재공은 ERP 공정(integrated-bom-routes)의 리드타임(시간)을 모두 더해 돌려줌 → 화면이 8시간 = 1근무일로 가공 날짜를 앞당김
// body: { storeCode, items: [{ code, color }], wips: [{ code, color }] }
export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => ({}))
  const store = String(b.storeCode ?? '').trim()
  const items: { code: string; color: string }[] = Array.isArray(b.items) ? b.items.slice(0, 200) : []
  const wips: { code: string; color: string }[] = Array.isArray(b.wips) ? b.wips.slice(0, 200) : []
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
       where wip_code = any ($1::text[]) order by wip_code, last_date desc nulls last`, [wips.map(w => w.code)])).rows
    // 재공 리드타임: 공정이 없거나 조회 실패면 null (화면은 조립일 그대로 두고 알려 줌)
    const leads: { code: string; color: string; hours: number | null; error?: string }[] = []
    for (const w of wips) {
      if (!store) { leads.push({ ...w, hours: null, error: '사업장 없음' }); continue }
      const r = await erpQuery('integrated-bom-routes', { itemCode: w.code, itemColor: w.color, storeCode: store }, req)
      if (!r.ok) { leads.push({ ...w, hours: null, error: `${r.kind}: ${r.message}` }); continue }
      const hs = r.rows.map((x: any) => Number(x.leadTime)).filter(n => Number.isFinite(n))
      leads.push({ ...w, hours: hs.length ? hs.reduce((a, n) => a + n, 0) : null, error: hs.length ? undefined : '공정 없음' })
    }
    return NextResponse.json({ ok: true, lines, equips, leads })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: '라인을 찾지 못했어요: ' + (e?.message ?? e) }, { status: 500 })
  }
}
