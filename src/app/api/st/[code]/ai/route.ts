import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { NEEDS_MIGRATION, loadSt } from '@/lib/st-db'
import { analyzeVideo, youtubeWatchUrl, manualPrompt, parseManual } from '@/lib/gemini'

export const dynamic = 'force-dynamic'

// AI 영상 분석 기록 (최신 10건). 화면은 '분석 중'인 동안 몇 초마다 다시 불러옴
export async function GET(req: NextRequest, { params }: { params: { code: string } }) {
  const code = decodeURIComponent(params.code)
  const sp = new URL(req.url).searchParams
  try {
    if (sp.get('prompt')) {   // API 키 없이 AI 스튜디오에서 직접 분석할 때 붙여넣을 프롬프트
      const [st] = await loadSt([code])
      if (!st) return NextResponse.json({ ok: false, error: '없는 ST 항목' }, { status: 404 })
      const known = st.elements.length > 1 ? st.elements.map(e => ({ wp_no: e.wp_no, wp_name: e.wp_name, element_name: e.element_name })) : []
      const url = youtubeWatchUrl(sp.get('video_url') ?? '') ?? (sp.get('video_url') ?? '')
      return NextResponse.json({ ok: true, prompt: manualPrompt({ videoUrl: url, product: st.name ?? code, context: (sp.get('context') ?? '').slice(0, 1000), known }) })
    }
    const { rows } = await pool.query(
      `select job_id, video_url, context, model, status, result, error, created_at, finished_at
       from st_ai_job where st_code = $1 order by job_id desc limit 10`, [code])
    return NextResponse.json({ ok: true, jobs: rows, configured: !!process.env.GEMINI_API_KEY })
  } catch (e: any) {
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '조회 실패' }, { status: 500 })
  }
}

// 분석 시작: { video_url, context?, model? } — 바로 '분석 중'으로 저장하고 서버가 뒤에서 Gemini 호출 (긴 영상은 수 분)
// 적용 표시: { job_id, applied: true }
export async function POST(req: NextRequest, { params }: { params: { code: string } }) {
  const code = decodeURIComponent(params.code)
  const b = await req.json().catch(() => ({}))
  try {
    if (b.applied && Number.isInteger(b.job_id)) {
      await pool.query(`update st_ai_job set status = '적용' where job_id = $1 and st_code = $2 and status = '완료'`, [b.job_id, code])
      return NextResponse.json({ ok: true })
    }
    if (b.manual) {   // AI 스튜디오 결과 붙여넣기 → 바로 '완료'로 저장, 검토 화면은 API 분석과 같음
      let result
      try { result = parseManual(String(b.text ?? '')) } catch (err: any) { return NextResponse.json({ ok: false, error: err.message }, { status: 400 }) }
      const url = youtubeWatchUrl(String(b.video_url ?? '')) ?? String(b.video_url ?? '').slice(0, 500)
      const job = await pool.query(
        `insert into st_ai_job (st_code, video_url, context, model, status, result, finished_at) values ($1,$2,$3,'AI 스튜디오(붙여넣기)','완료',$4, now()) returning job_id`,
        [code, url || '(링크 없음)', String(b.context ?? '').slice(0, 1000), JSON.stringify(result)])
      return NextResponse.json({ ok: true, job_id: job.rows[0].job_id, rows: result.rows.length })
    }
    if (!process.env.GEMINI_API_KEY) return NextResponse.json({ ok: false, error: 'GEMINI_API_KEY가 서버에 설정되지 않았어요' }, { status: 400 })
    const url = youtubeWatchUrl(String(b.video_url ?? ''))
    if (!url) return NextResponse.json({ ok: false, error: '유튜브 링크를 넣어 주세요 (공개 영상)' }, { status: 400 })
    const running = await pool.query(`select 1 from st_ai_job where st_code = $1 and status = '분석 중' and created_at > now() - interval '20 minutes'`, [code])
    if (running.rows.length) return NextResponse.json({ ok: false, error: '이미 분석 중이에요. 끝나면 다시 시도해 주세요' }, { status: 409 })
    const [st] = await loadSt([code])
    if (!st) return NextResponse.json({ ok: false, error: '없는 ST 항목' }, { status: 404 })
    const context = String(b.context ?? '').slice(0, 1000)
    const model = b.model ? String(b.model).slice(0, 80) : undefined
    const job = await pool.query(
      `insert into st_ai_job (st_code, video_url, context, model) values ($1,$2,$3,$4) returning job_id`,
      [code, url, context, model ?? process.env.GEMINI_MODEL ?? null])
    const jobId = job.rows[0].job_id
    // 응답은 바로 돌려주고 분석은 서버에서 계속 (화면이 상태를 다시 읽음)
    void (async () => {
      try {
        const known = st.elements.length > 1 ? st.elements.map(e => ({ wp_no: e.wp_no, wp_name: e.wp_name, element_name: e.element_name })) : []
        const r = await analyzeVideo({ videoUrl: url, product: st.name ?? code, context, known, model })
        await pool.query(`update st_ai_job set status = '완료', model = $2, result = $3, finished_at = now() where job_id = $1`, [jobId, r.model, JSON.stringify(r.result)])
      } catch (err: any) {
        await pool.query(`update st_ai_job set status = '실패', error = $2, finished_at = now() where job_id = $1`, [jobId, String(err?.message ?? err).slice(0, 1000)]).catch(() => {})
      }
    })()
    return NextResponse.json({ ok: true, job_id: jobId })
  } catch (e: any) {
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '분석 시작 실패' }, { status: 500 })
  }
}
