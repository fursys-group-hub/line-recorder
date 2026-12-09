'use client'
import { useEffect, useState } from 'react'
import { api, Setup, ProductView, Editor } from '../st/ui'
import { FilterBar, Field, SearchSelect, TextBox } from '../filters'

type Row = { code: string; name: string | null; qty: number | null; used: boolean; status: 'done' | 'st' | 'none'; via: string | null; st: { st_code: string; name: string | null; fixed: boolean }[] }
type Ser = { series: string; total: number; used: number; done: number; st: number; qty: number; qtyDone: number; rows: Row[] }
const pctOf = (a: number, b: number) => (b ? Math.round(a / b * 1000) / 10 : 0)
const STATUS: Record<Row['status'], [string, string]> = { done: ['확정', 'bg-green-100 text-green-700'], st: ['ST 있음 · 미확정', 'bg-amber-100 text-amber-800'], none: ['ST 없음', 'bg-red-50 text-red-600'] }

// 표준시간 > 시리즈별 ST 점검표: 시리즈 더블클릭 → 안 된 단품코드, 단품코드 더블클릭 → 그 단품의 ST 입력
export default function CheckPage() {
  const [d, setD] = useState<{ hasQty: boolean; hasType: boolean; skipped: { goods: number; unknown: number } | null; series: Ser[] } | null>(null)
  const [need, setNeed] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)       // 펼친 시리즈에서 완료 코드도 보기
  const [todo, setTodo] = useState(true)              // 다 끝난 시리즈 숨기기
  const [q, setQ] = useState('')
  const [ser, setSer] = useState('')
  const [product, setProduct] = useState<string | null>(null)
  const [edit, setEdit] = useState<string | null>(null)
  const load = () => api('/api/st/checklist').then(r => r.needsMigration ? setNeed(true) : r.ok && setD(r))
  useEffect(() => { load() }, [])
  if (need) return <Setup onDone={() => { setNeed(false); load() }} />
  if (!d) return <p className="text-sm text-gray-400">불러오는 중…</p>
  if (!d.series.length) return <div className="bg-white rounded-xl p-5 shadow-sm text-sm">출고량 데이터가 없어요. [데이터 올리기]에서 <b>그룹사 의자 출고량 CSV</b>를 올리면 시리즈별 단품코드가 들어와요.</div>

  const used = d.series.reduce((s, x) => s + x.used, 0), done = d.series.reduce((s, x) => s + x.done, 0)
  const qty = d.series.reduce((s, x) => s + x.qty, 0), qtyDone = d.series.reduce((s, x) => s + x.qtyDone, 0)
  const doneSeries = d.series.filter(s => s.used && s.done === s.used).length
  const Q = q.trim().toUpperCase()
  const list = d.series.filter(s => (!todo || s.done < s.used) && (!ser || s.series === ser) && (!Q || s.rows.some(r => r.code.includes(Q) || (r.name ?? '').toUpperCase().includes(Q))))

  return (
    <div className="space-y-4 max-w-[1100px]">
      <div className="grid gap-3 md:grid-cols-3">
        <Stat title="사용 코드 점검 진행률" big={`${pctOf(done, used)}%`} sub={`사용 코드 ${used.toLocaleString()}개 중 ${done.toLocaleString()}개 확정`} pct={pctOf(done, used)} />
        {d.hasQty && <Stat title="출고량 기준 진행률" big={`${pctOf(qtyDone, qty)}%`} sub={`최근 12개월 출고 ${qty.toLocaleString()}개 중 ${qtyDone.toLocaleString()}개분`} pct={pctOf(qtyDone, qty)} />}
        <Stat title="시리즈" big={`${doneSeries} / ${d.series.filter(s => s.used).length}`} sub="사용 코드를 모두 확정한 시리즈" pct={pctOf(doneSeries, d.series.filter(s => s.used).length)} />
      </div>
      <p className="text-xs text-gray-500">
        {d.hasQty ? '사용 코드 = 최근 12개월 출고가 있는 단품코드 (주문품·단종 제외).' : '출고량 CSV를 다시 올리면 최근 12개월 출고가 있는 코드만 "사용 코드"로 셀 수 있어요. 지금은 모든 코드를 셉니다.'}
        {' '}{d.skipped ? <>사별단품마스터의 <b>제품</b>만 셈 (상품 {d.skipped.goods.toLocaleString()}개{d.skipped.unknown ? `, 마스터에 없는 코드 ${d.skipped.unknown.toLocaleString()}개` : ''} 제외).</> : <span className="text-amber-700">[데이터 올리기]에서 사별단품마스터목록을 올리면 제품만 셀 수 있어요.</span>}
        {' '}확정 = 연결된 조립 ST에 인원별 편성이 확정돼 있음. <b>시리즈를 더블클릭</b>하면 안 된 단품코드가, <b>단품코드를 더블클릭</b>하면 ST 입력 화면이 열려요.
      </p>
      <FilterBar right={`시리즈 ${list.length}개`}>
        <Field label="시리즈"><SearchSelect value={ser} onChange={setSer} options={d.series.map(s => ({ value: s.series }))} /></Field>
        <Field label="단품코드 · 품목명"><TextBox value={q} onChange={setQ} placeholder="예: CH6600" width={200} /></Field>
        <label className="text-sm flex items-center gap-1 pb-1.5"><input type="checkbox" checked={todo} onChange={e => setTodo(e.target.checked)} />남은 것만</label>
        <label className="text-sm flex items-center gap-1 pb-1.5"><input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} />펼칠 때 완료 코드도</label>
      </FilterBar>

      <div className="bg-white rounded-xl shadow-sm divide-y divide-gray-100">
        {list.map(s => {
          const p = pctOf(s.done, s.used), isOpen = open === s.series
          const icon = !s.used ? '–' : s.done === s.used ? '✅' : s.done || s.st ? '◐' : '☐'
          const rows = s.rows.filter(r => showAll || r.status !== 'done')
          return (
            <div key={s.series}>
              <div onDoubleClick={() => setOpen(isOpen ? null : s.series)} className="flex items-center gap-3 px-4 py-2.5 cursor-pointer select-none hover:bg-gray-50" title="더블클릭: 안 된 단품코드 보기">
                <button onClick={() => setOpen(isOpen ? null : s.series)} className="text-gray-400 w-4">{isOpen ? '▾' : '▸'}</button>
                <span className="w-6 text-center">{icon}</span>
                <span className="font-medium min-w-[140px]">{s.series}</span>
                <span className="text-xs tabular-nums text-gray-500 w-24">단품코드 {s.used}개</span>
                <span className="text-sm tabular-nums text-gray-600 w-28">{s.done} / {s.used} 완료</span>
                <div className="flex-1 h-2 bg-gray-100 rounded max-w-xs"><div className={`h-2 rounded ${p === 100 ? 'bg-green-500' : 'bg-blue-500'}`} style={{ width: `${p}%` }} /></div>
                <span className="text-xs tabular-nums w-12 text-right">{p}%</span>
                <span className="text-xs text-gray-500 w-40 text-right">{s.st ? `미확정 ${s.st} · ` : ''}{s.used - s.done - s.st ? `ST 없음 ${s.used - s.done - s.st}` : ''}</span>
              </div>
              {isOpen && (
                <div className="bg-gray-50 px-4 py-2">
                  {!rows.length ? <p className="text-xs text-gray-400 py-1">남은 단품코드가 없어요</p> : (
                    <table className="w-full text-sm"><tbody>{rows.map(r => (
                      <tr key={r.code} onDoubleClick={() => setProduct(r.code)} className="border-t border-gray-200 cursor-pointer hover:bg-blue-50" title="더블클릭: ST 입력">
                        <td className="px-2 py-1.5 font-mono text-xs w-36">{r.code}</td>
                        <td className="px-2 py-1.5">{r.name}</td>
                        <td className="px-2 py-1.5 text-xs text-right tabular-nums text-gray-500 w-24">{r.qty != null ? `출고 ${r.qty.toLocaleString()}` : ''}</td>
                        <td className="px-2 py-1.5 w-32"><span className={`text-xs rounded-full px-2 py-0.5 ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}</span></td>
                        <td className="px-2 py-1.5 text-xs text-gray-500">{r.st.length ? `${r.via === '시리즈' ? '시리즈로 연결: ' : ''}${r.st.map(x => x.name ?? x.st_code).join(', ')}` : ''}</td>
                      </tr>))}</tbody></table>)}
                </div>)}
            </div>)
        })}
        {!list.length && <p className="p-4 text-sm text-gray-400">{todo ? '남은 시리즈가 없어요 🎉' : '찾은 시리즈가 없어요'}</p>}
      </div>

      {product && (
        <div className="fixed inset-0 bg-black/30 z-40 flex justify-end" onClick={() => { setProduct(null); load() }}>
          <div className="bg-gray-50 w-full max-w-5xl h-full overflow-y-auto p-4" onClick={e => e.stopPropagation()}>
            <div className="flex mb-2"><button onClick={() => { setProduct(null); load() }} className="ml-auto text-sm text-gray-500 hover:text-gray-900">닫기 ✕</button></div>
            <ProductView code={product} onEdit={setEdit} onChanged={load} />
          </div>
        </div>)}
      {edit && <Editor code={edit} onClose={() => { setEdit(null); load() }} />}
    </div>
  )
}

function Stat({ title, big, sub, pct }: { title: string; big: string; sub: string; pct: number }) {
  return (
    <div className="bg-white rounded-xl p-4 shadow-sm">
      <div className="text-xs text-gray-500">{title}</div>
      <div className="text-2xl font-semibold tabular-nums mt-1">{big}</div>
      <div className="h-1.5 bg-gray-100 rounded mt-2"><div className="h-1.5 rounded bg-green-500" style={{ width: `${pct}%` }} /></div>
      <div className="text-xs text-gray-500 mt-1">{sub}</div>
    </div>)
}
