import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { ST_SCHEMA_SQL } from '@/lib/st-schema'
import seed from '@/data/st_seed.json'

export const dynamic = 'force-dynamic'

type SeedEl = { wp: number | null; name: string; t: number; meas: number[]; waste?: string }
type SeedItem = { code: string; line: string; method: string; file: string; wpnames: Record<string, string>; elements: SeedEl[] }


// DB 준비 (관리자 화면 전용, 여러 번 눌러도 안전 — 이미 있는 항목은 건너뜀)
//  1) ST 테이블 만들기  2) 컨플 LB 분석 10개 조립 ST  3) 라인레코더 로트 마감 ST 기록 → 조립·공정 ST (기본: 2026-06-01 이후, test 입력 제외)
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}))
  const from = /^\d{4}-\d{2}-\d{2}$/.test(body.recordsFrom ?? '') ? body.recordsFrom : '2026-06-01'
  const s = seed as unknown as {
    items: SeedItem[]; series: Record<string, string[]>; crew: Record<string, number[][]>
    videos: Record<string, string>; methods: Record<string, string>
    line_codes: Record<string, string>; line_std: [string, string, number][]; wage_rate: number
    names: Record<string, string>; products: Record<string, string[]>
  }
  const client = await pool.connect()
  const added: string[] = [], skipped: string[] = [], fromRecords: string[] = []
  try {
    await client.query('begin')
    await client.query(ST_SCHEMA_SQL)
    for (const [code, name, hc] of s.line_std)
      await client.query(`insert into st_line_std (line_code, line_name, base_headcount) values ($1,$2,$3) on conflict (line_code) do nothing`, [code, name, hc])
    await client.query(`insert into st_setting (key, value) values ('wage_rate', $1) on conflict (key) do nothing`, [String(s.wage_rate)])

    // LB 분석 (컨플 첨부 엑셀) — 조립 ST
    for (const d of s.items) {
      const ins = await client.query(
        `insert into st_item (st_code, kind, name, line, line_code, product_codes, series, crew, video_url)
         values ($1,'라인 조립',$2,$3,$4,$5,$6,$7,$8) on conflict (st_code) do nothing returning st_code`,
        [d.code, s.names[d.code] ?? d.code, d.line, s.line_codes[d.code] ?? null, s.products[d.code] ?? [], s.series[d.code] ?? [],
         s.crew[d.code] ? JSON.stringify(s.crew[d.code]) : null, s.videos[d.code] ?? null])
      if (!ins.rows.length) { skipped.push(d.code); continue }
      const v = await client.query(
        `insert into st_version (st_code, version_no, status, method, source, reason, created_by)
         values ($1, 1, '측정', $2, $3, '컨플 LB분석 엑셀 불러오기 (2026-11-17 점검·보정)', '초기 데이터') returning version_id`,
        [d.code, s.methods[d.method] ?? d.method, d.file])
      let seq = 0
      for (const e of d.elements) {
        seq++
        await client.query(
          `insert into st_element (version_id, seq, wp_no, wp_name, element_name, sec, meas, meas_excluded, waste)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [v.rows[0].version_id, seq, e.wp, d.wpnames[String(e.wp)] ?? null, e.name, e.t, e.meas, e.meas.map(() => false), e.waste || null])
      }
      added.push(d.code)
    }

    // 라인레코더 로트 마감 ST (만타 FTC3·T50 2세대 등) — 라인]은 조립 ST, 설비]·마감은 공정 ST
    const recs = (await client.query(
      `select item_code, max(item_name) as item_name, max(production_line) as line,
              array_agg(st_seconds::float8 order by recorded_at) as vals,
              array_agg(to_char(recorded_at, 'MM-DD') order by recorded_at) as days
       from line_records
       where mode <> 'quick' and st_seconds is not null and st_seconds > 0 and recorded_at >= $1
         and coalesce(memo,'') !~* '^\\s*test'
       group by item_code`, [from])).rows
    for (const r of recs) {
      const line = String(r.line ?? '')
      const assembly = line.startsWith('라인]')
      const code = r.item_code
      const exists = await client.query(
        `select 1 from st_item where st_code = $1 or (kind = '라인 조립' and $1 = any (product_codes))`, [code])
      if (exists.rows.length) continue
      const vals: number[] = r.vals
      // 자동으로 빼지 않음 — 로트 전체시간이 섞인 기록도 있어 어느 쪽이 맞는지는 화면에서 회차를 빼며 판단
      const excluded = vals.map(() => false)
      const used = vals
      const sec = Math.round((used.reduce((a, b) => a + b, 0) / used.length) * 10) / 10
      const stCode = assembly ? `${code}-조립` : code
      await client.query(
        `insert into st_item (st_code, kind, name, line, product_codes) values ($1,$2,$3,$4,$5)`,
        [stCode, assembly ? '라인 조립' : '공정', `${r.item_name ?? code}${assembly ? ' 조립' : ''}`, line.replace(/^(라인|설비)\]/, ''), assembly ? [code] : []])
      const v = await client.query(
        `insert into st_version (st_code, version_no, status, method, source, reason, created_by)
         values ($1, 1, '측정', '라인레코더 스톱워치', $2, '라인레코더 로트 마감 기록에서 가져옴', '초기 데이터') returning version_id`,
        [stCode, `라인레코더 ${r.days.join(', ')}`])
      await client.query(
        `insert into st_element (version_id, seq, wp_no, wp_name, element_name, sec, meas, meas_excluded)
         values ($1, 1, 1, null, '전체 작업 (요소작업 세분화 전)', $2, $3, $4)`, [v.rows[0].version_id, sec, vals, excluded])
      fromRecords.push(stCode)
    }
    await client.query('commit')
    return NextResponse.json({ ok: true, added, skipped, fromRecords })
  } catch (e: any) {
    await client.query('rollback').catch(() => {})
    return NextResponse.json({ ok: false, error: `DB 준비 실패 (${e?.code ?? ''}) — 모두 되돌렸어요` }, { status: 500 })
  } finally {
    client.release()
  }
}
