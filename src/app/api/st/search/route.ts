import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { NEEDS_MIGRATION } from '@/lib/st-db'
import { isCustomCode } from '@/lib/st'

export const dynamic = 'force-dynamic'

// 상단 통합 검색: 단품 · 재공 · 설비 · ST 를 한 번에. ?q=글자&exact=1(코드 정확히 일치)
export async function GET(req: NextRequest) {
  const sp = new URL(req.url).searchParams
  const q = (sp.get('q') ?? '').trim()
  const exact = sp.get('exact') === '1'
  if (q.length < 2) return NextResponse.json({ ok: true, products: [], wips: [], equips: [], sts: [] })
  const code = exact ? q.toUpperCase() : `${q.toUpperCase()}%`
  const name = exact ? '' :'%' + q.replace(/[%_]/g, '').split(/\s+/).filter(Boolean).join('%') + '%'   // 정확히 일치면 이름 검색은 끔
  const op = exact ? '=' : 'like'
  try {
    const [products, wips, equips, sts] = await Promise.all([
      pool.query(`select product_code as code, max(product_name) as name from st_product_proc
                  where product_code ${op} $1 or product_name ilike $2 group by product_code order by product_code limit 80`, [code, name]),
      pool.query(`select proc_code as code, proc_name as name from st_proc where kind = '공정' and (proc_code ${op} $1 or proc_name ilike $2)
                  order by proc_name limit 15`, [code, name]),
      pool.query(`select equip, plant from st_equip where not excluded and (upper(equip) ${op} $1 or equip ilike $2) order by equip limit 10`, [exact ? code : `%${q.toUpperCase()}%`, name]),
      pool.query(`select st_code, name, kind from st_item where upper(st_code) ${op} $1 or name ilike $2 or ($3 = any (product_codes)) order by kind desc, st_code limit 10`, [code, name, q.toUpperCase()]),
    ])
    // 주문품·비규격 단품은 빼고 보여 줌 (정확히 일치면 그대로)
    const prods = exact ? products.rows : products.rows.filter(p => !isCustomCode(p.code, p.name)).slice(0, 15)
    return NextResponse.json({ ok: true, products: prods, wips: wips.rows, equips: equips.rows, sts: sts.rows })
  } catch (e: any) {
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '검색 실패' }, { status: 500 })
  }
}
