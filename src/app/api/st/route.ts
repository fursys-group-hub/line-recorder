import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { NEEDS_MIGRATION } from '@/lib/st-db'

export const dynamic = 'force-dynamic'

// ST 항목 목록 (조립·공정) — 요소작업 합계, 확정된 인원별 편성
export async function GET() {
  try {
    const { rows } = await pool.query(`
      with latest as (
        select distinct on (st_code) version_id, st_code, version_no, status
        from st_version order by st_code, version_no desc
      )
      select i.st_code, i.kind, i.name, i.line, i.product_codes, i.series, i.video_url,
             l.version_no, l.status,
             (select coalesce(sum(sec) filter (where not lot),0)::float8 from st_element e where e.version_id = l.version_id) as w,
             (select count(*)::int from st_element e where e.version_id = l.version_id) as n,
             (select coalesce(json_agg(json_build_object('headcount', b.headcount, 'cycle_sec', b.cycle_sec::float8, 'status', b.status, 'stale', b.version_id is distinct from l.version_id) order by b.headcount), '[]')
                from st_balance b where b.st_code = i.st_code) as balances,
             (select count(*)::int from line_records r where r.item_code = any (i.product_codes || i.st_code) and r.st_seconds is not null) as records
      from st_item i left join latest l on l.st_code = i.st_code
      order by i.kind desc, i.st_code`)
    return NextResponse.json({ ok: true, items: rows })
  } catch (e: any) {
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: 'ST 목록 조회 실패' }, { status: 500 })
  }
}

// 새 ST 항목: { st_code, kind:'라인 조립'|'공정', name, line?, product_codes?, elements?:[{element_name, sec, wp_no?, wp_name?}], source? }
// 공정 ST는 보통 st_code = 공정(재공) 코드. 요소작업이 없으면 '전체 작업' 한 줄로 시작
export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => ({}))
  const code = String(b.st_code ?? '').trim()
  const kind = b.kind === '공정' ? '공정' : '라인 조립'
  if (!code || code.length > 60) return NextResponse.json({ ok: false, error: 'ST 코드를 넣어 주세요' }, { status: 400 })
  const els: any[] = Array.isArray(b.elements) && b.elements.length ? b.elements : [{ element_name: '전체 작업', sec: Number(b.sec) || 0 }]
  const client = await pool.connect()
  try {
    await client.query('begin')
    const ex = await client.query('select 1 from st_item where st_code = $1', [code])
    if (ex.rows.length) { await client.query('rollback'); return NextResponse.json({ ok: false, error: '이미 있는 ST 코드예요' }, { status: 409 }) }
    const products = (Array.isArray(b.product_codes) ? b.product_codes : []).map((s: unknown) => String(s).trim().toUpperCase()).filter(Boolean)
    await client.query(
      `insert into st_item (st_code, kind, name, line, product_codes) values ($1,$2,$3,$4,$5)`,
      [code, kind, b.name ? String(b.name).slice(0, 200) : null, b.line ? String(b.line).slice(0, 40) : null, products])
    const v = await client.query(
      `insert into st_version (st_code, version_no, status, method, source, reason, created_by)
       values ($1, 1, $2, $3, $4, '새로 등록', '관리자') returning version_id`,
      [code, b.status === '추정' ? '추정' : '측정', b.method ?? null, b.source ?? null])
    let seq = 0
    for (const e of els) {
      seq++
      const sec = Number(e.sec) || 0
      await client.query(
        `insert into st_element (version_id, seq, wp_no, wp_name, element_name, sec, meas, meas_excluded) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [v.rows[0].version_id, seq, e.wp_no ?? 1, e.wp_name ?? null, String(e.element_name || '작업').slice(0, 200), sec, [sec], [false]])
    }
    await client.query('commit')
    return NextResponse.json({ ok: true })
  } catch (e: any) {
    await client.query('rollback').catch(() => {})
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '등록 실패' }, { status: 500 })
  } finally {
    client.release()
  }
}
