import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'

export const dynamic = 'force-dynamic'

// 품목코드 → 시리즈 (영상 모음 폴더 정리용). body: { codes: string[] }
// 1) 단품코드↔시리즈표  2) 공정(재공) 코드면 그 공정을 쓰는 단품들의 시리즈 중 가장 많은 것
// 3) ST 항목의 시리즈, 없으면 그 ST에 묶인 단품들의 시리즈 중 가장 많은 것 — 폴더 이름은 항상 시리즈명 (못 찾으면 화면에서 '미분류')
// ST 표가 아직 없으면 빈 결과(화면은 '미분류'로 묶음)
export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => ({}))
  const codes: string[] = Array.from(new Set((Array.isArray(b.codes) ? b.codes : []).map((s: unknown) => String(s).trim().toUpperCase()).filter(Boolean))).slice(0, 3000) as string[]
  if (!codes.length) return NextResponse.json({ ok: true, map: {} })
  try {
    const { rows } = await pool.query(
      `with c as (select unnest($1::text[]) as code)
       select c.code, coalesce(
         (select s.series from st_code_series s where s.item_code = c.code),
         (select s.series from st_product_proc pp join st_code_series s on s.item_code = pp.product_code
           where pp.proc_code = c.code group by s.series order by count(*) desc limit 1),
         (select coalesce(i.series[1],
                  (select s.series from st_code_series s where s.item_code = any (i.product_codes) group by s.series order by count(*) desc limit 1))
           from st_item i where c.code = any (i.product_codes) or i.st_code = c.code limit 1)
       ) as series
       from c`, [codes])
    const map: Record<string, string> = {}
    for (const r of rows) if (r.series) map[r.code] = r.series
    return NextResponse.json({ ok: true, map })
  } catch {
    return NextResponse.json({ ok: true, map: {} })
  }
}
