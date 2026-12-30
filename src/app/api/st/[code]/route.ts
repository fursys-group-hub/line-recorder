import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { NEEDS_MIGRATION, loadSt, loadRecords } from '@/lib/st-db'

export const dynamic = 'force-dynamic'

// ST 항목 상세: 요소작업(최신 버전) + 인원별 편성안 + 버전 이력 + 라인레코더 기록
export async function GET(_req: NextRequest, { params }: { params: { code: string } }) {
  const code = decodeURIComponent(params.code)
  try {
    const [st] = await loadSt([code])
    if (!st) return NextResponse.json({ ok: false, error: '없는 ST 항목' }, { status: 404 })
    const versions = (await pool.query(
      `select version_no, status, method, source, reason, created_at from st_version where st_code = $1 order by version_no desc`, [code])).rows
    const records = await loadRecords([...st.product_codes, st.st_code])
    // 로트 수량 추천: 생산일지의 투입 건수·생산량 (올린 기간) → 생산량 ÷ 건수 = 1회 평균 투입량
    //   공정 ST = 월 가공실적(재공-설비), 조립 ST = 조립 실적(포장실적상세, 묶인 단품)
    const codes = [st.st_code, ...st.product_codes]
    const lot = (await pool.query(st.kind === '공정'
      ? `select sum(cnt)::int as cnt, sum(qty)::float8 as qty from st_wip_equip where wip_code = any ($1::text[]) and cnt > 0 and qty is not null`
      : `select sum(cnt)::int as cnt, sum(qty)::float8 as qty from st_product_pack where (product_code = any ($1::text[]) or split_part(product_code, '-', 1) = any ($1::text[])) and cnt > 0 and qty is not null`,
      [codes])).rows[0]
    const lotHint = lot?.cnt ? { cnt: lot.cnt, qty: lot.qty, avg: lot.qty / lot.cnt, source: st.kind === '공정' ? '월 가공실적' : '조립 실적' } : null
    return NextResponse.json({ ok: true, st, versions, records, lotHint })
  } catch (e: any) {
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '상세 조회 실패' }, { status: 500 })
  }
}

const list = (v: unknown, upper = false) =>
  (Array.isArray(v) ? v : String(v ?? '').split(','))
    .map(s => (upper ? String(s).trim().toUpperCase() : String(s).trim()))
    .filter(s => s && s.length <= 60)

// 설정 수정: 이름, 묶을 단품코드, 시리즈, 라인, 대표 영상, 라인 여유율, 메모
export async function PATCH(req: NextRequest, { params }: { params: { code: string } }) {
  const code = decodeURIComponent(params.code)
  const b = await req.json().catch(() => ({}))
  try {
    const sets: string[] = []; const vals: any[] = [code]
    const set = (col: string, v: any) => { vals.push(v); sets.push(`${col} = $${vals.length}`) }
    if ('name' in b) set('name', b.name ? String(b.name).slice(0, 200) : null)
    if ('product_codes' in b) set('product_codes', Array.from(new Set(list(b.product_codes, true).filter(s => /^[A-Z0-9-]{2,40}$/.test(s)))))
    if ('series' in b) set('series', list(b.series))
    if ('line' in b) set('line', b.line ? String(b.line).slice(0, 40) : null)
    for (const k of ['lot_qty'] as const) if (k in b) {
      const v = b[k] === '' || b[k] == null ? null : Number(b[k])
      if (v != null && (!Number.isFinite(v) || v < 0 || v > 1e6)) return NextResponse.json({ ok: false, error: '로트 수량은 0 이상 숫자로 넣어 주세요' }, { status: 400 })
      set(k, v)
    }
    if ('note' in b) set('note', b.note ? String(b.note).slice(0, 2000) : null)
    if ('video_url' in b) {
      const v = String(b.video_url ?? '').trim()
      if (v && !/^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//.test(v)) return NextResponse.json({ ok: false, error: '유튜브 링크만 넣을 수 있어요' }, { status: 400 })
      set('video_url', v || null)
    }
    if (sets.length) await pool.query(`update st_item set ${sets.join(', ')}, updated_at = now() where st_code = $1`, vals)
    if ('allowance_pct' in b) {
      const a = Number(b.allowance_pct)
      if (!Number.isFinite(a) || a < 0 || a > 50) return NextResponse.json({ ok: false, error: '여유율은 0~50% 사이로 넣어 주세요' }, { status: 400 })
      const { rows } = await pool.query('select line from st_item where st_code = $1', [code])
      if (rows[0]?.line) await pool.query(
        `insert into st_line_setting (line, allowance_pct) values ($1,$2)
         on conflict (line) do update set allowance_pct = excluded.allowance_pct, updated_at = now()`, [rows[0].line, a])
    }
    return NextResponse.json({ ok: true })
  } catch (e: any) {
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '저장 실패' }, { status: 500 })
  }
}
