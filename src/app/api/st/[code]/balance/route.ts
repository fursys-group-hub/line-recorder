import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { NEEDS_MIGRATION } from '@/lib/st-db'

export const dynamic = 'force-dynamic'

// 인원별 편성안 저장/확정: { headcount, assign:[요소작업 순서대로 작업자 번호], status:'초안'|'확정', note }
// C/T는 서버에서 최신 버전 요소작업 시간으로 다시 계산해 저장
export async function PUT(req: NextRequest, { params }: { params: { code: string } }) {
  const code = decodeURIComponent(params.code)
  const b = await req.json().catch(() => ({}))
  const n = Number(b.headcount)
  const assign: number[] = Array.isArray(b.assign) ? b.assign.map(Number) : []
  if (!Number.isInteger(n) || n < 1 || n > 30) return NextResponse.json({ ok: false, error: '인원은 1~30명' }, { status: 400 })
  try {
    const v = await pool.query(`select version_id from st_version where st_code = $1 order by version_no desc limit 1`, [code])
    if (!v.rows.length) return NextResponse.json({ ok: false, error: '요소작업이 없어요' }, { status: 400 })
    const vid = v.rows[0].version_id
    const secs: number[] = (await pool.query(`select (case when lot then 0 else sec end)::float8 as sec from st_element  -- 로트 작업은 C/T에서 뺌
       where version_id = $1 order by seq`, [vid])).rows.map(r => r.sec)
    if (assign.length !== secs.length || assign.some(a => !Number.isInteger(a) || a < 1 || a > n))
      return NextResponse.json({ ok: false, error: '배정이 요소작업과 맞지 않아요. 화면을 새로 고쳐 주세요' }, { status: 400 })
    const load = Array(n).fill(0)
    assign.forEach((a, i) => { load[a - 1] += secs[i] })
    const ct = Math.round(Math.max(...load) * 10) / 10
    await pool.query(
      `insert into st_balance (st_code, version_id, headcount, assign, cycle_sec, status, note)
       values ($1,$2,$3,$4,$5,$6,$7)
       on conflict (st_code, headcount) do update set version_id = excluded.version_id, assign = excluded.assign,
         cycle_sec = excluded.cycle_sec, status = excluded.status, note = excluded.note, updated_at = now()`,
      [code, vid, n, assign, ct, b.status === '확정' ? '확정' : '초안', b.note ? String(b.note).slice(0, 500) : null])
    return NextResponse.json({ ok: true, cycle_sec: ct })
  } catch (e: any) {
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '저장 실패' }, { status: 500 })
  }
}

// 편성안 삭제: ?headcount=
export async function DELETE(req: NextRequest, { params }: { params: { code: string } }) {
  const code = decodeURIComponent(params.code)
  const n = Number(new URL(req.url).searchParams.get('headcount'))
  try {
    await pool.query(`delete from st_balance where st_code = $1 and headcount = $2`, [code, n])
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ ok: false, error: '삭제 실패' }, { status: 500 })
  }
}
