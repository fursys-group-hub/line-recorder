import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { NEEDS_MIGRATION } from '@/lib/st-db'

export const dynamic = 'force-dynamic'

// 조립 실적 올리기 (데이터링크 생산일지_포장실적상세 PRS0010 쿼리 결과)
// body: { file_name, rows: [제품코드, 색상, 생산라인, 건수, 생산량, 최근생산일, 기준인원, 표준시간][] }
// 단품·색상·라인마다 가장 최근 실적의 기준인원·표준시간을 남김 (같은 기간을 다시 올려도 겹치지 않음)
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const rows: unknown[][] = Array.isArray(body.rows) ? body.rows : []
  if (!rows.length || rows.length > 50000) return NextResponse.json({ ok: false, error: '행이 없거나 5만 행을 넘어요' }, { status: 400 })
  const num = (v: unknown) => { const x = String(v ?? '').replace(/[,\s]/g, ''); return /^\d+(\.\d+)?$/.test(x) ? x : null }
  const c: (string | null)[][] = [[], [], [], [], [], [], [], []]
  for (const r of rows) {
    const p = String(r?.[0] ?? '').trim().toUpperCase(), line = String(r?.[2] ?? '').trim()
    if (!p || !line) continue
    const d = String(r?.[5] ?? '').replace(/\D/g, '').slice(0, 8)
    c[0].push(p.slice(0, 60)); c[1].push(String(r?.[1] ?? '').trim().toUpperCase().slice(0, 30)); c[2].push(line.slice(0, 100))
    c[3].push(num(r?.[3])); c[4].push(num(r?.[4])); c[5].push(d.length === 8 ? d : null); c[6].push(num(r?.[6])); c[7].push(num(r?.[7]))
  }
  if (!c[0].length) return NextResponse.json({ ok: false, error: '제품코드·생산라인이 있는 행이 없어요' }, { status: 400 })
  const client = await pool.connect()
  try {
    await client.query('begin')
    const r = await client.query(
      `insert into st_product_pack (product_code, color, line, cnt, qty, last_date, headcount, std_sec)
       select p, col, line, max(cnt::numeric)::int, max(qty::numeric), max(last),
              (array_agg(hc::numeric::int order by last desc nulls last))[1], (array_agg(sec::numeric order by last desc nulls last))[1]
       from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[]) as u(p, col, line, cnt, qty, last, hc, sec)
       group by p, col, line
       on conflict (product_code, color, line) do update set
         cnt = excluded.cnt, qty = excluded.qty,
         headcount = case when excluded.last_date >= coalesce(st_product_pack.last_date, '') then excluded.headcount else st_product_pack.headcount end,
         std_sec   = case when excluded.last_date >= coalesce(st_product_pack.last_date, '') then excluded.std_sec else st_product_pack.std_sec end,
         last_date = greatest(st_product_pack.last_date, excluded.last_date), updated_at = now()`, c)
    const summary = { rows: c[0].length, links: r.rowCount }
    await client.query(`insert into st_upload_log (kind, file_name, summary) values ('조립실적', $1, $2)`, [String(body.file_name ?? '').slice(0, 200), summary])
    await client.query('commit')
    return NextResponse.json({ ok: true, summary })
  } catch (e: any) {
    await client.query('rollback').catch(() => {})
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '저장 실패' }, { status: 500 })
  } finally { client.release() }
}
