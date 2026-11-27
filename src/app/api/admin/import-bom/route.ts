import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'

// BOM 올리기 (계획·BOM 올리기 화면). 행마다 쿼리를 보내면 12만 행에 수십 분 걸려서, 묶음 한 번에 넣는다
// body: [{ item_code, color_code, material_code, material_color, material_name, material_category, quantity }]
export async function POST(req: NextRequest) {
  const rows: any[] = await req.json().catch(() => [])
  if (!Array.isArray(rows) || !rows.length) return NextResponse.json({ ok: false, error: '행이 없어요' }, { status: 400 })
  const s = (v: unknown) => String(v ?? '').trim()
  const mats = Array.from(new Map(rows.map(r => [`${s(r.material_code)}::${s(r.material_color) || 'XX'}`, r])).values())
  const client = await pool.connect()
  try {
    await client.query('begin')
    await client.query(
      `insert into materials (material_code, material_color, material_name, material_category)
       select * from unnest($1::text[], $2::text[], $3::text[], $4::text[])
       on conflict (material_code, material_color)
       do update set material_name = excluded.material_name, material_category = excluded.material_category`,
      [mats.map(m => s(m.material_code)), mats.map(m => s(m.material_color) || 'XX'), mats.map(m => s(m.material_name)), mats.map(m => s(m.material_category) || null)])
    const bom = await client.query(
      `insert into bom (item_code, color_code, material_id, quantity)
       select distinct on (t.i, t.c, m.id) t.i, t.c, m.id, t.q
       from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::numeric[]) as t(i, c, mc, mcol, q)
       join materials m on m.material_code = t.mc and m.material_color = t.mcol
       on conflict (item_code, color_code, material_id) do update set quantity = excluded.quantity`,
      [rows.map(r => s(r.item_code)), rows.map(r => s(r.color_code)), rows.map(r => s(r.material_code)), rows.map(r => s(r.material_color) || 'XX'),
       rows.map(r => (Number.isFinite(Number(r.quantity)) ? Number(r.quantity) : 1))])
    await client.query('commit')
    return NextResponse.json({ ok: true, materials: mats.length, bom_rows: bom.rowCount })
  } catch (e: any) {
    await client.query('rollback').catch(() => {})
    return NextResponse.json({ ok: false, error: '저장 실패: ' + (e?.message ?? e) }, { status: 500 })
  } finally {
    client.release()
  }
}
