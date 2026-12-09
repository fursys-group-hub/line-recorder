'use client'
import { useEffect, useState } from 'react'
import { api, f1, pct, Pill, Setup, Editor, StPrompt } from '../st/ui'
import { FilterBar, Field, SearchSelect, TextBox } from '../filters'

const ymd = (s: string | null) => s ? `${s.slice(2, 4)}.${+s.slice(4, 6)}.${+s.slice(6, 8)}` : ''
type Row = { wip_code: string; equip: string; wip_name: string | null; plant: string | null; excluded: boolean; last_date: string | null; erp_sec: number | null; headcount: number | null; std_sec: number | null
  st: { st_code: string; grouped: boolean; status: string | null; version_no: number | null; balances: { headcount: number; cycle_sec: number | null; status: string; stale: boolean }[] } | null }

// 설비(가공라인)별 ST: 설비 고르기 / 공정·설비 글자 / 단품코드 로 찾기 → 재공별 ST 상태, 열기·등록
export default function EquipPage() {
  const [equips, setEquips] = useState<any[] | null>(null)
  const [plant, setPlant] = useState('')
  const [equip, setEquip] = useState('')
  const [wip, setWip] = useState('')        // 재공코드·공정 이름
  const [product, setProduct] = useState('')
  const [stat, setStat] = useState('')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [edit, setEdit] = useState<string | null>(null)
  const [need, setNeed] = useState(false)
  const [reg, setReg] = useState<Row | null>(null)   // ST 등록 입력 창
  async function loadEquips() {
    const r = await api('/api/st/equip?list=1')
    if (r.needsMigration) return setNeed(true)
    setEquips((r.equips ?? []).filter((e: any) => !e.excluded))
  }
  // 설비 > 단품코드 > 재공 글자 순으로 서버에서 찾고, 나머지 조건은 화면에서 거름
  async function search(f = { equip, product, wip }) {
    const [m, v] = f.equip ? ['equip', f.equip] : f.product.trim() ? ['product', f.product] : f.wip.trim() ? ['q', f.wip] : ['', '']
    if (!m) return setRows(null)
    const r = await api(`/api/st/equip?${m}=${encodeURIComponent(v.trim())}`)
    setRows(r.rows ?? [])
  }
  useEffect(() => {
    loadEquips()
    const p = new URLSearchParams(window.location.search)   // 상단 통합 검색에서 들어올 때
    const f = { equip: p.get('equip') ?? '', product: p.get('product') ?? '', wip: p.get('q') ?? '' }
    if (f.equip || f.product || f.wip) { setEquip(f.equip); setProduct(f.product); setWip(f.wip); search(f) }
  }, [])
  if (need) return <Setup onDone={() => { setNeed(false); loadEquips() }} />

  async function register(r: Row, v: number) {
    setReg(null)
    const res = await api('/api/st', 'POST', { st_code: r.wip_code, kind: '공정', name: r.wip_name ?? r.wip_code, line: r.equip, sec: v, method: '직접 입력' })
    if (!res.ok) return alert(res.error)
    search(); setEdit(r.wip_code)
  }

  const plants = Array.from(new Set((equips ?? []).map(e => e.plant ?? '기타')))
  const W = wip.trim().toUpperCase()
  const shown = (rows ?? []).filter(r => (!W || equip === '' && !product.trim() || r.wip_code.includes(W) || (r.wip_name ?? '').toUpperCase().includes(W))
    && (!stat || (stat === 'none' ? !r.st : stat === 'fixed' ? r.st?.balances.some(b => b.status === '확정' && !b.stale) : !!r.st && !r.st.balances.some(b => b.status === '확정' && !b.stale))))
  const multi = new Set<string>()   // 여러 설비를 거치는 재공
  if (rows) { const seen = new Set<string>(); rows.forEach(r => { if (seen.has(r.wip_code)) multi.add(r.wip_code); seen.add(r.wip_code) }) }
  return (
    <div className="space-y-4 max-w-[1400px]">
      {equips && !equips.length && <p className="text-sm text-amber-700">설비가 아직 없어요. [데이터 올리기]에서 가공비와 월 가공실적을 올려 주세요.</p>}
      <FilterBar right={rows ? `${shown.length}건` : '설비를 고르거나 코드·이름을 넣고 찾기'}>
        <Field label="생산처"><SearchSelect value={plant} onChange={v => { setPlant(v); setEquip('') }} options={plants.map(p => ({ value: p }))} width={150} /></Field>
        <Field label="설비"><SearchSelect value={equip} width={240}
          onChange={v => { setEquip(v); search({ equip: v, product, wip }) }}
          options={(equips ?? []).filter(e => !plant || (e.plant ?? '기타') === plant).map(e => ({ value: e.equip, group: e.plant ?? '기타' }))} /></Field>
        <Field label="재공코드 · 공정명"><TextBox value={wip} onChange={setWip} onEnter={() => search()} placeholder="예: TILT 4000G, ETHW001673" width={220} /></Field>
        <Field label="단품코드"><TextBox value={product} onChange={setProduct} onEnter={() => search()} placeholder="예: CH6800RAH" width={160} /></Field>
        <Field label="상태"><SearchSelect value={stat} onChange={setStat} width={150}
          options={[{ value: 'none', label: 'ST 없음' }, { value: 'draft', label: 'ST 있음 · 미확정' }, { value: 'fixed', label: '확정' }]} /></Field>
        <button onClick={() => search()} className="bg-indigo-500 text-white rounded-lg px-4 py-1.5 text-sm">찾기</button>
      </FilterBar>

      {rows && (
        <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
          {!shown.length ? <p className="p-4 text-sm text-gray-400">찾은 재공이 없어요.</p> : (
            <table className="w-full text-sm">
              <thead className="text-xs text-gray-500 bg-gray-50"><tr>{['설비', '재공코드', '재공명', 'ERP 공수(초)', '상태', '인원별 C/T (확정)', '최근 실적', ''].map(h => <th key={h} className="px-3 py-2 text-left font-medium whitespace-nowrap">{h}</th>)}</tr></thead>
              <tbody>
                {shown.map(r => {
                  const one = r.st?.balances.find(b => b.headcount === 1 && b.status === '확정' && !b.stale)
                  const diff = one?.cycle_sec && r.erp_sec ? one.cycle_sec / r.erp_sec - 1 : null
                  return (
                    <tr key={r.wip_code + r.equip} className="border-t border-gray-100">
                      <td className="px-3 py-2 text-xs whitespace-nowrap">{r.equip}{r.excluded && <span className="text-gray-400"> (제외)</span>}</td>
                      <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">{r.wip_code}{multi.has(r.wip_code) && <span className="text-amber-700" title="여러 설비를 거쳐요"> ⇄</span>}</td>
                      <td className="px-3 py-2">{r.wip_name}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.erp_sec != null ? f1(r.erp_sec) : '—'}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{r.st ? <><Pill s={r.st.status ?? '측정'}>{r.st.status ?? '측정'}{r.st.version_no ? ` v${r.st.version_no}` : ''}</Pill>{r.st.grouped && <span className="text-xs text-gray-500" title="재공 묶음의 대표 재공 ST를 같이 써요"> 묶음 {r.st.st_code}</span>}</> : <span className="text-xs text-red-600 font-medium">ST 없음</span>}</td>
                      <td className="px-3 py-2 text-xs whitespace-nowrap">
                        {r.st?.balances.filter(b => b.status === '확정').map(b => <span key={b.headcount} className={`mr-2 ${b.stale ? 'text-amber-700' : 'text-green-700 font-medium'}`}>{b.headcount}인 C/T {f1(b.cycle_sec ?? 0)}초{b.stale ? ' (다시 확정)' : ''}</span>)}
                        {diff != null && <span className={Math.abs(diff) > 0.15 ? 'text-red-600 font-semibold' : 'text-gray-500'}>ERP 대비 {pct(diff)}</span>}
                      </td>
                      <td className="px-3 py-2 text-xs text-gray-500">{ymd(r.last_date)}</td>
                      <td className="px-3 py-2 text-right">{r.st
                        ? <button onClick={() => setEdit(r.st!.st_code)} className="text-xs border border-gray-300 rounded px-2 py-0.5">열기</button>
                        : <button onClick={() => setReg(r)}className="text-xs border border-gray-300 rounded px-2 py-0.5">ST 등록</button>}</td>
                    </tr>)
                })}
              </tbody>
            </table>)}
          <p className="px-4 py-2 text-xs text-gray-400">C/T = 한 개가 나오는 간격(가장 바쁜 작업자) · 공수 = C/T × 인원. ⇄ = 여러 설비를 거치는 재공 (ST는 재공코드당 1개)</p>
        </div>)}
      {edit && <Editor code={edit} onClose={() => { setEdit(null); search() }} />}
      {reg && <StPrompt title={reg.wip_name ?? reg.wip_code} sub={`설비 ${reg.equip}`} kind="가공"
        erp={{ n: reg.headcount, sec: reg.std_sec, man: reg.std_sec != null ? (reg.headcount ?? 1) * reg.std_sec : reg.erp_sec }} onOk={v => register(reg, v)} onCancel={() => setReg(null)} />}
    </div>
  )
}
