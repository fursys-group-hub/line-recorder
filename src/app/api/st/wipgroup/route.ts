import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { NEEDS_MIGRATION } from '@/lib/st-db'

export const dynamic = 'force-dynamic'
const fail = (e: any, msg: string) => NEEDS_MIGRATION.has(e?.code)
  ? NextResponse.json({ ok: false, needsMigration: true })
  : NextResponse.json({ ok: false, error: msg }, { status: 500 })

/** 재공 이름 정리: 앞의 [..] (..) n층) ⓑ 와 끝의 ', 색상' 을 빼고 공백·_·- 무시 → 같으면 같은 재공으로 봄 */
function normName(s: string) {
  return s.replace(/^(\s*(\[[^\]]*\]|\([^)]*\)|\d+층\)|ⓑ))+/, '').replace(/,[^,]*$/, '').replace(/[\s_\-]/g, '').toUpperCase()
}

// 재공 묶음: 공정 ST 하나(대표 재공)에 이름이 같은 재공코드를 product_codes 로 묶음
// ?q=이름     이름으로 재공 찾기 → 정리된 이름별로 묶어서 후보
// (q 없음)    지금 묶여 있는 재공 묶음 목록
export async function GET(req: NextRequest) {
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim()
  try {
    const wage = Number((await pool.query(`select value from st_setting where key = 'wage_rate'`)).rows[0]?.value) || 6.62
    if (!q) {
      const { rows } = await pool.query(
        `select i.st_code, i.name, i.line, i.product_codes, p.proc_name
         from st_item i left join st_proc p on p.proc_code = i.st_code
         where i.kind = '공정' and cardinality(i.product_codes) > 0 order by i.name, i.st_code limit 300`)
      return NextResponse.json({ ok: true, groups: rows })
    }
    // 쉼표로 나누면 여러 이름을 한 번에 찾음 (예: TILT 4060G, 4050G 틸트)
    const likes = q.split(',').map(t => t.replace(/[%_]/g, '').split(/\s+/).filter(Boolean).join('%')).filter(Boolean).map(t => `%${t}%`)
    const { rows } = await pool.query(
      `select p.proc_code as code, p.proc_name as name,
              (select round(avg(unit_price), 1)::float8 from st_product_proc pp where pp.proc_code = p.proc_code and pp.unit_price > 0) as price,
              (select coalesce(array_agg(w.equip order by w.equip), '{}') from st_wip_equip w join st_equip e using (equip) where w.wip_code = p.proc_code and not e.excluded) as equips,
              (select i.st_code from st_item i where i.kind = '공정' and (i.st_code = p.proc_code or p.proc_code = any (i.product_codes))
                 order by (i.st_code = p.proc_code) desc limit 1) as st_code
       from st_proc p where p.kind = '공정' and (p.proc_name ilike any ($1::text[]) or p.proc_code ilike any ($1::text[]))
       order by p.proc_name limit 400`, [likes])
    const by = new Map<string, any[]>()
    for (const r of rows) { const k = normName(r.name ?? r.code); by.set(k, [...(by.get(k) ?? []), { ...r, erp_sec: r.price != null ? r.price / wage : null }]) }
    const cands = Array.from(by.entries()).map(([norm, items]) => ({ norm, items })).sort((a, b) => b.items.length - a.items.length)
    return NextResponse.json({ ok: true, candidates: cands, total: rows.length })
  } catch (e: any) { return fail(e, '조회 실패') }
}

// 묶기: { rep: 대표 재공코드, codes: 묶을 재공코드[], remove?: 대표 묶음에서 뺄 재공코드[], drop?, name? }
//  - 대표 묶음의 기존 재공은 그대로 두고 codes 를 더함 (화면에서 체크를 푼 기존 재공만 remove 로 뺌)
//  - 대표 재공에 공정 ST가 없으면 새로 만듦 (요소작업 '전체 작업' 0초 → 편집 창에서 영상·측정으로 채움)
//  - 다른 묶음에 있던 코드는 그 묶음에서 빼서 옮김
//  - 묶을 코드 중 자기 ST(요소작업·편성)가 따로 있는 것은 막음. drop: true(화면에서 삭제 확인)면 그 ST를 지우고 묶음
//    지우는 ST가 다른 재공을 묶고 있던 대표면 그 재공들도 새 대표로 옮김 (= 대표 바꾸기)
export async function PUT(req: NextRequest) {
  const b = await req.json().catch(() => ({}))
  const rep = String(b.rep ?? '').trim().toUpperCase()
  const norm = (v: unknown) => Array.from(new Set<string>((Array.isArray(v) ? v : []).map((c: unknown) => String(c).trim().toUpperCase()).filter((c: string) => c && c !== rep)))
  const codes = norm(b.codes), remove = norm(b.remove)
  if (!rep) return NextResponse.json({ ok: false, error: '대표 재공을 골라 주세요' }, { status: 400 })
  const client = await pool.connect()
  try {
    await client.query('begin')
    const ownRows = (await client.query(`select st_code, product_codes from st_item where st_code = any ($1::text[])`, [codes])).rows
    const own = ownRows.map(r => r.st_code)
    let moved = 0
    if (own.length && b.drop === true) {
      // 화면에서 '자기 ST 삭제'를 확인한 경우: 그 재공의 ST(버전·요소작업·편성·AI 분석)를 지우고 묶음에 넣음
      // 그 ST가 묶고 있던 재공들도 새 대표로 옮김 (새 대표 자신은 제외)
      const members = ownRows.flatMap(r => r.product_codes as string[]).filter(c => c !== rep && !codes.includes(c))
      moved = members.length
      codes.push(...members)
      await client.query(`delete from st_item where st_code = any ($1::text[])`, [own])
    } else if (own.length) {
      await client.query('rollback')
      return NextResponse.json({ ok: false, error: `자기 ST가 따로 있는 재공이 있어요: ${own.join(', ')} — 그 재공을 대표로 고르거나 묶음에서 빼 주세요` }, { status: 409 })
    }
    const ex = (await client.query(`select kind from st_item where st_code = $1`, [rep])).rows[0]
    if (ex && ex.kind !== '공정') { await client.query('rollback'); return NextResponse.json({ ok: false, error: '대표 코드가 조립 ST예요' }, { status: 400 }) }
    if (!ex) {
      const p = (await client.query(`select proc_name from st_proc where proc_code = $1`, [rep])).rows[0]
      const eq = (await client.query(`select equip from st_wip_equip where wip_code = $1 order by last_date desc nulls last limit 1`, [rep])).rows[0]
      await client.query(`insert into st_item (st_code, kind, name, line) values ($1, '공정', $2, $3)`, [rep, String(b.name ?? p?.proc_name ?? rep).slice(0, 200), eq?.equip?.slice(0, 40) ?? null])
      const v = await client.query(
        `insert into st_version (st_code, version_no, status, method, reason, created_by) values ($1, 1, '추정', '재공 묶음', '재공 묶음으로 새로 만듦', '관리자') returning version_id`, [rep])
      await client.query(`insert into st_element (version_id, seq, wp_no, element_name, sec, meas, meas_excluded) values ($1, 1, 1, '전체 작업', 0, '{0}', '{false}')`, [v.rows[0].version_id])
    }
    await client.query(
      `update st_item set product_codes = array(select x from unnest(product_codes) x where x <> all ($1::text[])), updated_at = now()
       where kind = '공정' and st_code <> $2 and product_codes && $1::text[]`, [[...codes, rep], rep])
    await client.query(
      `update st_item set product_codes = array(select distinct x from unnest(product_codes || $2::text[]) x where x <> all ($3::text[]) order by x), updated_at = now()
       where st_code = $1`, [rep, codes, remove.filter(c => !codes.includes(c))])
    await client.query('commit')
    return NextResponse.json({ ok: true, created: !ex, moved })
  } catch (e: any) {
    await client.query('rollback').catch(() => {})
    return fail(e, '저장 실패')
  } finally { client.release() }
}
