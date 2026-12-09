import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { NEEDS_MIGRATION } from '@/lib/st-db'

export const dynamic = 'force-dynamic'

// 대시보드: ST 현황 · 다시 확정할 것 · 새 조립라인 · 실적 끊긴 설비 · 최근 올리기
export async function GET() {
  try {
    const q = async (sql: string, args: any[] = []) => (await pool.query(sql, args)).rows
    const st = (await q(
      `with latest as (select distinct on (st_code) st_code, version_id, status from st_version order by st_code, version_no desc)
       select i.kind,
              count(*)::int as total,
              count(*) filter (where exists (select 1 from st_balance b where b.st_code = i.st_code and b.status = '확정' and b.version_id = l.version_id))::int as fixed
       from st_item i left join latest l using (st_code) group by i.kind`))
    // 요소작업이 바뀌어 확정 편성을 다시 확정해야 하는 것
    const restale = await q(
      `with latest as (select distinct on (st_code) st_code, version_id, version_no from st_version order by st_code, version_no desc)
       select i.st_code, i.name, i.kind, l.version_no, array_agg(b.headcount order by b.headcount) as heads
       from st_balance b join st_item i using (st_code) join latest l using (st_code)
       where b.status = '확정' and b.version_id <> l.version_id
       group by i.st_code, i.name, i.kind, l.version_no order by i.st_code limit 50`)
    const uploads = await q(`select distinct on (kind) kind, file_name, created_at from st_upload_log order by kind, created_at desc`)
    // 새 조립라인: 가공비를 두 번 이상 올렸을 때, 마지막 올리기에서 처음 나온 라인
    const procLogs = await q(`select created_at from st_upload_log where kind = '가공비' order by created_at desc limit 2`)
    const newLines = procLogs.length === 2 ? await q(
      `select p.proc_code, p.proc_name, (select count(distinct product_code)::int from st_product_proc pp where pp.proc_code = p.proc_code) as products
       from st_proc p where p.kind = '라인' and p.proc_name like '라인]%' and p.proc_name !~ '도장|쇼트' and p.first_seen >= $1 order by p.proc_name`, [procLogs[0].created_at]) : []
    // 새 설비: 마지막 가공실적 올리기에서 처음 나온 설비 / 실적 끊긴 설비: 마지막 실적이 전체 최신 실적보다 3개월 넘게 전
    const eqLog = (await q(`select summary from st_upload_log where kind = '가공실적' order by created_at desc limit 1`))[0]
    const latest = (await q(`select max(last_date) as d from st_equip`))[0]?.d as string | null
    let staleEquips: any[] = []
    if (latest) {
      const t = new Date(+latest.slice(0, 4), +latest.slice(4, 6) - 1 - 3, +latest.slice(6, 8))
      const cut = `${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}`
      staleEquips = await q(`select equip, plant, last_date from st_equip where not excluded and last_date < $1 order by last_date`, [cut])
    }
    return NextResponse.json({
      ok: true, st, restale, uploads, newLines, staleEquips, latestRecord: latest,
      newEquips: eqLog?.summary?.equips_before > 0 ? eqLog.summary.new_equips ?? [] : [],
    })
  } catch (e: any) {
    if (NEEDS_MIGRATION.has(e?.code)) return NextResponse.json({ ok: false, needsMigration: true })
    return NextResponse.json({ ok: false, error: '조회 실패' }, { status: 500 })
  }
}
