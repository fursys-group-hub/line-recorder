'use client'
import { useEffect, useState } from 'react'
import { api, Setup } from '../st/ui'
import { FilterBar, Field, SearchSelect, TextBox, optsOf } from '../filters'

const ymd = (s: string | null) => s ? `${s.slice(2, 4)}.${+s.slice(4, 6)}.${+s.slice(6, 8)}` : '—'
/** YYYYMMDD 에서 n개월 전 */
function monthsBefore(s: string, n: number) {
  const t = new Date(+s.slice(0, 4), +s.slice(4, 6) - 1 - n, +s.slice(6, 8))
  return `${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}`
}

// 기준정보 > 설비 기준표: 조립라인(가공비 라인 행) + 가공 설비(월 가공실적 설비명). 새로 생긴 것·실적 끊긴 것 표시
export default function MasterPage() {
  const [lines, setLines] = useState<any[] | null>(null)
  const [equips, setEquips] = useState<any[] | null>(null)
  const [need, setNeed] = useState(false)
  const [q, setQ] = useState('')
  const [plant, setPlant] = useState('')
  const [stat, setStat] = useState('')
  async function load() {
    const [a, b] = await Promise.all([api('/api/st/equip?lines=1'), api('/api/st/equip?list=1')])
    if (a.needsMigration || b.needsMigration) return setNeed(true)
    setLines(a.lines ?? []); setEquips(b.equips ?? [])
  }
  useEffect(() => { load() }, [])
  if (need) return <Setup onDone={() => { setNeed(false); load() }} />
  async function toggle(e: any) {
    const r = await api('/api/st/equip', 'PATCH', { equip: e.equip, excluded: !e.excluded })
    if (!r.ok) return alert(r.error)
    load()
  }
  const latest = (equips ?? []).reduce((m, e) => (e.last_date && e.last_date > m ? e.last_date : m), '')
  const cut = latest ? monthsBefore(latest, 3) : ''
  const Q = q.trim().toUpperCase()
  const lineList = (lines ?? []).filter(l => !Q || l.proc_name.toUpperCase().includes(Q) || l.proc_code.includes(Q))
  const equipList = (equips ?? []).filter(e => (!Q || e.equip.toUpperCase().includes(Q)) && (!plant || e.plant === plant)
    && (!stat || (stat === 'in' ? !e.excluded : stat === 'out' ? e.excluded : !e.excluded && e.last_date && e.last_date < cut)))
  return (
    <div className="space-y-4 max-w-[1100px]">
      <h1 className="text-lg font-semibold">설비 기준표</h1>
      <p className="text-sm text-gray-500">매달 가공비·월 가공실적을 올리면 새 조립라인과 새 설비가 자동으로 여기에 들어와요. 🆕 = 마지막 올리기에서 처음 나온 것.</p>
      <FilterBar right={`조립라인 ${lineList.length}개 · 설비 ${equipList.length}개`}>
        <Field label="라인 · 설비 이름"><TextBox value={q} onChange={setQ} placeholder="예: T80, 미싱" width={200} /></Field>
        <Field label="생산처 (설비)"><SearchSelect value={plant} onChange={setPlant} options={optsOf((equips ?? []).map(e => e.plant))} width={160} /></Field>
        <Field label="ST 관리 (설비)"><SearchSelect value={stat} onChange={setStat} width={170}
          options={[{ value: 'in', label: '관리 중' }, { value: 'out', label: '제외됨' }, { value: 'stale', label: '3개월 넘게 실적 없음' }]} /></Field>
      </FilterBar>

      <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
        <h2 className="font-semibold text-sm px-4 pt-4">조립라인 {lines?.length ?? ''}개 <span className="text-xs text-gray-400 font-normal">— 가공비의 라인] 행 (포장 조립 라인)</span></h2>
        {!lines ? <p className="p-4 text-sm text-gray-400">불러오는 중…</p> : !lines.length ? <p className="p-4 text-sm text-amber-700">가공비를 아직 안 올렸어요.</p> : (
          <table className="w-full text-sm mt-2">
            <thead className="text-xs text-gray-500 bg-gray-50"><tr>{['라인 코드', '라인명', '거치는 단품', '조립 ST'].map(h => <th key={h} className="px-4 py-2 text-left font-medium">{h}</th>)}</tr></thead>
            <tbody>{lineList.map(l => (
              <tr key={l.proc_code} className={`border-t border-gray-100 ${l.is_new ? 'bg-amber-50' : ''}`}>
                <td className="px-4 py-1.5 font-mono text-xs">{l.proc_code}</td>
                <td className="px-4 py-1.5">{l.is_new && '🆕 '}{l.proc_name}</td>
                <td className="px-4 py-1.5 tabular-nums">{l.products.toLocaleString()}개</td>
                <td className="px-4 py-1.5 text-xs">{l.st_items ? `${l.st_items}개` : <span className="text-gray-400">없음</span>}</td>
              </tr>))}</tbody>
          </table>)}
      </div>

      <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
        <h2 className="font-semibold text-sm px-4 pt-4">가공 설비 {equips?.length ?? ''}개 <span className="text-xs text-gray-400 font-normal">— 월 가공실적의 설비명. 쇼트·도장은 처음부터 제외</span></h2>
        {!equips ? <p className="p-4 text-sm text-gray-400">불러오는 중…</p> : !equips.length ? <p className="p-4 text-sm text-amber-700">월 가공실적을 아직 안 올렸어요.</p> : (
          <table className="w-full text-sm mt-2">
            <thead className="text-xs text-gray-500 bg-gray-50"><tr>{['생산처', '설비명', '재공', '마지막 실적', 'ST 관리'].map(h => <th key={h} className="px-4 py-2 text-left font-medium">{h}</th>)}</tr></thead>
            <tbody>{equipList.map(e => {
              const stale = !e.excluded && e.last_date && e.last_date < cut
              return (
                <tr key={e.equip} className={`border-t border-gray-100 ${e.excluded ? 'text-gray-400' : ''}`}>
                  <td className="px-4 py-1.5 text-xs">{e.plant}</td>
                  <td className="px-4 py-1.5">{e.equip}</td>
                  <td className="px-4 py-1.5 tabular-nums">{e.wips.toLocaleString()}개</td>
                  <td className={`px-4 py-1.5 text-xs ${stale ? 'text-red-600 font-medium' : ''}`}>{ymd(e.last_date)}{stale ? ' · 3개월 넘게 실적 없음' : ''}</td>
                  <td className="px-4 py-1.5"><button onClick={() => toggle(e)} className={`text-xs rounded px-2 py-0.5 border ${e.excluded ? 'border-gray-300' : 'border-green-300 text-green-700 bg-green-50'}`}>{e.excluded ? '제외됨 → 넣기' : '관리 중 → 빼기'}</button></td>
                </tr>)
            })}</tbody>
          </table>)}
      </div>
    </div>
  )
}
