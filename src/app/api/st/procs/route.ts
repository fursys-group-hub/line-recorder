import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'

export const dynamic = 'force-dynamic'
const NEEDS_MIGRATION = new Set(['42P01', '42703'])

// 가공비(제품별 공정) 현황
export async function GET() {
  try {
    const { rows } = await pool.query(
      `select (select count(distinct product_code) from st_product_proc)::int as products,
              (select count(*) from (select distinct product_code, product_color from st_product_proc) x)::int as variants,
              (select count(*) from st_product_proc)::int as links,
              (select count(*) from st_proc where kind = '공정')::int as procs,
              (select count(*) from st_proc where kind = '라인')::int as lines,
              (select max(updated_at) from st_product_proc) as updated_at`)
    return NextResponse.json({ ok: true, summary: rows[0] })
  } catch (e: any) {
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '조회 실패' }, { status: 500 })
  }
}

// 올리기: 데이터링크 가공비 추출 CSV를 화면에서 읽어 묶음으로 보냄
// body: { reset: 첫 묶음이면 true (기존 제품-공정 연결을 지우고 새로 채움), rows: [제품코드, 제품컬러, 제품명, 제품구분, 공정코드, 공정명, 종류(라인|공정), 소요량, 가공단가, 재공컬러][] }
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const rows: unknown[][] = Array.isArray(body.rows) ? body.rows : []
  if (rows.length > 20000) return NextResponse.json({ ok: false, error: '한 번에 2만 행까지' }, { status: 400 })
  // 0 제품코드, 1 제품컬러, 2 제품명, 3 제품구분, 4 공정코드, 5 공정명, 6 종류, 7 소요량, 8 가공단가, 9 재공컬러
  const cols: (string | number | null)[][] = [[], [], [], [], [], [], [], [], [], []]
  const seen = new Set<string>()
  for (const r of rows) {
    const product = String(r?.[0] ?? '').trim().toUpperCase()
    const color = String(r?.[1] ?? '').trim().toUpperCase().slice(0, 30)
    const proc = String(r?.[4] ?? '').trim().toUpperCase()
    const kind = r?.[6] === '라인' ? '라인' : '공정'
    const k = product + '|' + color + '|' + proc
    if (!/^[A-Z0-9-]{2,40}$/.test(product) || !/^[A-Z0-9-]{2,40}$/.test(proc) || seen.has(k)) continue
    seen.add(k)
    const qty = Number(r?.[7]); const price = Number(r?.[8])
    cols[0].push(product); cols[1].push(color); cols[2].push(String(r?.[2] ?? '').slice(0, 200) || null); cols[3].push(String(r?.[3] ?? '').slice(0, 10) || null)
    cols[4].push(proc); cols[5].push(String(r?.[5] ?? '').slice(0, 200) || null); cols[6].push(kind)
    cols[7].push(Number.isFinite(qty) && r?.[7] !== '' ? qty : null); cols[8].push(Number.isFinite(price) && r?.[8] !== '' ? price : null)
    cols[9].push(String(r?.[9] ?? '').trim().toUpperCase().slice(0, 30) || null)
  }
  const client = await pool.connect()
  try {
    await client.query('begin')
    if (body.reset === true) {
      await client.query('delete from st_product_proc')
      // 올리기 이력 (첫 묶음 시각 이후 처음 나온 조립라인 = 새 조립라인)
      await client.query(`insert into st_upload_log (kind, file_name) values ('가공비', $1)`, [String(body.file_name ?? '').slice(0, 200)])
    }
    await client.query(
      `insert into st_proc (proc_code, proc_name, kind)
       select distinct on (c) c, n, k from unnest($1::text[], $2::text[], $3::text[]) as t(c, n, k) order by c
       on conflict (proc_code) do update set proc_name = coalesce(excluded.proc_name, st_proc.proc_name), kind = excluded.kind, updated_at = now()`,
      [cols[4], cols[5], cols[6]])
    await client.query(
      `insert into st_product_proc (product_code, product_color, product_name, product_kind, proc_code, qty, unit_price, proc_color, proc_name)
       select * from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::numeric[], $7::numeric[], $8::text[], $9::text[])
       on conflict (product_code, product_color, proc_code) do update set product_name = excluded.product_name, product_kind = excluded.product_kind,
         qty = excluded.qty, unit_price = excluded.unit_price, proc_color = excluded.proc_color, proc_name = excluded.proc_name, updated_at = now()`,
      [cols[0], cols[1], cols[2], cols[3], cols[4], cols[7], cols[8], cols[9], cols[5]])
    await client.query('commit')
    return NextResponse.json({ ok: true, saved: cols[0].length })
  } catch (e: any) {
    await client.query('rollback').catch(() => {})
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '저장 실패' }, { status: 500 })
  } finally {
    client.release()
  }
}
