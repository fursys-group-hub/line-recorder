import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'

export const dynamic = 'force-dynamic'
const NEEDS_MIGRATION = new Set(['42P01', '42703'])

/** 'CH5200-A941L' → 'CH5200' (색상 뗀 단품코드). 라인레코더 item_code 와 같은 형태 */
function baseCode(code: string) {
  return code.trim().toUpperCase().split('-')[0]
}

// 단품코드↔시리즈 현황: 시리즈별 코드 수, 직접 추가한 신제품 목록, 검색
export async function GET(req: NextRequest) {
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim()
  try {
    const summary = await pool.query(
      `select count(*)::int as codes, count(distinct upper(series))::int as series,
              count(*) filter (where source = '직접 추가')::int as manual, max(updated_at) as updated_at
       from st_code_series`)
    const manual = await pool.query(
      `select item_code, series, item_name, updated_at from st_code_series
       where source = '직접 추가' order by updated_at desc limit 100`)
    const found = q
      ? (await pool.query(
          `select item_code, series, item_name, source from st_code_series
           where item_code ilike $1 or series ilike $1 or item_name ilike $1 order by item_code limit 50`, [`%${q}%`])).rows
      : []
    return NextResponse.json({ ok: true, summary: summary.rows[0], manual: manual.rows, found })
  } catch (e: any) {
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '조회 실패' }, { status: 500 })
  }
}

// 등록: { rows:[{code, series, name}], source:'출고량'|'직접 추가' }
// - 출고량: CSV에서 읽은 전체 목록. 같은 코드는 시리즈·단품명을 최신으로 갱신 (직접 추가한 코드는 출고가 생기면 '출고량'으로 바뀜)
// - 직접 추가: 출고 실적이 아직 없는 신제품
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const source = body.source === '직접 추가' ? '직접 추가' : '출고량'
  const rows: { code: string; series: string; name?: string; qty?: number }[] = Array.isArray(body.rows) ? body.rows : []
  const clean = new Map<string, { series: string; name: string | null; qty: number | null }>()
  for (const r of rows) {
    const code = baseCode(String(r?.code ?? ''))
    const series = String(r?.series ?? '').trim()
    if (!/^[A-Z0-9]{2,30}$/.test(code) || !series || series.length > 60) continue
    const qty = Number(r?.qty)
    clean.set(code, { series, name: r?.name ? String(r.name).trim().slice(0, 200) : null, qty: Number.isFinite(qty) && r?.qty != null ? qty : null })
  }
  if (!clean.size) return NextResponse.json({ ok: false, error: '넣을 수 있는 코드가 없어요 (코드·시리즈 확인)' }, { status: 400 })
  if (clean.size > 20000) return NextResponse.json({ ok: false, error: '한 번에 2만 개까지 넣을 수 있어요' }, { status: 400 })

  const codes = Array.from(clean.keys())
  const series = codes.map(c => clean.get(c)!.series)
  const names = codes.map(c => clean.get(c)!.name)
  const qtys = codes.map(c => clean.get(c)!.qty)
  try {
    const { rows: out } = await pool.query(
      `insert into st_code_series (item_code, series, item_name, source, qty12)
       select c, s, n, $4::text, q from unnest($1::text[], $2::text[], $3::text[], $5::numeric[]) as t(c, s, n, q)
       on conflict (item_code) do update set
         series = excluded.series,
         item_name = coalesce(excluded.item_name, st_code_series.item_name),
         source = excluded.source,
         qty12 = coalesce(excluded.qty12, st_code_series.qty12),
         updated_at = now()
       returning (xmax = 0) as inserted`, [codes, series, names, source, qtys])
    const inserted = out.filter(r => r.inserted).length
    return NextResponse.json({ ok: true, inserted, updated: out.length - inserted })
  } catch (e: any) {
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '저장 실패' }, { status: 500 })
  }
}

// 직접 추가한 코드 삭제: ?code=
export async function DELETE(req: NextRequest) {
  const code = baseCode(new URL(req.url).searchParams.get('code') ?? '')
  try {
    await pool.query(`delete from st_code_series where item_code = $1 and source = '직접 추가'`, [code])
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ ok: false, error: '삭제 실패' }, { status: 500 })
  }
}

// 시디즈 사별단품마스터목록의 상/제품구분: { rows: [[단품코드, 상/제품구분], ...], reset: 첫 묶음이면 true (전체 교체) }
// 색상별로 여러 줄 → 색상 뗀 코드로 묶고, 하나라도 '제품'이면 제품
export async function PUT(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const rows: any[] = Array.isArray(body.rows) ? body.rows : []
  const m = new Map<string, string>()
  // [단품코드, 상/제품구분, 단품색상?, 사용구분?] — 색상·사용구분이 있으면 단품·색상별 사용구분도 저장
  const use = new Map<string, [string, string, string]>()
  for (const r of rows) {
    const full = String(r?.[0] ?? '').trim().toUpperCase(), col = String(r?.[2] ?? '').trim().toUpperCase(), u = String(r?.[3] ?? '').trim()
    if (full && full.length <= 60 && col && col.length <= 30 && u && u.length <= 20) use.set(`${full}::${col}`, [full, col, u])
    const code = baseCode(String(r?.[0] ?? '')), type = String(r?.[1] ?? '').trim()
    if (!/^[A-Z0-9]{2,30}$/.test(code) || !type || type.length > 20) continue
    if (m.get(code) !== '제품') m.set(code, type)
  }
  if (rows.length > 50000) return NextResponse.json({ ok: false, error: '한 번에 5만 행까지 보낼 수 있어요' }, { status: 400 })
  const codes = Array.from(m.keys()), types = codes.map(c => m.get(c)!)
  const client = await pool.connect()
  try {
    await client.query('begin')
    if (body.reset) { await client.query('delete from st_item_type'); if (use.size) await client.query('delete from st_color_use') }
    if (use.size) {
      const u = Array.from(use.values())
      await client.query(
        `insert into st_color_use (item_code, color, use_kind) select * from unnest($1::text[], $2::text[], $3::text[])
         on conflict (item_code, color) do update set use_kind = excluded.use_kind`, [u.map(x => x[0]), u.map(x => x[1]), u.map(x => x[2])])
    }
    await client.query(
      `insert into st_item_type (item_code, prod_type)
       select c, t from unnest($1::text[], $2::text[]) as x(c, t)
       on conflict (item_code) do update set
         prod_type = case when st_item_type.prod_type = '제품' then '제품' else excluded.prod_type end, updated_at = now()`, [codes, types])
    await client.query('commit')
    return NextResponse.json({ ok: true, codes: codes.length })
  } catch (e: any) {
    await client.query('rollback').catch(() => {})
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '저장 실패' }, { status: 500 })
  } finally { client.release() }
}
