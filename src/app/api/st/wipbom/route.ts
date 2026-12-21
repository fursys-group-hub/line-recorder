import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { NEEDS_MIGRATION } from '@/lib/st-db'
import { erpQuery, erpReady } from '@/lib/erp'

export const dynamic = 'force-dynamic'
const fail = (e: any, msg: string) => NEEDS_MIGRATION.has(e?.code)
  ? NextResponse.json({ ok: false, needsMigration: true })
  : NextResponse.json({ ok: false, error: msg }, { status: 500 })

// 사업장은 시디즈평택공장 고정 (사용자 결정 26.12.21)
const STORE = 'PSE'

// BOM이 비슷한 재공 추천 (묶음 관리 > 재공 묶음)
// GET ?equip=설비 → 그 설비를 거치는 재공 목록 + 보관된 BOM(있으면). 색상은 가공비에서 그 재공이 가장 많이 쓰인 재공 색상
export async function GET(req: NextRequest) {
  const sp = new URL(req.url).searchParams
  const equip = (sp.get('equip') ?? '').trim(), store = STORE
  try {
    if (!equip) {
      const { rows } = await pool.query(
        `select e.equip, count(*)::int as wips from st_equip e join st_wip_equip w using (equip)
         join st_proc p on p.proc_code = w.wip_code and p.kind = '공정'
         where not e.excluded group by e.equip order by e.equip`)
      return NextResponse.json({ ok: true, equips: rows, erp: erpReady() })
    }
    const wage = Number((await pool.query(`select value from st_setting where key = 'wage_rate'`)).rows[0]?.value) || 6.62
    const { rows } = await pool.query(
      `select w.wip_code as code, coalesce(pr.proc_name, w.part_name) as name, w.last_date,
              (select pp.proc_color from st_product_proc pp where pp.proc_code = w.wip_code and pp.proc_color is not null
                 group by pp.proc_color order by count(*) desc, pp.proc_color limit 1) as color,
              (select round(avg(unit_price), 1)::float8 from st_product_proc pp where pp.proc_code = w.wip_code and pp.unit_price > 0) as price,
              (select coalesce(array_agg(x.equip order by x.equip), '{}') from st_wip_equip x join st_equip e using (equip) where x.wip_code = w.wip_code and not e.excluded) as equips,
              (select i.st_code from st_item i where i.kind = '공정' and (i.st_code = w.wip_code or w.wip_code = any (i.product_codes))
                 order by (i.st_code = w.wip_code) desc limit 1) as st_code
       from st_wip_equip w join st_proc pr on pr.proc_code = w.wip_code and pr.kind = '공정'
       where w.equip = $1 order by w.wip_code`, [equip])
    const boms = store ? (await pool.query(
      `select wip_code, color, mats, fetched_at from st_wip_bom where store = $1 and wip_code = any ($2::text[])`, [store, rows.map(r => r.code)])).rows : []
    const items = rows.map(r => {
      const b = boms.find(x => x.wip_code === r.code && x.color === r.color)
      return { ...r, erp_sec: r.price != null ? r.price / wage : null, mats: b?.mats ?? null, fetched_at: b?.fetched_at ?? null }
    })
    return NextResponse.json({ ok: true, items })
  } catch (e: any) { return fail(e, '조회 실패') }
}

// POST { code, color } → ERP 통합BOM 조회(integrated-bom-tree)로 1레벨 자재를 받아 보관 (화면이 하나씩 차례로 부름)
export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => ({}))
  const store = STORE, code = String(b.code ?? '').trim().toUpperCase(), color = String(b.color ?? '').trim().toUpperCase()
  if (!store || !code || !color || [store, code, color].some(v => v.length > 30)) return NextResponse.json({ ok: false, kind: '입력 오류', error: '재공코드·색상이 필요해요' }, { status: 400 })
  const r = await erpQuery('integrated-bom-tree', { itemCode: code, itemColor: color, storeCode: store }, req)
  if (!r.ok) return NextResponse.json({ ok: false, kind: r.kind, error: r.message, requestId: r.requestId })
  const m = new Map<string, { code: string; color: string; name: string | null; qty: number | null }>()
  for (const x of r.rows) {
    if (x.level !== 1) continue
    const c = String(x.itemCode ?? '').trim(), col = String(x.itemColor ?? 'XX').trim() || 'XX', k = `${c}::${col}`, prev = m.get(k), q = x.realQty == null ? null : Number(x.realQty)
    if (!c) continue
    m.set(k, { code: c, color: col, name: x.itemName == null ? null : String(x.itemName).trim(), qty: prev ? (prev.qty == null || q == null ? null : prev.qty + q) : q })
  }
  const mats = Array.from(m.values())
  try {
    await pool.query(
      `insert into st_wip_bom (wip_code, color, store, mats, fetched_at) values ($1, $2, $3, $4, now())
       on conflict (wip_code, color, store) do update set mats = excluded.mats, fetched_at = now()`, [code, color, store, JSON.stringify(mats)])
    return NextResponse.json({ ok: true, empty: !r.rows.length, mats })
  } catch (e: any) { return fail(e, '저장 실패') }
}
