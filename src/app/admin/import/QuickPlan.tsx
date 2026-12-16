'use client'
import { useEffect, useState } from 'react'

// 계획 직접 입력: 단품코드·색상·생산일자·수량 → ERP BOM을 풀어 조립 계획 + 1레벨 재공품의 가공 계획을 만들고 등록
// (재공 BOM도 같이 받아 두어 현장 화면에서 가공 계획을 골라도 불량 자재가 나옴)
// fromFile: 위 '생산 계획 등록'에 올린 조립 계획 파일 줄 — 같은 방식으로 BOM을 풀고, 조립 줄은 파일의 라인·Lot·Shift 등을 그대로 씀
type Row = { kind: '조립' | '가공'; item_code: string; color_code: string; item_name: string; production_line: string; pack_plan_date: string; plan_qty: number; lead?: string; [k: string]: any }
type Good = { code: string; color: string; date: string; qty: number; base?: any }
const FAIL = { ok: false, kind: '연결 실패', error: '서버에 닿지 못했어요' }
const post = (url: string, body: any) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json()).catch(() => FAIL)

function toDate(s: string) {
  const y = new Date().getFullYear()
  let m = s.match(/^(\d{4})[-./]?(\d{1,2})[-./]?(\d{1,2})$/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = s.match(/^(\d{1,2})[-./](\d{1,2})$/)
  if (m) return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`
  return ''
}

// 근무일(토·일 제외) n일 앞의 날짜. 휴일은 모름 → 표에서 직접 고침
function workdaysBefore(ymd: string, n: number) {
  const d = new Date(`${ymd}T00:00:00`)
  while (n > 0) { d.setDate(d.getDate() - 1); if (d.getDay() !== 0 && d.getDay() !== 6) n-- }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function QuickPlan({ fromFile }: { fromFile?: { rows: any[]; n: number } }) {
  const [stores, setStores] = useState<{ code: string; name: string }[]>([])
  const [store, setStore] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState<string[]>([])
  const [rows, setRows] = useState<Row[]>([])
  const [done, setDone] = useState('')
  const [file, setFile] = useState<Good[] | null>(null)

  useEffect(() => {
    fetch('/api/admin/bom-api', { cache: 'no-store' }).then(r => r.json()).catch(() => FAIL).then(d => {
      if (!d.ok) return
      setStores(d.stores)
      const last = localStorage.getItem('lr_bom_store')
      if (last && d.stores.some((s: any) => s.code === last)) setStore(last)   // 지난번에 고른 사업장만 다시 씀 (대신 고르지 않음)
    })
  }, [])

  // 한 줄 = 단품코드 색상 생산일자 수량 (엑셀에서 복사하면 탭으로 나뉨, 공백·쉼표도 됨). 제목 줄 등 형식이 안 맞는 줄은 알려 주고 뺌
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  const parsed = lines.map(l => {
    const [code, color, date, qty] = l.split(/[\t,]+|\s+/).map(x => x.trim())
    const d = toDate(date ?? ''), q = Number(String(qty ?? '').replace(/,/g, ''))
    return code && color && d && q > 0 ? { code: code.toUpperCase(), color: color.toUpperCase(), date: d, qty: q } : { bad: l }
  })
  const good: Good[] = file ?? (parsed.filter((p: any) => !p.bad) as Good[])

  // 조립 계획 파일이 넘어오면 그 줄로 바꾸고 바로 BOM을 풂 (사업장을 아직 안 골랐으면 고른 뒤 버튼으로)
  useEffect(() => {
    if (!fromFile) return
    const g = fromFile.rows.filter(r => r.item_code && r.color_code && r.pack_plan_date && r.plan_qty > 0)
      .map(r => ({ code: String(r.item_code).toUpperCase(), color: String(r.color_code).toUpperCase(), date: r.pack_plan_date, qty: r.plan_qty, base: r }))
    setFile(g); setText(''); setRows([]); setDone(''); setLog([])
    document.getElementById('quick-plan')?.scrollIntoView({ behavior: 'smooth' })
    if (store) expand(g)
  }, [fromFile?.n])   // eslint-disable-line react-hooks/exhaustive-deps
  const bad = parsed.filter((p: any) => p.bad).map((p: any) => p.bad as string)

  async function bom(item_code: string, color_code: string) {
    let d = await post('/api/admin/bom-api', { storeCode: store, item_code, color_code })
    if (d.needsMigration) {   // 예전 DB: BOM 표 설정을 넣고(DB 준비) 한 번 더
      await post('/api/st/setup', {})
      d = await post('/api/admin/bom-api', { storeCode: store, item_code, color_code })
    }
    return d
  }

  async function expand(good: Good[]) {
    if (!store || !good.length) return
    localStorage.setItem('lr_bom_store', store)
    setBusy(true); setRows([]); setDone(''); const out: string[] = []; setLog(out)
    const say = (s: string) => { out.push(s); setLog([...out]) }
    // 1) 단품 BOM → 1레벨 재공품
    const items = new Map<string, { name: string; wips: { code: string; color: string; name: string; qty: number }[] }>()
    for (const k of Array.from(new Set(good.map(g => `${g.code}::${g.color}`)))) {
      const [c, col] = k.split('::')
      const d = await bom(c, col)
      if (!d.ok) { say(`✗ ${c} / ${col} — ${d.kind}: ${d.error}`); if (['키 무효', '이용 권한 없음', '설정 없음'].includes(d.kind)) break; continue }
      if (d.empty) { say(`✗ ${c} / ${col} — 이 사업장 ERP에 BOM이 없어요`); continue }
      const wips = (d.materials ?? []).filter((m: any) => m.category === '재공품').map((m: any) => ({ code: m.code, color: m.color, name: m.name ?? '', qty: Number(m.quantity) || 1 }))
      items.set(k, { name: d.name ?? '', wips })
      say(`✓ ${c} / ${col} — 1레벨 자재 ${d.saved}개, 재공품 ${wips.length}개`)
    }
    // 2) 재공 BOM (현장 화면에서 가공 계획의 불량 자재용)
    const wipKeys = Array.from(new Set(Array.from(items.values()).flatMap(i => i.wips.map(w => `${w.code}::${w.color}`))))
    for (const k of wipKeys) {
      const [c, col] = k.split('::')
      const d = await bom(c, col)
      say(!d.ok ? `✗ 재공 ${c} / ${col} — ${d.kind}: ${d.error}` : d.empty ? `△ 재공 ${c} / ${col} — ERP에 BOM 없음 (계획은 만들어요)` : `✓ 재공 ${c} / ${col} — 자재 ${d.saved}개`)
    }
    // 3) 라인 찾기 (조립라인 = 가공비 '라인]', 가공 = 월 가공실적 설비)
    const ln = await post('/api/admin/plan-lines', { storeCode: store, items: Array.from(items.keys()).map(k => ({ code: k.split('::')[0], color: k.split('::')[1] })), wips: wipKeys.map(k => ({ code: k.split('::')[0], color: k.split('::')[1] })) })
    if (!ln.ok) say(`✗ 라인 찾기 — ${ln.error} (라인은 표에서 직접 넣어 주세요)`)
    const lineOf = new Map<string, any>((ln.lines ?? []).map((x: any) => [`${x.code}::${x.color}`, x]))
    const equipOf = new Map<string, string>((ln.equips ?? []).map((x: any) => [x.code, x.line]))
    // 가공 날짜 = 조립일에서 재공 공정 리드타임 합(시간) ÷ 8시간(1근무일), 올림만큼 근무일 앞
    const leadOf = new Map<string, any>((ln.leads ?? []).map((x: any) => [`${x.code}::${x.color}`, x]))
    for (const x of ln.leads ?? []) if (x.hours == null) say(`△ 재공 ${x.code} / ${x.color} 리드타임 — ${x.error ?? '없음'} (가공 날짜를 조립일로 둠, 표에서 고쳐 주세요)`)
    // 4) 계획 줄 만들기 — 같은 날 같은 재공은 수량을 합침
    const plan = new Map<string, Row>()
    good.forEach((g, i) => {
      const it = items.get(`${g.code}::${g.color}`)
      const l = lineOf.get(`${g.code}::${g.color}`)
      if (g.base) {   // 파일 줄: BOM을 못 풀어도 조립 계획은 그대로 등록. Lot이 다를 수 있어 줄마다 따로
        plan.set(`f${i}`, { ...g.base, kind: '조립', item_code: g.code, color_code: g.color, item_name: g.base.item_name || it?.name || l?.name || '', production_line: g.base.production_line || l?.line || '' })
      } else {
        if (!it) return
        plan.set(`${g.code}::${g.color}::${g.date}`, { kind: '조립', item_code: g.code, color_code: g.color, item_name: it.name || l?.name || '', production_line: l?.line ?? '', pack_plan_date: g.date,
          plan_qty: (plan.get(`${g.code}::${g.color}::${g.date}`)?.plan_qty ?? 0) + g.qty })
      }
      for (const w of it?.wips ?? []) {
        const h = leadOf.get(`${w.code}::${w.color}`)?.hours as number | null | undefined
        const days = h ? Math.ceil(h / 8) : 0
        const date = days ? workdaysBefore(g.date, days) : g.date
        const k = `${w.code}::${w.color}::${date}`
        plan.set(k, { kind: '가공', item_code: w.code, color_code: w.color, item_name: w.name, production_line: equipOf.get(w.code) ?? '', pack_plan_date: date,
          plan_qty: (plan.get(k)?.plan_qty ?? 0) + g.qty * w.qty, lead: h == null ? '리드타임 없음' : `${h}h → ${days}일 전`, ...(g.base ? { lot_number: 'BOM 전개' } : {}) })
      }
    })
    setRows(Array.from(plan.values()))
    setBusy(false)
  }

  async function register() {
    setBusy(true)
    const body = rows.map(({ lead, kind, ...r }) => ({ ...r, lot_number: r.lot_number || '직접입력' }))
    let d = await post('/api/admin/import-plans', body)
    if (d.needsMigration) { await post('/api/st/setup', {}); d = await post('/api/admin/import-plans', body) }   // 예전 DB: 계획 표 설정을 넣고 한 번 더
    setBusy(false)
    if (d.ok) { setDone(`✓ 계획 ${rows.length}건 등록 (조립 ${rows.filter(r => r.kind === '조립').length} · 가공 ${rows.filter(r => r.kind === '가공').length}) — 이미 등록된 같은 계획(같은 날·Lot)은 건너뜀`); setRows([]); setFile(null) }
    else setDone(`✗ ${d.error}`)
  }

  const edit = (i: number, f: Partial<Row>) => setRows(rows.map((r, j) => j === i ? { ...r, ...f } : r))

  return (
    <div id="quick-plan" className="bg-white rounded-xl shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-100 flex items-center gap-3">
        <div className="w-8 h-8 bg-amber-100 rounded-lg flex items-center justify-center text-amber-700 text-xs font-bold">입력</div>
        <div className="flex-1"><h2 className="text-sm font-medium text-gray-900">계획 직접 입력 — BOM을 풀어 조립·가공 계획 만들기</h2>
          <p className="text-xs text-gray-400 mt-0.5">단품을 넣으면 ERP BOM의 1레벨 재공품까지 가공 계획으로 만들어, 현장 화면에서 조립·가공 모두 이슈 기록을 할 수 있어요.</p></div>
      </div>
      <div className="p-5 space-y-3">
        <label className="text-xs text-gray-600 block">사업장
          <select value={store} onChange={e => setStore(e.target.value)} className="ml-2 border rounded px-2 py-1 text-sm">
            <option value="">— 사업장을 골라 주세요 —</option>
            {stores.map(s => <option key={s.code} value={s.code}>{s.name} ({s.code})</option>)}
          </select></label>
        {file ? (
          <div className="text-sm bg-green-50 border border-green-200 rounded-lg px-3 py-2 flex items-center gap-3">
            <span>조립 계획 파일 <b>{file.length}줄</b> — BOM을 풀어 조립 계획 + 재공 가공 계획을 만들어요 (조립 줄은 파일의 라인·Lot 그대로)</span>
            <button onClick={() => { setFile(null); setRows([]); setLog([]) }} className="ml-auto text-xs text-gray-500 underline">파일 줄 지우고 직접 입력</button>
          </div>
        ) : <label className="text-xs text-gray-600 block">단품코드 · 색상 · 생산일자 · 수량 <span className="text-gray-400">(한 줄에 하나 · 엑셀에서 네 칸을 복사해 붙여넣어도 돼요 · 예: CH0015 453F 2026-12-20 30)</span>
          <textarea value={text} onChange={e => setText(e.target.value)} rows={4} className="mt-1 w-full border rounded p-2 font-mono text-sm" placeholder={'CH0015\t453F\t2026-12-20\t30'} /></label>}
        {!file && bad.length > 0 && <p className="text-xs text-amber-700">형식이 안 맞아 빼는 줄 {bad.length}개: {bad.slice(0, 3).join(' | ')}{bad.length > 3 ? ' …' : ''}</p>}
        <button onClick={() => expand(good)} disabled={busy || !store || !good.length} className="px-4 py-2 rounded-lg text-sm text-white bg-amber-600 disabled:bg-gray-300">{busy && !rows.length ? 'BOM 푸는 중…' : `${good.length}줄 BOM 풀기`}</button>
        {log.length > 0 && <div className="text-xs text-gray-600 bg-gray-50 rounded p-2 max-h-40 overflow-auto">{log.map((l, i) => <div key={i}>{l}</div>)}</div>}
        {rows.length > 0 && (
          <div>
            <div className="overflow-x-auto border border-gray-200 rounded-lg mb-2">
              <table className="text-xs w-full">
                <thead className="bg-gray-50 border-b border-gray-200"><tr>{['구분', '코드', '색상', '명칭', '생산라인(설비)', '생산일자 (가공 = 리드타임만큼 앞)', '수량'].map(h => <th key={h} className="px-3 py-2 text-left text-gray-500 font-medium whitespace-nowrap">{h}</th>)}</tr></thead>
                <tbody>{rows.map((r, i) => (
                  <tr key={i} className="border-t border-gray-100">
                    <td className={`px-3 py-1.5 ${r.kind === '가공' ? 'text-orange-700' : 'text-green-700'}`}>{r.kind}</td>
                    <td className="px-3 py-1.5 font-mono">{r.item_code}</td><td className="px-3 py-1.5">{r.color_code}</td><td className="px-3 py-1.5">{r.item_name}</td>
                    <td className="px-3 py-1.5"><input value={r.production_line} onChange={e => edit(i, { production_line: e.target.value })} placeholder="라인 못 찾음 — 넣어 주세요" className={`border rounded px-1 py-0.5 w-48 ${r.production_line ? '' : 'border-amber-400'}`} /></td>
                    <td className="px-3 py-1.5 whitespace-nowrap"><input type="date" value={r.pack_plan_date} onChange={e => edit(i, { pack_plan_date: e.target.value })} className="border rounded px-1 py-0.5" />{r.lead && <span className={`ml-1 ${r.lead === '리드타임 없음' ? 'text-amber-700' : 'text-gray-400'}`}>{r.lead}</span>}</td><td className="px-3 py-1.5 tabular-nums">{r.plan_qty}</td>
                  </tr>))}</tbody>
              </table>
            </div>
            <button onClick={register} disabled={busy} className="px-4 py-2 rounded-lg text-sm text-white bg-green-600 disabled:bg-gray-300">계획 {rows.length}건 등록</button>
          </div>)}
        {done && <p className={`text-sm ${done.startsWith('✓') ? 'text-green-700' : 'text-red-600'}`}>{done}</p>}
      </div>
    </div>
  )
}
