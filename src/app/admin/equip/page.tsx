'use client'
import { useEffect, useState } from 'react'
import { api, f1, pct, Pill, Setup, Editor } from '../st/ui'

const ymd = (s: string | null) => s ? `${s.slice(2, 4)}.${+s.slice(4, 6)}.${+s.slice(6, 8)}` : ''
type Row = { wip_code: string; equip: string; wip_name: string | null; plant: string | null; excluded: boolean; last_date: string | null; erp_sec: number | null
  st: { st_code: string; grouped: boolean; status: string | null; version_no: number | null; balances: { headcount: number; cycle_sec: number | null; status: string; stale: boolean }[] } | null }

// 설비(가공라인)별 ST: 설비 고르기 / 공정·설비 글자 / 단품코드 로 찾기 → 재공별 ST 상태, 열기·등록
export default function EquipPage() {
  const [equips, setEquips] = useState<any[] | null>(null)
  const [mode, setMode] = useState<'equip' | 'q' | 'product'>('equip')
  const [val, setVal] = useState('')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [edit, setEdit] = useState<string | null>(null)
  const [need, setNeed] = useState(false)
  async function loadEquips() {
    const r = await api('/api/st/equip?list=1')
    if (r.needsMigration) return setNeed(true)
    setEquips((r.equips ?? []).filter((e: any) => !e.excluded))
  }
  async function search(m = mode, v = val) {
    if (!v.trim()) return setRows(null)
    const r = await api(`/api/st/equip?${m}=${encodeURIComponent(v.trim())}`)
    setRows(r.rows ?? [])
  }
  useEffect(() => {
    loadEquips()
    const p = new URLSearchParams(window.location.search)   // 상단 통합 검색에서 들어올 때
    for (const m of ['equip', 'q', 'product'] as const) { const v = p.get(m); if (v) { setMode(m); setVal(v); search(m, v); break } }
  }, [])
  if (need) return <Setup onDone={() => { setNeed(false); loadEquips() }} />

  async function register(r: Row) {
    const v = prompt(`${r.wip_name ?? r.wip_code}\n설비 ${r.equip}\n가공 ST(초, 1개 기준)를 넣어 주세요. 요소작업·인원별 편성은 등록 후 '열기'에서 해요.${r.erp_sec ? `\nERP 공수 ${f1(r.erp_sec)}초` : ''}`, '')
    if (v == null) return
    const res = await api('/api/st', 'POST', { st_code: r.wip_code, kind: '공정', name: r.wip_name ?? r.wip_code, line: r.equip, sec: Number(v) || 0, method: '직접 입력' })
    if (!res.ok) return alert(res.error)
    search(); setEdit(r.wip_code)
  }

  const plants = Array.from(new Set((equips ?? []).map(e => e.plant ?? '기타')))
  const multi = new Set<string>()   // 여러 설비를 거치는 재공
  if (rows) { const seen = new Set<string>(); rows.forEach(r => { if (seen.has(r.wip_code)) multi.add(r.wip_code); seen.add(r.wip_code) }) }
  return (
    <div className="space-y-4 max-w-[1400px]">
      <h1 className="text-lg font-semibold">설비(가공라인)별 ST</h1>
      <div className="bg-white rounded-xl p-4 shadow-sm space-y-3">
        <div className="flex gap-1 text-sm">
          {([['equip', '설비 고르기'], ['q', '공정·설비 이름'], ['product', '단품코드']] as const).map(([k, l]) =>
            <button key={k} onClick={() => { setMode(k); setVal(''); setRows(null) }} className={`px-3 py-1.5 rounded-lg ${mode === k ? 'bg-indigo-500 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>{l}</button>)}
        </div>
        {mode === 'equip' ? (
          !equips ? <p className="text-sm text-gray-400">불러오는 중…</p>
            : !equips.length ? <p className="text-sm text-amber-700">설비가 아직 없어요. [데이터 올리기]에서 가공비와 월 가공실적을 올려 주세요.</p>
              : <select value={val} onChange={e => { setVal(e.target.value); search('equip', e.target.value) }} className="border border-gray-300 rounded-lg px-3 py-2 text-sm min-w-[280px]">
                  <option value="">설비를 고르세요</option>
                  {plants.map(p => <optgroup key={p} label={p}>{equips.filter(e => (e.plant ?? '기타') === p).map(e => <option key={e.equip} value={e.equip}>{e.equip}</option>)}</optgroup>)}
                </select>
        ) : (
          <form onSubmit={e => { e.preventDefault(); search() }} className="flex gap-2">
            <input value={val} onChange={e => setVal(e.target.value)} placeholder={mode === 'q' ? '예: TILT 4000G, 틸트, ETHW001673' : '예: CH6800RAH'}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm w-72" />
            <button className="bg-indigo-500 text-white rounded-lg px-4 text-sm">찾기</button>
          </form>)}
      </div>

      {rows && (
        <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
          {!rows.length ? <p className="p-4 text-sm text-gray-400">찾은 재공이 없어요.</p> : (
            <table className="w-full text-sm">
              <thead className="text-xs text-gray-500 bg-gray-50"><tr>{['설비', '재공코드', '재공명', 'ERP 공수(초)', '상태', '인원별 C/T (확정)', '최근 실적', ''].map(h => <th key={h} className="px-3 py-2 text-left font-medium whitespace-nowrap">{h}</th>)}</tr></thead>
              <tbody>
                {rows.map(r => {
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
                        : <button onClick={() => register(r)} className="text-xs border border-gray-300 rounded px-2 py-0.5">ST 등록</button>}</td>
                    </tr>)
                })}
              </tbody>
            </table>)}
          <p className="px-4 py-2 text-xs text-gray-400">C/T = 한 개가 나오는 간격(가장 바쁜 작업자) · 공수 = C/T × 인원. ⇄ = 여러 설비를 거치는 재공 (ST는 재공코드당 1개)</p>
        </div>)}
      {edit && <Editor code={edit} onClose={() => { setEdit(null); search() }} />}
    </div>
  )
}
