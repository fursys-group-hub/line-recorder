import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { NEEDS_MIGRATION } from '@/lib/st-db'

export const dynamic = 'force-dynamic'

// 요소작업 저장 = 새 버전 (세분화·시간 수정). 이전 버전은 이력으로 남음
// body: { reason, status?, method?, source?, elements: [{ wp_no, wp_name, element_name, sec, meas?, meas_excluded?, waste?, value_class?, note?, diff?, diff_note?, clip?: [시작초, 완료초], lot?: 로트마다 한 번 하는 작업 }] }
// 편성안(st_balance)은 요소작업 순서가 바뀌므로 '초안'으로 되돌리고, 요소 수가 같으면 배정은 유지
export async function PUT(req: NextRequest, { params }: { params: { code: string } }) {
  const code = decodeURIComponent(params.code)
  const b = await req.json().catch(() => ({}))
  const els: any[] = Array.isArray(b.elements) ? b.elements : []
  if (!els.length || els.length > 300) return NextResponse.json({ ok: false, error: '요소작업이 1~300개여야 해요' }, { status: 400 })
  for (const e of els) {
    const sec = Number(e?.sec)
    if (!String(e?.element_name ?? '').trim() || !Number.isFinite(sec) || sec < 0 || sec > 99999)
      return NextResponse.json({ ok: false, error: '요소작업 이름과 시간(초)을 확인해 주세요' }, { status: 400 })
  }
  const client = await pool.connect()
  try {
    await client.query('begin')
    const cur = await client.query(`select coalesce(max(version_no),0) as n from st_version where st_code = $1`, [code])
    const v = await client.query(
      `insert into st_version (st_code, version_no, status, method, source, reason, created_by)
       values ($1, $2, $3, $5, $6, $4, '관리자') returning version_id`,
      [code, Number(cur.rows[0].n) + 1, ['추정', '측정', '확정', '검증'].includes(b.status) ? b.status : '측정', String(b.reason ?? '요소작업 수정').slice(0, 200),
       String(b.method ?? '화면에서 수정').slice(0, 60), b.source ? String(b.source).slice(0, 2000) : null])
    const vid = v.rows[0].version_id
    let seq = 0
    for (const e of els) {
      seq++
      const sec = Math.round(Number(e.sec) * 10) / 10
      const meas = Array.isArray(e.meas) && e.meas.length ? e.meas.map(Number).filter(Number.isFinite) : [sec]
      const ex = Array.isArray(e.meas_excluded) && e.meas_excluded.length === meas.length ? e.meas_excluded.map(Boolean) : meas.map(() => false)
      await client.query(
        `insert into st_element (version_id, seq, wp_no, wp_name, element_name, sec, meas, meas_excluded, waste, value_class, note, diff, diff_note, clip, lot)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [vid, seq, Number.isInteger(Number(e.wp_no)) ? Number(e.wp_no) : null, e.wp_name ? String(e.wp_name).slice(0, 100) : null,
         String(e.element_name).trim().slice(0, 200), sec, meas, ex, e.waste ? String(e.waste).slice(0, 100) : null,
         ['VA', 'BVA', 'NVA'].includes(e.value_class) ? e.value_class : null, e.note ? String(e.note).slice(0, 300) : null,
         // 조립 난이도 5항목(1~5, 0 = 모름). 모두 0이면 저장 안 함
         Array.isArray(e.diff) && e.diff.length === 5 && e.diff.some((x: unknown) => Number(x) > 0) ? e.diff.map((x: unknown) => { const n = Math.round(Number(x)); return n >= 1 && n <= 5 ? n : 0 }) : null,
         e.diff_note ? String(e.diff_note).slice(0, 300) : null,
         Array.isArray(e.clip) && e.clip.length === 2 && e.clip.every((x: unknown) => Number.isFinite(Number(x))) ? e.clip.map(Number) : null, e.lot === true])
    }
    // 편성안: 초안은 새 버전으로 옮기되 요소 수가 다르면 배정을 비움(화면에서 자동 편성).
    // 확정 편성은 예전 버전에 그대로 둠 → 오늘 현황 '다시 확정할 것'·편집 창 '요소작업 바뀜 — 다시 확정'에 뜨고, 다시 확정하면 새 버전으로 옮겨짐
    await client.query(
      `update st_balance set version_id = $2, updated_at = now(),
         assign = case when cardinality(assign) = $3 then assign else '{}'::int[] end
       where st_code = $1 and status <> '확정'`, [code, vid, els.length])
    await client.query('commit')
    return NextResponse.json({ ok: true, version_no: Number(cur.rows[0].n) + 1 })
  } catch (e: any) {
    await client.query('rollback').catch(() => {})
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '저장 실패' }, { status: 500 })
  } finally {
    client.release()
  }
}
