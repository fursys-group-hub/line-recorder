import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { erpQuery, erpReady } from '@/lib/erp'

export const dynamic = 'force-dynamic'

// 통합BOM 관리 BOM조회(integrated-bom-tree) → 현장 화면이 쓰는 bom·materials 표 (CSV 'BOM 데이터 등록'과 같은 표)
// 자재계정 → 자재구분: 같은 단품의 기존 CSV BOM과 맞춰 본 값 (ACH0015/371F, 2026-12-10). 표에 없는 코드는 코드 그대로 둠
const ACCOUNT: Record<string, string> = { M03002: '원재료', M03003: '부재료', M03004: '소모재료', M03005: '포장재료', M03007: '소모품' }
const SEMI = 'M03001'   // 반제품: 자기는 빼고 바로 아래 자재를 넣음 (CSV와 같은 펼침)

// GET: 사업장 후보(참조 API) + 시양산 계획 중인 단품·색상
export async function GET(req: NextRequest) {
  if (!erpReady()) return NextResponse.json({ ok: false, kind: '설정 없음', error: '서버에 API 키가 설정되지 않았어요' })
  const r = await erpQuery('ref-pco0030-my-store', {}, req)
  if (!r.ok) return NextResponse.json({ ok: false, kind: r.kind, error: r.message, requestId: r.requestId })
  const items = (await pool.query(
    `select item_code, color_code, max(item_name) as item_name from production_plans
     where status = 'active' and item_code <> '' and color_code <> '' group by 1, 2 order by 1, 2`).catch(() => ({ rows: [] }))).rows
  return NextResponse.json({ ok: true, stores: r.rows.map(s => ({ code: s.storeCode, name: s.storeName, main: s.mainStore === 'Y' })), items })
}

// POST { storeCode, item_code, color_code } → 단품 하나를 조회해 저장 (화면이 하나씩 차례로 부름)
export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => ({}))
  const store = String(b.storeCode ?? '').trim(), item = String(b.item_code ?? '').trim(), color = String(b.color_code ?? '').trim()
  if (!store || !item || !color) return NextResponse.json({ ok: false, kind: '입력 오류', error: '사업장·단품코드·색상이 필요해요' }, { status: 400 })
  if ([store, item, color].some(v => v.length > 30)) return NextResponse.json({ ok: false, kind: '입력 오류', error: '30자 이하로 넣어 주세요' }, { status: 400 })
  const r = await erpQuery('integrated-bom-tree', { itemCode: item, itemColor: color, storeCode: store }, req)
  if (!r.ok) return NextResponse.json({ ok: false, kind: r.kind, error: r.message, requestId: r.requestId })
  if (!r.rows.length) return NextResponse.json({ ok: true, empty: true, rows: 0, saved: 0 })   // 결과 없음 (오류 아님)

  // 트리 경로: 부모/자재계정/순번/코드.색상 — 부모 행은 경로 끝 세 칸을 뗀 것
  const byPath = new Map<string, any>(r.rows.map(x => [x.treePath, x]))
  const parentOf = (x: any) => byPath.get(String(x.treePath).split('/').slice(0, -3).join('/'))
  const mats = new Map<string, { code: string; color: string; name: string | null; cat: string | null; qty: number | null }>()
  for (const x of r.rows) {
    if (!(x.level >= 1) || x.materialAccountCode === SEMI) continue
    const p = parentOf(x)
    if (x.level > 1 && p?.materialAccountCode !== SEMI) continue          // 반제품이 아닌 부품의 하위는 CSV처럼 넣지 않음
    const mult = x.level > 1 ? p?.realQty : 1                               // 반제품 아래 자재 = 반제품 수량 × 실소요량
    const q = x.realQty == null || mult == null ? null : x.realQty * mult
    const k = `${x.itemCode}::${x.itemColor ?? 'XX'}`
    const prev = mats.get(k)
    mats.set(k, {
      code: String(x.itemCode).trim(), color: String(x.itemColor ?? 'XX').trim() || 'XX',
      name: x.itemName == null ? null : String(x.itemName).trim(),
      cat: x.materialAccountCode == null ? null : ACCOUNT[x.materialAccountCode] ?? x.materialAccountCode,
      qty: prev ? (prev.qty == null || q == null ? null : prev.qty + q) : q,   // 같은 자재가 여러 곳에 있으면 합침
    })
  }
  const list = Array.from(mats.values())
  const client = await pool.connect()
  try {
    await client.query('begin')
    await client.query(
      `insert into materials (material_code, material_color, material_name, material_category)
       select * from unnest($1::text[], $2::text[], $3::text[], $4::text[])
       on conflict (material_code, material_color)
       do update set material_name = coalesce(excluded.material_name, materials.material_name), material_category = coalesce(excluded.material_category, materials.material_category)`,
      [list.map(m => m.code), list.map(m => m.color), list.map(m => m.name), list.map(m => m.cat)])
    const saved = await client.query(
      `insert into bom (item_code, color_code, material_id, quantity)
       select $1, $2, m.id, t.q from unnest($3::text[], $4::text[], $5::numeric[]) as t(mc, mcol, q)
       join materials m on m.material_code = t.mc and m.material_color = t.mcol
       on conflict (item_code, color_code, material_id) do update set quantity = excluded.quantity`,
      [item, color, list.map(m => m.code), list.map(m => m.color), list.map(m => m.qty)])
    // CSV 올리기처럼 넣기·고치기만 함 — BOM 관리 화면에서 손으로 넣은 자재는 지우지 않음
    await client.query('commit')
    return NextResponse.json({ ok: true, rows: r.rows.length, saved: saved.rowCount, requestId: r.requestId,
      materials: list.map(m => ({ code: m.code, color: m.color, name: m.name, category: m.cat, quantity: m.qty })) })
  } catch (e: any) {
    await client.query('rollback').catch(() => {})
    // 예전 DB: 42P10 = 중복 금지 규칙 없음, 23502(id) = 기본값 없음 → 화면이 DB 준비(st-schema 18·19번)를 돌리고 다시 시도
    if (e?.code === '42P10' || (e?.code === '23502' && e?.column === 'id'))
      return NextResponse.json({ ok: false, needsMigration: true, kind: '저장 실패', error: 'BOM 표 설정(중복 금지·기본값)이 빠져 있어요' }, { status: 500 })
    return NextResponse.json({ ok: false, kind: '저장 실패', error: '저장하지 못했어요: ' + (e?.message ?? e) }, { status: 500 })
  } finally {
    client.release()
  }
}
