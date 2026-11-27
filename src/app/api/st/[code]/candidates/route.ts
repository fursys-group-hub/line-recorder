import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { NEEDS_MIGRATION } from '@/lib/st-db'
import { isCustomCode } from '@/lib/st'

export const dynamic = 'force-dynamic'

// 조립 ST에 묶을 단품코드 추천
//  ① 출고량 CSV 시리즈표에서 같은 시리즈 (출고 실적 있는 단품)
//  ② 가공비 데이터(ERP 전체)에서 같은 조립라인을 거치고, 이름·코드에 시리즈명이나 이미 묶은 코드 앞자리가 들어간 단품 (수출·주문품·출고 없는 코드까지)
//  ?q=검색어 → 시리즈와 상관없이 코드·이름으로 찾기
//  주문품·비규격(CHXX·MCI·FH… 코드, 부품출고)은 기본으로 빼고, ?custom=1 이면 포함
export async function GET(req: NextRequest, { params }: { params: { code: string } }) {
  const code = decodeURIComponent(params.code)
  const sp = new URL(req.url).searchParams
  const q = (sp.get('q') ?? '').trim()
  const withCustom = sp.get('custom') === '1'
  try {
    const it = (await pool.query(`select series, product_codes, line_code from st_item where st_code = $1`, [code])).rows[0]
    if (!it) return NextResponse.json({ ok: false, error: '없는 ST 항목' }, { status: 404 })
    const series: string[] = it.series ?? []
    // 이름에 들어갈 말: 시리즈명 + 묶은 코드 앞 4자리
    const words = Array.from(new Set([...series, ...(it.product_codes ?? []).map((c: string) => c.slice(0, 4))].filter(s => s && s.length >= 2)))
    const pats = words.map(s => `%${s}%`)      // 이름: 포함
    const heads = words.map(s => `${s}%`)      // 코드: 앞자리 일치 (FHT800… 같은 다른 제품 수출코드가 섞이지 않게)
    const bound = `(select array_agg(i.st_code) from st_item i where i.kind = '라인 조립' and i.st_code <> $1 and x.item_code = any (i.product_codes))`
    const sql = q
      ? `select x.item_code, max(x.item_name) as item_name, string_agg(distinct x.src, '·') as src, ${bound} as bound from (
           select item_code, item_name, '출고' as src from st_code_series where item_code ilike $2 or item_name ilike $2
           union all select distinct product_code, product_name, 'ERP' from st_product_proc where product_code ilike $2 or product_name ilike $2
         ) x group by x.item_code order by x.item_code limit 500`
      : `select x.item_code, max(x.item_name) as item_name, string_agg(distinct x.src, '·') as src, ${bound} as bound from (
           select item_code, item_name, '출고' as src from st_code_series where upper(series) = any (select upper(s) from unnest($2::text[]) s)
           union all
           select distinct pp.product_code, pp.product_name, 'ERP' from st_product_proc pp
           where cardinality($3::text[]) > 0
             and (pp.product_name ilike any ($3::text[]) or pp.product_code ilike any ($5::text[]))
             and ($4::text is null or exists (select 1 from st_product_proc l where l.product_code = pp.product_code and l.proc_code = $4))
         ) x group by x.item_code order by (string_agg(distinct x.src, '·') like '%출고%') desc, x.item_code limit 1000`
    const { rows } = await pool.query(sql, q ? [code, `%${q}%`] : [code, series, pats, it.line_code ?? null, heads])
    const items = withCustom ? rows : rows.filter((r: any) => !isCustomCode(r.item_code, r.item_name))
    return NextResponse.json({ ok: true, series, q, items, hiddenCustom: rows.length - items.length })
  } catch (e: any) {
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '조회 실패' }, { status: 500 })
  }
}
