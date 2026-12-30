'use client'
import { Fragment, useEffect, useRef, useState } from 'react'
import { Field, SearchSelect, TextBox, optsOf, lineGroup } from '../filters'
import { balance, crewCycle, isCustomCode, parseVideos } from '@/lib/st'

// ───────────────────────── 공통 ─────────────────────────
export type El = { seq?: number; wp_no: number | null; wp_name: string | null; element_name: string; sec: number; meas: number[]; meas_excluded: boolean[]; waste: string | null; value_class?: string | null; diff?: number[] | null; diff_note?: string | null; clip?: number[] | null; lot?: boolean }

// 조립 난이도 (조립난이도 분석 v3, 재질 제외): 요소작업마다 5항목 1~5, 0 = 판단 못 함
const DIFF = [
  { k: 'Human', s: 'H', lv: ['손가락/손목', '팔꿈치', '어깨/허리 사용', 'Turn 동작', '보행(2보 이상)'] },
  { k: '방향', s: '방', lv: ['위에서', '앞에서', '옆에서', '이중방향 or 시야 가림', '밑에서 or 접근 방해'] },
  { k: 'Align', s: 'A', lv: ['자동 or 개략 Align', '코너부 or Hole Align', '평면, 한변 Guide Line', '평면, 양변 Guide Line', '외관물 Guide Line 없음'] },
  { k: 'Handling', s: 'Hd', lv: ['한손', '두손', '허리 사용', '중량물(Hoist)', '2인작업'] },
  { k: '치공구', s: '치', lv: ['사용 안 함', '전용 Jig 사용', '치공구 사용', '치공구(숙련도 필요)', '복수 치공구 사용'] },
]
const diffAvg = (d?: number[] | null) => { const v = (d ?? []).filter(x => x > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null }
const diffTip = (d?: number[] | null, note?: string | null) => (d ?? []).map((x, i) => `${DIFF[i].k}: ${x ? `${x} ${DIFF[i].lv[x - 1]}` : '판단 못 함'}`).join('\n') + (note ? `\n— ${note}` : '')
/** 난이도 기준 (?) — 마우스를 올리면 5항목 × 1~5단계 기준표. 표가 가로 스크롤 안에 있어 잘리지 않게 화면 고정 위치로 띄움 */
function DiffHelp() {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  return (
    <span className="inline-block align-middle ml-1" onMouseEnter={e => { const r = e.currentTarget.getBoundingClientRect(); setPos({ x: Math.max(8, Math.min(r.left - 200, window.innerWidth - 640)), y: r.bottom + 6 }) }} onMouseLeave={() => setPos(null)}>
      <span className="inline-flex items-center justify-center w-4 h-4 rounded-full border border-gray-400 text-gray-500 text-[10px] font-bold cursor-help">?</span>
      {pos && (
        <div className="fixed z-50 bg-white border border-gray-200 shadow-lg rounded-lg p-3 text-xs text-gray-700 font-normal whitespace-normal w-[620px]" style={{ left: pos.x, top: pos.y }}>
          <div className="font-semibold mb-1">조립 난이도 기준 <span className="font-normal text-gray-500">— 요소작업마다 항목별 1~5, 평균 3 이상 = 어려운 요소작업 (· = 판단 못 함)</span></div>
          <table className="w-full border-collapse">
            <thead><tr className="bg-gray-50"><th className="border border-gray-200 px-1.5 py-1 w-10">단계</th>{DIFF.map(d => <th key={d.k} className="border border-gray-200 px-1.5 py-1 text-left">{d.k} <span className="text-gray-400 font-normal">({d.s})</span></th>)}</tr></thead>
            <tbody>{[0, 1, 2, 3, 4].map(n => (
              <tr key={n} className={n >= 3 ? 'bg-red-50' : n === 2 ? 'bg-amber-50' : ''}>
                <td className="border border-gray-200 px-1.5 py-1 text-center font-semibold">{n + 1}</td>
                {DIFF.map(d => <td key={d.k} className="border border-gray-200 px-1.5 py-1">{d.lv[n]}</td>)}
              </tr>))}</tbody>
          </table>
        </div>)}
    </span>)
}

/** 난이도 5칸 + 평균. 4 이상은 빨강 */
function DiffCell({ d, note }: { d?: number[] | null; note?: string | null }) {
  if (!d?.some(x => x > 0)) return <span className="text-xs text-gray-300">—</span>
  const a = diffAvg(d)!
  return (
    <span className="inline-flex items-center gap-0.5 text-[11px] tabular-nums whitespace-nowrap" title={diffTip(d, note)}>
      {d.map((x, i) => <span key={i} className={`w-4 text-center rounded ${x >= 4 ? 'bg-red-100 text-red-700 font-semibold' : x === 3 ? 'bg-amber-50 text-amber-800' : x ? 'bg-gray-100 text-gray-600' : 'text-gray-300'}`}>{x || '·'}</span>)}
      <span className={`ml-1 font-semibold ${a >= 3 ? 'text-red-700' : 'text-gray-700'}`}>{a.toFixed(1)}</span>
    </span>)
}
export type Bal = { headcount: number; assign: number[]; cycle_sec: number | null; status: string; note: string | null; version_id: number; updated_at: string }
export type St = {
  st_code: string; kind: string; name: string | null; line: string | null; line_code: string | null; product_codes: string[]; series: string[]
  crew: number[][] | null; video_url: string | null; note: string | null; allowance_pct: number; lot_qty?: number | null
  version: { version_id: number; version_no: number; status: string; method: string | null; source: string | null; reason: string | null; created_at: string } | null
  elements: El[]; balances: Bal[]
}
export type Rec = { id: string; recorded_at: string; mode: string; item_code: string; color_code: string; item_name: string | null; production_line: string; worker: string | null; st_seconds: number | null; input_qty: number | null; memo: string | null; video_url: string | null }

export const f1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString('ko-KR', { maximumFractionDigits: 1 })
export const pct = (x: number) => `${x > 0 ? '+' : ''}${(x * 100).toFixed(1)}%`
export const dt = (s: string) => { const t = new Date(s); return `${String(t.getFullYear()).slice(2)}.${t.getMonth() + 1}.${t.getDate()}` }
export const STATUS_CLS: Record<string, string> = { 추정: 'bg-amber-100 text-amber-800', 측정: 'bg-blue-100 text-blue-700', 확정: 'bg-green-100 text-green-700', 검증: 'bg-violet-100 text-violet-700', 초안: 'bg-gray-100 text-gray-600' }
export const Pill = ({ s, children }: { s: string; children?: any }) => <span className={`text-xs px-2 py-0.5 rounded-full font-medium whitespace-nowrap ${STATUS_CLS[s] ?? 'bg-gray-100 text-gray-600'}`}>{children ?? s}</span>
export async function api(url: string, method = 'GET', body?: any) {
  const r = await fetch(url, body !== undefined ? { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { method })
    .then(r => r.json()).catch(() => null)
  return r ?? { ok: false, error: '연결 실패' }
}
/** 개당 작업 시간 (로트 작업 = 로트마다 한 번 → C/T·정미 W에서 뺌) */
export const cyc = (e: El) => e.lot ? 0 : e.sec
export const W = (els: El[]) => els.reduce((s, e) => s + cyc(e), 0)
/** 로트 작업 합계 ÷ 로트 수량 = 개당 준비 초 — 개당 공수에 더함 (로트 수량을 안 넣으면 1개로 봄) */
export const lotSum = (els: El[]) => els.reduce((s, e) => s + (e.lot ? e.sec : 0), 0)
export const prepPer = (st: Pick<St, 'elements' | 'lot_qty'>) => lotSum(st.elements) / (st.lot_qty || 1)
/** 편성안 요약 (요소작업 시간 기준으로 다시 계산) */
export function balInfo(st: St, b: Bal) {
  const n = b.headcount
  const ok = b.assign.length === st.elements.length
  const load = Array(n).fill(0)
  if (ok) b.assign.forEach((a, i) => { load[a - 1] += cyc(st.elements[i]) })
  const ct = ok ? Math.max(...load) : (b.cycle_sec ?? 0)
  return { n, ct, std: ct * (1 + (st.allowance_pct || 0) / 100), manSec: ct * n * (1 + (st.allowance_pct || 0) / 100) + prepPer(st), stale: !ok || b.version_id !== st.version?.version_id }
}

// ───────────────────────── DB 준비 ─────────────────────────
export function Setup({ onDone }: { onDone: () => void }) {
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)
  async function run() {
    setBusy(true); setMsg('DB 준비 중…')
    const r = await api('/api/st/setup', 'POST', {})
    setBusy(false)
    if (r.ok) { setMsg(`완료: LB 분석 ${r.added.length}개 · 라인레코더 기록 ${r.fromRecords.length}개${r.skipped.length ? ` · 이미 있음 ${r.skipped.length}개` : ''}`); setTimeout(onDone, 900) }
    else setMsg(r.error ?? 'DB 준비 실패')
  }
  return (
    <div className="bg-white rounded-xl p-6 shadow-sm max-w-2xl">
      <h1 className="text-lg font-semibold mb-2">ST 관리 — DB 준비</h1>
      <p className="text-sm text-gray-600 leading-relaxed">처음 한 번만 하면 돼요. ST 표를 만들고 ① 컨플 LB 분석 10개 조립 ST ② 라인레코더 로트 마감 ST 기록(6월 이후 — 만타 FTC3·T50 2세대 조립·가공 공정)을 넣어요. 라인레코더 기존 기록은 바꾸지 않아요.</p>
      <button onClick={run} disabled={busy} className="mt-4 bg-indigo-500 text-white text-sm rounded-lg px-4 py-2 disabled:bg-gray-400">DB 준비하기</button>
      {msg && <p className="text-sm text-gray-600 mt-3">{msg}</p>}
    </div>
  )
}

// ───────────────────────── 단품 찾기 ─────────────────────────
export function Search({ onPick }: { onPick: (c: string) => void }) {
  const [q, setQ] = useState(''); const [list, setList] = useState<any[] | null>(null)
  async function go(e: React.FormEvent) {
    e.preventDefault()
    const r = await api(`/api/st/product?q=${encodeURIComponent(q.trim())}`)
    const ps = r.ok ? r.products : []
    setList(ps)
    const exact = ps.find((p: any) => p.product_code === q.trim().toUpperCase())
    if (exact || ps.length === 1) onPick((exact ?? ps[0]).product_code)
  }
  return (
    <div className="bg-white rounded-xl p-5 shadow-sm">
      <h1 className="text-lg font-semibold">ST 표준시간 — 단품코드로 찾기</h1>
      <p className="text-xs text-gray-500 mt-1">단품코드를 넣으면 조립 ST·공정 ST·라인레코더 기록(메모·영상)이 함께 나와요. 인원별(1인·다인원) 편성은 조립 ST를 열어 수정·확정해요.</p>
      <form onSubmit={go} className="flex gap-2 mt-3">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="예: CH5200, T51HLDA0KK, CH6800RAH" autoFocus
          className="w-96 max-w-full border-2 border-gray-200 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:border-gray-700" />
        <button className="bg-indigo-500 text-white rounded-lg px-4 py-2 text-sm">찾기</button>
      </form>
      {list && list.length > 1 && (
        <div className="flex flex-wrap gap-1.5 mt-3">
          {list.map(p => <button key={p.product_code} onClick={() => onPick(p.product_code)} className="text-xs border border-gray-200 rounded-full px-2.5 py-1 hover:bg-gray-50">
            <span className="font-mono">{p.product_code}</span> <span className="text-gray-400">{p.product_name ?? ''}</span></button>)}
        </div>)}
      {list && !list.length && <p className="text-sm text-gray-400 mt-2">찾은 단품이 없어요. 가공비 CSV를 올렸는지, 신제품이면 아래 '데이터'에서 직접 추가했는지 확인해 주세요.</p>}
    </div>
  )
}

// ───────────────────────── 단품 한 개 ─────────────────────────
export function ProductView({ code, onEdit, onChanged }: { code: string; onEdit: (c: string) => void; onChanged: () => void }) {
  const [d, setD] = useState<any>(null)
  const [reg, setReg] = useState<{ p: any; target: string | null; erp: { n: number | null; sec: number | null; man: number | null } } | null>(null)   // 공정 ST 등록 입력 창
  async function load(c = '') { const r = await api(`/api/st/product?code=${encodeURIComponent(code)}&color=${encodeURIComponent(c)}`); setD(r) }
  useEffect(() => { load('') }, [code])
  const [useF, setUseF] = useState<string | null>(null)   // 색상 거르기: 사용 / 개발 / 단종 / 전체 (처음엔 '사용' 색상이 있으면 사용)
  if (!d) return <div className="bg-white rounded-xl p-5 shadow-sm text-sm text-gray-400">불러오는 중…</div>
  if (!d.ok) return d.needsMigration ? <Setup onDone={() => load('')} /> : <div className="bg-white rounded-xl p-5 shadow-sm text-sm text-red-500">{d.error ?? '불러오지 못했어요'}</div>
  const assembly: St[] = d.assembly, procSt: St[] = d.procSt, records: Rec[] = d.records
  const lineRows = d.procs.filter((p: any) => p.kind === '라인'), procRows = d.procs.filter((p: any) => p.kind === '공정')
  // 도장·쇼트 라인·공정은 설비라 ST 대상 아님 (no_st)
  const noAssembly = lineRows.length > 0 && lineRows.every((l: any) => l.no_st)
  // 자기 ST가 없으면 재공 묶음 대표의 ST
  const stOf = (c: string) => procSt.find(s => s.st_code === c) ?? procSt.find(s => s.kind === '공정' && s.product_codes.includes(c))
  const missing = procRows.filter((p: any) => !p.no_st && !stOf(p.proc_code)).length + (assembly.length || noAssembly ? 0 : 1)

  const recsOf = (p: any) => records.filter(r => r.item_code === p.proc_code && r.st_seconds)
  async function newProcSt(p: any, v: number) {
    setReg(null)
    const r = await api('/api/st', 'POST', { st_code: p.proc_code, kind: '공정', name: p.proc_name, sec: v, method: '직접 입력' })
    if (!r.ok) return alert(r.error)
    load(d.color); onChanged()
  }
  async function linkAssembly() {
    const list = await api('/api/st'); const opts = (list.items ?? []).filter((i: any) => i.kind === '라인 조립')
    const pick = prompt(`이 단품(${code})을 어느 조립 ST에 묶을까요? ST 코드를 입력하세요.\n목록에 없는 코드를 넣으면 새 조립 ST를 만들어요.\n\n${opts.map((o: any) => `${o.st_code} — ${o.name ?? ''}`).join('\n')}`)
    if (!pick) return
    const ex = opts.find((o: any) => o.st_code === pick.trim())
    const r = ex
      ? await api(`/api/st/${encodeURIComponent(ex.st_code)}`, 'PATCH', { product_codes: [...ex.product_codes, code] })
      : await api('/api/st', 'POST', { st_code: pick.trim(), kind: '라인 조립', name: `${d.product_name ?? code} 조립`, product_codes: [code], line: lineRows[0]?.proc_name?.replace(/^라인\]/, '') ?? null, sec: 0, status: '추정' })
    if (!r.ok) return alert(r.error)
    load(d.color); onChanged()
  }

  return (
    <div className="bg-white rounded-xl p-5 shadow-sm space-y-5">
      <div>
        <div className="flex items-baseline gap-3 flex-wrap">
          <h2 className="text-lg font-semibold font-mono">{d.code}{d.color ? ` / ${d.color}` : ''}</h2>
          <span className="text-sm text-gray-500">{d.product_name} · 시리즈 {d.series ?? '—'}</span>
          {missing ? <span className="text-sm text-red-600 font-medium">ST 없음 {missing}개</span> : <span className="text-sm text-green-700 font-medium">모든 공정 ST 있음</span>}
        </div>
        {d.colors.length > 1 && (() => {
          // 사용구분(사별단품마스터): 사용 / 개발 / 단종. 개발·단종은 생산일지가 없는 경우가 많아 처음엔 '사용'만
          const kinds = ['사용', '개발', '단종'].filter(k => d.colors.some((c: any) => c.use_kind === k))
          const f = useF ?? (kinds.includes('사용') ? '사용' : '전체')
          const shown = d.colors.filter((c: any) => f === '전체' || c.use_kind === f || c.product_color === d.color)
          return (
            <div className="flex flex-wrap gap-1 mt-2 items-center"><span className="text-xs text-gray-500 mr-1">색상</span>
              {kinds.length > 0 && <span className="inline-flex rounded-lg border border-gray-200 overflow-hidden mr-2">
                {['사용', '개발', '단종', '전체'].filter(k => k === '전체' || kinds.includes(k)).map(k => (
                  <button key={k} onClick={() => setUseF(k)} className={`text-xs px-2 py-0.5 ${f === k ? 'bg-gray-800 text-white' : 'bg-white text-gray-600'}`}>
                    {k} {k === '전체' ? d.colors.length : d.colors.filter((c: any) => c.use_kind === k).length}</button>))}
              </span>}
              {shown.map((c: any) => <button key={c.product_color} onClick={() => load(c.product_color)} title={c.use_kind ?? '사용구분 모름 (사별단품마스터에 없음)'}
                className={`text-xs border rounded-full px-2 py-0.5 font-mono ${c.product_color === d.color ? 'bg-indigo-500 text-white border-indigo-500' : c.use_kind === '단종' ? 'border-gray-200 text-gray-400 line-through' : c.use_kind === '개발' ? 'border-amber-300 text-amber-800' : 'border-gray-200'}`}>{c.product_color || '(없음)'}</button>)}
            </div>)
        })()}
        {!d.procs.length && <p className="text-xs text-amber-700 mt-2">가공비 데이터에 이 단품이 없어요 (신제품이거나 가공비 CSV 미반영). 조립 ST와 기록만 보여요.</p>}
      </div>

      <section>
        <h3 className="font-semibold text-sm mb-2">① 조립 <span className="text-xs text-gray-400 font-normal">— 같은 조립 작업을 하는 단품코드끼리 하나의 조립 ST로 묶어요</span></h3>
        {!assembly.length && noAssembly ? (
          <p className="text-sm text-gray-400">{lineRows.map((l: any) => l.proc_name).join(', ')} — 설비 라인이라 ST 대상 아님</p>
        ) : !assembly.length ? (
          <div className="border border-dashed border-red-300 rounded-lg p-3 text-sm flex items-center gap-3 flex-wrap">
            <span className="text-red-600">조립 ST 없음</span>
            {lineRows[0] && <span className="text-gray-500 text-xs">ERP {lineRows[0].proc_name} · 가공단가 {lineRows[0].unit_price?.toLocaleString('ko-KR') ?? '—'}원</span>}
            <button onClick={linkAssembly} className="text-sm border border-gray-300 rounded-lg px-3 py-1">조립 ST에 묶기 / 새로 만들기</button>
          </div>
        ) : assembly.map(st => {
          const erp = lineRows.find((l: any) => l.proc_code === st.line_code) ?? lineRows[0]
          // ERP 생산일지(포장실적상세): 고른 색상의 라인별 최근 기준인원·표준시간 (다른 색상 값은 쓰지 않음)
          const allPk: any[] = d.packs ?? []
          const own = allPk.filter(p => p.color === d.color)
          const pks = own.filter((p, i, a) => a.findIndex(q => q.line === p.line) === i)
          const conf = st.balances.filter(b => b.status === '확정' && !balInfo(st, b).stale)
          return (
            <div key={st.st_code} className="border border-gray-200 rounded-lg p-3 mb-2">
              <div className="flex items-center gap-2 flex-wrap">
                <b>{st.name ?? st.st_code}</b> {st.version && <Pill s={st.version.status}>{st.version.status} v{st.version.version_no}</Pill>}
                <span className="text-xs text-gray-500">정미 W {f1(W(st.elements))}초 · 요소 {st.elements.length}개 · 라인 {st.line ?? '—'} · 묶인 단품 {st.product_codes.length}개</span>
                <button onClick={() => onEdit(st.st_code)} className="ml-auto text-sm bg-indigo-500 text-white rounded-lg px-3 py-1">열기 · 인원별 편성</button>
              </div>
              <div className="flex flex-wrap gap-2 mt-2">
                {st.balances.length ? st.balances.map(b => { const x = balInfo(st, b); const fixed = b.status === '확정' && !x.stale; return (
                  <div key={b.headcount} className={`text-xs rounded-lg px-3 py-2 border ${fixed ? 'border-green-300 bg-green-50' : 'border-gray-200'}`}>
                    <div className="font-semibold">{b.headcount}인 {fixed ? '확정' : '초안'}{x.stale ? ' (요소작업 바뀜 — 다시 확정)' : ''}</div>
                    <div className="tabular-nums">C/T {f1(x.ct)}초 · 표준 {f1(x.std)}초 · 시간당 {x.std ? f1(3600 / x.std) : '—'}개 · 공수 {f1(x.manSec)}초</div>
                    {b.note && <div className="text-gray-500">{b.note}</div>}
                  </div>) }) : <span className="text-xs text-gray-400">인원별 편성안이 아직 없어요 — '열기'에서 1인·다인원 편성을 만들어 확정하세요</span>}
              </div>
              {/* ERP 기준(생산일지 라인별) ↔ 앱 측정 ST — 가공·서브 공정 표와 같은 모양. 이 색상 생산일지가 없으면 가공비 라인 한 줄 */}
              {(() => {
                const rows = pks.length ? pks : [{ line: erp?.proc_name ?? (st.line ? `라인]${st.line}` : '—'), color: d.color, headcount: null, std_sec: null }]
                const allow = 1 + (st.allowance_pct || 0) / 100
                return (
                  <div className="overflow-x-auto mt-3">
                    <table className="w-full text-sm">
                      <thead className="text-xs text-gray-500">
                        <tr className="bg-gray-50">
                          {['단품코드', '단품명칭 · 조립라인'].map(h => <th key={h} rowSpan={2} className="px-2 py-1.5 text-left font-medium whitespace-nowrap align-bottom">{h}</th>)}
                          <th colSpan={3} className="px-2 py-1 text-center font-semibold text-slate-700 bg-slate-200 border-l-2 border-white">ERP 기준</th>
                          <th colSpan={3} className="px-2 py-1 text-center font-semibold text-indigo-700 bg-indigo-100 border-l-2 border-white">앱 측정 ST</th>
                          {['차이', '생산일지 최근'].map(h => <th key={h} rowSpan={2} className="px-2 py-1.5 text-left font-medium whitespace-nowrap align-bottom">{h}</th>)}
                        </tr>
                        <tr>
                          {['생산일지 인', '초', '인·초'].map((h, i) => <th key={h} className={`px-2 py-1 text-right font-medium whitespace-nowrap bg-slate-100 ${i === 0 ? 'border-l-2 border-white' : ''}`}>{h}</th>)}
                          {['인', '초', '인·초'].map((h, i) => <th key={h} className={`px-2 py-1 text-right font-medium whitespace-nowrap bg-indigo-50 ${i === 0 ? 'border-l-2 border-white' : ''}`}>{h}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((p: any) => {
                          const logMan = p.std_sec != null ? (p.headcount ?? 1) * p.std_sec : null
                          // 앱: 생산일지 인원과 같은 인원의 확정 편성 → 다른 확정 → 요소 합(1인)
                          const b = conf.find(x => x.headcount === p.headcount) ?? conf[0]
                          const bi = b ? balInfo(st, b) : null
                          const ourN = bi ? bi.n : 1, ourSec = bi ? bi.std : W(st.elements) * allow, ourMan = ourSec * ourN + prepPer(st)
                          const diff = logMan ? ourMan / logMan - 1 : null
                          const hcChanged = p.headcount != null && ourN !== p.headcount
                          return (
                            <tr key={p.line} className={`border-t border-gray-100 ${hcChanged ? 'bg-amber-50' : ''}`}>
                              <td className="px-2 py-1.5 font-mono text-xs whitespace-nowrap">{d.code}</td>
                              <td className="px-2 py-1.5">{d.product_name ?? ''}<div className="text-xs text-gray-400">{p.line}{p.color ? ` · ${p.color}` : ''}</div></td>
                              <td className={`px-2 py-1.5 text-right tabular-nums bg-slate-50 border-l-2 border-white ${hcChanged ? 'text-amber-700 font-semibold' : ''}`}>{p.headcount ?? '—'}</td>
                              <td className="px-2 py-1.5 text-right tabular-nums bg-slate-50">{p.std_sec != null ? f1(p.std_sec) : '—'}</td>
                              <td className="px-2 py-1.5 text-right tabular-nums font-medium bg-slate-50">{logMan != null ? f1(logMan) : '—'}</td>
                              <td className={`px-2 py-1.5 text-right tabular-nums bg-indigo-50/60 border-l-2 border-white ${hcChanged ? 'text-amber-700 font-semibold' : ''}`}>{ourN}</td>
                              <td className="px-2 py-1.5 text-right tabular-nums bg-indigo-50/60">{f1(ourSec)}</td>
                              <td className="px-2 py-1.5 text-right tabular-nums font-medium bg-indigo-50/60">{f1(ourMan)}{!bi && <div className="text-[11px] text-gray-400 font-normal whitespace-nowrap">확정 편성 없음 · 요소 합</div>}</td>
                              <td className={`px-2 py-1.5 text-right tabular-nums ${diff != null && Math.abs(diff) > 0.15 ? 'text-red-600 font-semibold' : ''}`}>{diff != null ? pct(diff) : ''}{hcChanged && <div className="text-[11px] text-amber-700 font-medium whitespace-nowrap">인원 {p.headcount} → {ourN}인</div>}</td>
                              <td className="px-2 py-1.5 text-xs text-gray-500 whitespace-nowrap">{p.last_date ? `${p.last_date.slice(2, 4)}.${+p.last_date.slice(4, 6)}.${+p.last_date.slice(6, 8)} · ${p.cnt}건` : '이 색상 생산일지 없음'}</td>
                            </tr>)
                        })}
                      </tbody>
                    </table>
                  </div>)
              })()}
            </div>)
        })}
      </section>

      <section>
        <h3 className="font-semibold text-sm mb-2">② 가공·서브 공정 <span className="text-xs text-gray-400 font-normal">— ERP 가공비 행. 공정 ST는 공정 코드별 1개라 같은 공정을 쓰는 모든 단품에 함께 쓰여요</span></h3>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500 mb-2">
          <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-slate-200 mr-1 align-middle" /><b className="text-gray-700">ERP 기준</b> — 생산일지_가공의 최근 기준인원·표준시간</span>
          <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-indigo-200 mr-1 align-middle" /><b className="text-gray-700">앱 측정 ST</b> — 이 앱에서 측정·확정한 ST</span>
          <span>인·초 = 인원 × 초(개당) · 차이 = 앱 ÷ ERP(인·초) − 1 · <span className="bg-amber-100 text-amber-800 rounded px-1">노란 줄</span> = ERP와 앱의 인원이 다름</span>
        </div>
        {!procRows.length ? <p className="text-sm text-gray-400">가공비 데이터의 공정 행이 없어요.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-gray-500">
                <tr className="bg-gray-50">
                  {['공정 코드', '공정명 · 세부 공정', '소요'].map(h => <th key={h} rowSpan={2} className="px-2 py-1.5 text-left font-medium whitespace-nowrap align-bottom">{h}</th>)}
                  <th colSpan={3} className="px-2 py-1 text-center font-semibold text-slate-700 bg-slate-200 border-l-2 border-white">ERP 기준</th>
                  <th colSpan={3} className="px-2 py-1 text-center font-semibold text-indigo-700 bg-indigo-100 border-l-2 border-white">앱 측정 ST</th>
                  {['차이', '상태', '기록', ''].map((h, i) => <th key={i} rowSpan={2} className="px-2 py-1.5 text-left font-medium whitespace-nowrap align-bottom">{h}</th>)}
                </tr>
                <tr>
                  {['생산일지 인', '초', '인·초'].map((h, i) => <th key={h} className={`px-2 py-1 text-right font-medium whitespace-nowrap bg-slate-100 ${i === 0 ? 'border-l-2 border-white' : ''}`}>{h}</th>)}
                  {['인', '초', '인·초'].map((h, i) => <th key={h} className={`px-2 py-1 text-right font-medium whitespace-nowrap bg-indigo-50 ${i === 0 ? 'border-l-2 border-white' : ''}`}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {procRows.map((p: any) => {
                  const st = stOf(p.proc_code)
                  const erpMan = p.unit_price != null ? p.unit_price / d.wage : null
                  const allSteps: any[] = (d.steps ?? []).filter((s: any) => s.wip_code === p.proc_code)
                  // ST 대상 세부 공정 = 쇼트·도장 등 제외 설비를 뺀 것. ERP 기준값·인원 비교도 이것만으로
                  const tgt = allSteps.filter(s => !s.excluded)
                  const steps = tgt.length ? tgt : allSteps
                  const target = tgt.length && tgt.length < allSteps.length ? tgt.map(s => s.equip.replace(/^설비\]/, '')).join(', ') : null
                  const one1 = steps.length === 1 ? steps[0] : null
                  const logMan = steps.length ? steps.reduce((a, s) => a + (s.headcount ?? 1) * s.std_sec, 0) : null
                  // 우리 ST: 생산일지 인원과 같은 인원의 확정 편성 → 1인 확정 → 다른 확정 → 요소 합(1인)
                  const conf = st?.balances.filter(b => b.status === '확정') ?? []
                  const bal = conf.find(b => one1 && b.headcount === one1.headcount) ?? conf.find(b => b.headcount === 1) ?? conf[0]
                  const bi = st && bal ? balInfo(st, bal) : null
                  const ourN = st ? (bi ? bi.n : 1) : null
                  const ourSec = st ? (bi ? bi.std : W(st.elements) * (1 + (st.allowance_pct || 0) / 100)) : null
                  const ourMan = st && ourSec != null && ourN != null ? ourSec * ourN + prepPer(st) : null
                  const diff = ourMan != null && logMan ? ourMan / logMan - 1 : null
                  const hcChanged = !!(one1 && ourN != null && one1.headcount != null && ourN !== one1.headcount)
                  const nrec = records.filter(r => r.item_code === p.proc_code && r.st_seconds).length
                  return (<Fragment key={p.proc_code}>
                    <tr className={`border-t border-gray-100 ${hcChanged ? 'bg-amber-50' : ''}`}>
                      <td className="px-2 py-1.5 font-mono text-xs">{p.proc_code}</td>
                      <td className="px-2 py-1.5">{p.proc_name}{target ? <div className="text-xs text-indigo-600 font-medium">ST 대상: {target}</div> : one1 && <div className="text-xs text-gray-400">{one1.step_name ?? ''} · {one1.equip}</div>}</td>
                      <td className="px-2 py-1.5 text-right">{p.qty ?? ''}</td>
                      <td className={`px-2 py-1.5 text-right tabular-nums bg-slate-50 border-l-2 border-white ${hcChanged ? 'text-amber-700 font-semibold' : ''}`}>{one1?.headcount ?? (steps.length ? '' : '—')}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums bg-slate-50">{one1 ? f1(one1.std_sec) : ''}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums font-medium bg-slate-50">{logMan != null ? f1(logMan) : '—'}</td>
                      <td className={`px-2 py-1.5 text-right tabular-nums bg-indigo-50/60 border-l-2 border-white ${hcChanged ? 'text-amber-700 font-semibold' : ''}`}>{ourN ?? ''}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums bg-indigo-50/60">{ourSec != null ? f1(ourSec) : ''}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums font-medium bg-indigo-50/60">{ourMan != null ? f1(ourMan) : ''}</td>
                      <td className={`px-2 py-1.5 text-right tabular-nums ${diff != null && Math.abs(diff) > 0.15 ? 'text-red-600 font-semibold' : ''}`}>{diff != null ? pct(diff) : ''}{hcChanged && <div className="text-[11px] text-amber-700 font-medium whitespace-nowrap">인원 {one1.headcount} → {ourN}인</div>}</td>
                      <td className="px-2 py-1.5">{st ? <><Pill s={st.version?.status ?? '측정'} />{st.st_code !== p.proc_code && <div className="text-[11px] text-gray-500 whitespace-nowrap" title="재공 묶음의 대표 재공 ST를 같이 써요">묶음 {st.st_code}</div>}</> : p.no_st ? <span className="text-xs text-gray-400 whitespace-nowrap">설비 공정 · ST 대상 아님</span> : <span className="text-xs text-red-600 font-medium whitespace-nowrap">ST 없음{target ? ` · ${target}` : ''}</span>}</td>
                      <td className="px-2 py-1.5 text-xs text-gray-500">{nrec ? `${nrec}건` : ''}</td>
                      <td className="px-2 py-1.5 text-right">{st
                        ? <button onClick={() => onEdit(st.st_code)} className="text-xs border border-gray-300 rounded px-2 py-0.5">열기</button>
                        : p.no_st ? null : <button onClick={() => setReg({ p, target, erp: { n: one1?.headcount ?? null, sec: one1?.std_sec ?? null, man: logMan ?? erpMan } })}className="text-xs border border-gray-300 rounded px-2 py-0.5 whitespace-nowrap">{target ? `${target} ST 등록` : 'ST 등록'}</button>}</td>
                    </tr>
                    {allSteps.length > 1 && allSteps.map((s: any) => (
                      <tr key={s.equip} className={`text-xs ${target && s.excluded ? 'text-gray-300' : 'text-gray-500'}`}>
                        <td></td>
                        <td className="px-2 py-1">└ {s.step_name ?? ''} · {s.equip}{target && (s.excluded ? <span className="ml-1">(설비 · ST 대상 아님)</span> : <span className="ml-1 text-indigo-600 font-medium">← ST 대상</span>)}</td>
                        <td></td>
                        <td className="px-2 py-1 text-right tabular-nums bg-slate-50 border-l-2 border-white">{s.headcount ?? ''}</td>
                        <td className="px-2 py-1 text-right tabular-nums bg-slate-50">{f1(s.std_sec)}</td>
                        <td className="px-2 py-1 text-right tabular-nums bg-slate-50">{f1((s.headcount ?? 1) * s.std_sec)}</td>
                        <td colSpan={3} className="bg-indigo-50/60 border-l-2 border-white"></td>
                        <td colSpan={4}></td>
                      </tr>))}
                  </Fragment>)
                })}
              </tbody>
            </table>
          </div>)}
      </section>

      <section>
        <h3 className="font-semibold text-sm mb-2">③ 분석 내용 <span className="text-xs text-gray-400 font-normal">— 라인레코더 로트 마감 기록 (이 단품 + 위 공정 코드)</span></h3>
        <Records records={records} />
      </section>
      {reg && (() => {
        const recs = recsOf(reg.p)
        return <StPrompt title={reg.p.proc_name} kind="공정" target={reg.target} erp={reg.erp}
          rec={recs.length ? { n: recs.length, avg: recs.reduce((s, r) => s + (r.st_seconds ?? 0), 0) / recs.length } : null}
          onOk={v => newProcSt(reg.p, v)} onCancel={() => setReg(null)} />
      })()}
    </div>
  )
}

// ST 등록 입력 창: ERP 기준(인원·ST·공수)을 빨간색으로 보여 주고 ST(초)를 받음
export function StPrompt({ title, sub, kind, target, erp, rec, onOk, onCancel }: {
  title: string; sub?: string; kind: '가공' | '공정'; target?: string | null
  erp: { n: number | null; sec: number | null; man: number | null }; rec?: { n: number; avg: number } | null
  onOk: (sec: number) => void; onCancel: () => void
}) {
  const [v, setV] = useState(rec ? rec.avg.toFixed(1) : '')
  const ok = Number(v) > 0
  const has = erp.n != null || erp.sec != null || erp.man != null
  return (
    <div className="fixed inset-0 bg-black/30 z-50 flex items-center justify-center" onClick={onCancel}>
      <form onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); if (ok) onOk(Number(v)) }} className="bg-white rounded-xl shadow-xl p-5 w-[440px] space-y-3">
        <div>
          <div className="font-semibold">{title}</div>
          {sub && <div className="text-xs text-gray-500">{sub}</div>}
          {target && <div className="text-xs text-indigo-600 font-medium mt-0.5">ST 대상 공정: {target} — 도장·쇼트 등 설비 공정은 빼고 이 공정의 작업만</div>}
        </div>
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2">
          <div className="text-xs text-red-500 mb-1">ERP 기준 (생산일지 · 가공단가)</div>
          {has ? (
            <div className="grid grid-cols-3 gap-2 text-center">
              {[['인원', erp.n != null ? `${erp.n}명` : '—'], ['ST (1개)', erp.sec != null ? `${f1(erp.sec)}초` : '—'], ['공수 (인·초)', erp.man != null ? f1(erp.man) : '—']].map(([k, x]) => (
                <div key={k}><div className="text-[11px] text-red-400">{k}</div><div className="text-lg font-bold text-red-600 tabular-nums">{x}</div></div>))}
            </div>) : <div className="text-sm text-red-600">ERP 기준값이 없어요</div>}
        </div>
        {rec && <div className="text-xs text-gray-600">라인레코더 기록 {rec.n}건 평균 <b>{f1(rec.avg)}초</b> (기본값으로 넣어 둠)</div>}
        <label className="block">
          <span className="text-sm">{kind} ST <span className="text-xs text-gray-500">(초, 1개 기준)</span></span>
          <input autoFocus type="number" step="0.1" min="0" value={v} onChange={e => setV(e.target.value)} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-lg tabular-nums" />
        </label>
        <p className="text-xs text-gray-500">요소작업·인원별 편성은 등록 후 '열기'에서 해요.</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="px-4 py-1.5 text-sm border border-gray-300 rounded-lg">취소</button>
          <button disabled={!ok} className={`px-4 py-1.5 text-sm text-white rounded-lg ${ok ? 'bg-indigo-500' : 'bg-gray-300'}`}>등록</button>
        </div>
      </form>
    </div>)
}

export function Records({ records }: { records: Rec[] }) {
  if (!records.length) return <p className="text-sm text-gray-400">라인레코더 기록이 없어요.</p>
  return (
    <div className="overflow-x-auto max-h-[360px] overflow-y-auto">
      <table className="w-full text-sm">
        <thead className="text-xs text-gray-500 bg-gray-50 sticky top-0"><tr>{['일자', '품목코드', '품명', '라인·설비', 'ST(초)', '수량', '메모', '영상'].map(h => <th key={h} className="px-2 py-1.5 text-left font-medium whitespace-nowrap">{h}{h.startsWith('난이도') && <DiffHelp />}</th>)}</tr></thead>
        <tbody>
          {records.map(r => (
            <tr key={r.id} className="border-t border-gray-100 align-top">
              <td className="px-2 py-1.5 whitespace-nowrap">{dt(r.recorded_at)}</td>
              <td className="px-2 py-1.5 font-mono text-xs">{r.item_code}</td>
              <td className="px-2 py-1.5">{r.item_name}</td>
              <td className="px-2 py-1.5 text-xs whitespace-nowrap">{r.production_line}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{r.st_seconds != null ? f1(r.st_seconds) : ''}</td>
              <td className="px-2 py-1.5 text-right">{r.input_qty ?? ''}</td>
              <td className="px-2 py-1.5 text-xs text-gray-600 max-w-md">{r.memo}</td>
              <td className="px-2 py-1.5 text-xs">{parseVideos(r.video_url).map((v, i) => <a key={i} href={v.url} target="_blank" rel="noopener noreferrer" className="block text-blue-700 hover:underline whitespace-nowrap">▶ {v.desc || '영상'}</a>)}</td>
            </tr>))}
        </tbody>
      </table>
    </div>
  )
}

// ───────────────────────── 편집 (인원별 편성 · 요소작업 · 설정) ─────────────────────────
export function Editor({ code, onClose }: { code: string; onClose: () => void }) {
  const [d, setD] = useState<any>(null)
  const [tab, setTabRaw] = useState<'bal' | 'els' | 'ai' | 'set' | 'rec'>('bal')
  const [dirty, setDirty] = useState(false)   // 편성·요소작업·설정에 저장 안 한 변경이 있으면 닫거나 탭을 옮길 때 묻는다
  const leave = () => !dirty || confirm('저장하지 않은 변경이 있어요. 버리고 넘어갈까요?')
  const setTab = (t: typeof tab) => { if (t !== tab && leave()) { setDirty(false); setTabRaw(t) } }
  const close = () => { if (leave()) onClose() }
  async function load() { setD(await api(`/api/st/${encodeURIComponent(code)}`)) }
  useEffect(() => { load() }, [code])
  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex justify-end" onClick={close}>
      <div className="bg-gray-50 w-full max-w-6xl h-full overflow-y-auto shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="bg-white border-b px-5 py-3 flex items-center gap-3 sticky top-0 z-10">
          <b className="text-base">{d?.st?.name ?? code}</b>
          <span className="text-xs font-mono text-gray-400">{code}</span>
          {d?.st?.version && <Pill s={d.st.version.status}>{d.st.version.status} v{d.st.version.version_no}</Pill>}
          {dirty && <span className="text-xs text-amber-700">● 저장 안 된 변경</span>}
          <button onClick={close} className="ml-auto text-sm text-gray-500 hover:text-gray-900">닫기 ✕</button>
        </div>
        <div className="px-5 pt-3 flex gap-1 text-sm flex-wrap">
          {([['bal', '인원별 편성'], ['els', '요소작업 (세분화·수정)'], ['ai', 'AI 영상 분석'], ['set', '단품 묶음·설정'], ['rec', '기록·이력']] as const).map(([k, l]) =>
            <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-lg ${tab === k ? 'bg-indigo-500 text-white' : 'text-gray-600 hover:bg-gray-200'}`}>{l}</button>)}
        </div>
        <div className="p-5">
          {!d ? <p className="text-sm text-gray-400">불러오는 중…</p> : !d.ok ? (d.needsMigration ? <Setup onDone={load} /> : <p className="text-sm text-red-500">{d.error ?? '불러오지 못했어요'}</p>) : (
            tab === 'bal' ? <Balancer st={d.st} onSaved={load} onDirty={setDirty} />
              : tab === 'els' ? <ElementsEditor key={d.st.version?.version_id} st={d.st} onDirty={setDirty} onSaved={() => { load(); setDirty(false); setTabRaw('bal') }} />
                : tab === 'ai' ? <AiTab st={d.st} onApplied={load} />
                : tab === 'set' ? <Settings st={d.st} lotHint={d.lotHint} onSaved={load} onDirty={setDirty} />
                  : <div className="space-y-4"><Records records={d.records} />
                    <table className="w-full text-sm bg-white rounded-lg"><tbody>{d.versions.map((v: any) => (
                      <tr key={v.version_no} className="border-t border-gray-100"><td className="px-2 py-1.5">v{v.version_no}</td><td className="px-2 py-1.5"><Pill s={v.status} /></td>
                        <td className="px-2 py-1.5 text-xs">{dt(v.created_at)}</td><td className="px-2 py-1.5 text-xs">{v.reason}</td><td className="px-2 py-1.5 text-xs text-gray-500"><Evidence method={v.method} source={v.source} /></td></tr>))}</tbody></table></div>
          )}
        </div>
      </div>
    </div>
  )
}

/** 인원별 편성: 인원 고르기 → 자동 편성 → 요소작업을 작업자 사이로 옮기며 수정 → 초안 저장 / 확정 */
function Balancer({ st, onSaved, onDirty }: { st: St; onSaved: () => void; onDirty: (d: boolean) => void }) {
  const els = st.elements
  const k = 1 + (st.allowance_pct || 0) / 100
  const auto = (m: number) => { const g = balance(els.map(cyc), m); const a = Array(els.length).fill(1); g.forEach(([s, t], i) => { for (let j = s; j < t; j++) a[j] = i + 1 }); return a }
  // 요소작업 탭의 작업자(WP) 번호: 같은 번호 = 같은 사람. 번호 종류 수가 기본 인원
  const wps = Array.from(new Set(els.map(e => e.wp_no ?? 1))).sort((a, b) => a - b)
  const byWp = () => els.map(e => wps.indexOf(e.wp_no ?? 1) + 1)
  const pickInit = (m: number) => { const s = st.balances.find(b => b.headcount === m); return s && s.assign.length === els.length ? s.assign : m === wps.length ? byWp() : auto(m) }
  const [n, setN] = useState(() => st.balances.find(b => b.status === '확정')?.headcount ?? (st.crew?.length ? crewCycle(els.map(e => ({ sec: cyc(e), wp: e.wp_no })), st.crew).n : wps.length))
  const [assign, setAssign] = useState<number[]>(() => pickInit(n))
  const [note, setNote] = useState(() => st.balances.find(b => b.headcount === n)?.note ?? '')
  const [msg, setMsg] = useState('')
  useEffect(() => { setAssign(pickInit(n)); setNote(st.balances.find(b => b.headcount === n)?.note ?? ''); setMsg('') }, [n, st])
  const isDirty = JSON.stringify(assign) !== JSON.stringify(pickInit(n)) || note !== (st.balances.find(b => b.headcount === n)?.note ?? '')
  useEffect(() => { onDirty(isDirty) }, [isDirty])
  useEffect(() => () => onDirty(false), [])
  if (!els.length) return <p className="text-sm text-gray-400">요소작업이 없어요. '요소작업' 탭에서 먼저 넣어 주세요.</p>
  const saved = st.balances.find(b => b.headcount === n)
  const nn = Math.min(n, els.length)
  const load = Array(nn).fill(0); assign.forEach((a, i) => { if (a <= nn) load[a - 1] += cyc(els[i]) })
  const ct = Math.max(...load), w = W(els)
  const move = (i: number, dir: number) => setAssign(a => a.map((x, j) => j === i ? Math.min(nn, Math.max(1, x + dir)) : x))
  async function save(status: '초안' | '확정') {
    setMsg('저장 중…')
    const r = await api(`/api/st/${encodeURIComponent(st.st_code)}/balance`, 'PUT', { headcount: nn, assign, status, note })
    setMsg(r.ok ? `${nn}인 편성 ${status} 저장 (C/T ${f1(r.cycle_sec)}초)` : r.error); if (r.ok) onSaved()
  }
  async function del() {
    if (!confirm(`${nn}인 편성안을 지울까요?`)) return
    await api(`/api/st/${encodeURIComponent(st.st_code)}/balance?headcount=${nn}`, 'DELETE'); onSaved()
  }
  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl p-4 shadow-sm">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-medium">인원</span>
          {Array.from({ length: Math.min(8, els.length) }, (_, i) => i + 1).map(m => {
            const b = st.balances.find(x => x.headcount === m)
            return <button key={m} onClick={() => setN(m)} className={`text-sm rounded-lg px-3 py-1.5 border ${nn === m ? 'bg-indigo-500 text-white border-indigo-500' : 'border-gray-200'}`}>
              {m}인{b ? (b.status === '확정' ? ' ✔' : ' ·') : ''}</button>
          })}
          <span className="text-xs text-gray-400 ml-1">✔ 확정 · 초안</span>
          {nn === wps.length && wps.length > 1 && <button onClick={() => setAssign(byWp())} className="ml-auto text-sm border border-gray-300 rounded-lg px-3 py-1.5">작업자(WP) 번호대로</button>}
          <button onClick={() => setAssign(auto(nn))} className={`${nn === wps.length && wps.length > 1 ? '' : 'ml-auto '}text-sm border border-gray-300 rounded-lg px-3 py-1.5`}>자동 편성 (시간 균등)</button>
        </div>
        {els.length === 1 && <p className="text-xs text-amber-700 mt-2">요소작업이 1개뿐이라 1인만 가능해요. 다인원 편성은 '요소작업' 탭에서 작업을 세분화한 뒤 해요.</p>}
        <p className="text-xs text-gray-400 mt-2">처음 보이는 인원·편성은 '요소작업' 탭의 작업자(WP) 번호 기준이에요 (지금 {wps.length}명). 요소작업을 추가해도 작업자(WP) 번호가 같으면 인원은 늘지 않아요.</p>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mt-3 text-sm">
          {[['정미 C/T', `${f1(ct)}초`], [`표준 C/T (여유율 ${st.allowance_pct || 0}%)`, `${f1(ct * k)}초`], ['시간당 (표준)', ct ? `${f1(3600 / (ct * k))}개` : '—'], [prepPer(st) ? `개당 공수 (표준 + 로트 ${f1(prepPer(st))})` : '개당 공수 (표준)', `${f1(ct * nn * k + prepPer(st))}초`], ['L/B 효율', ct ? `${(w / (ct * nn) * 100).toFixed(1)}%` : '—']].map(([l, v]) =>
            <div key={l} className="bg-gray-50 rounded-lg px-3 py-2"><div className="text-xs text-gray-500">{l}</div><div className="font-semibold tabular-nums">{v}</div></div>)}
        </div>
      </div>
      {nn > 1 && <LobChart els={els} assign={assign} load={load} ct={ct} avg={w / nn} />}
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${Math.min(nn, 4)}, minmax(0,1fr))` }}>
        {Array.from({ length: nn }, (_, s) => (
          <div key={s} className={`bg-white rounded-xl p-3 shadow-sm border-2 ${load[s] === ct ? 'border-red-300' : 'border-transparent'}`}>
            <div className="flex justify-between text-sm font-semibold mb-1"><span>{s + 1}번 작업자</span><span className="tabular-nums">{f1(load[s])}초</span></div>
            <div className="h-1.5 bg-gray-100 rounded mb-2"><div className={`h-1.5 rounded ${load[s] === ct ? 'bg-red-400' : 'bg-blue-400'}`} style={{ width: `${ct ? load[s] / ct * 100 : 0}%` }} /></div>
            <ul className="text-xs space-y-0.5">
              {els.map((e, i) => assign[i] !== s + 1 ? null : (
                <li key={i} className="flex items-center gap-1">
                  <button disabled={s === 0} onClick={() => move(i, -1)} className="text-gray-400 hover:text-gray-900 disabled:opacity-20" title="앞 작업자로">◀</button>
                  <span className="flex-1 min-w-0"><span className="text-gray-400">{i + 1}.</span> {e.element_name}</span>
                  <span className="tabular-nums text-gray-500">{e.lot ? <span className="text-amber-700" title="로트 작업 — C/T에서 빼고 개당 공수에 ÷ 로트 수량으로 더함">로트 {f1(e.sec)}</span> : f1(e.sec)}</span>
                  <button disabled={s === nn - 1} onClick={() => move(i, 1)} className="text-gray-400 hover:text-gray-900 disabled:opacity-20" title="뒤 작업자로">▶</button>
                </li>))}
            </ul>
          </div>))}
      </div>
      <div className="bg-white rounded-xl p-4 shadow-sm flex gap-2 items-center flex-wrap">
        <input value={note} onChange={e => setNote(e.target.value)} placeholder="메모 (예: 지원생산 시 2명, 등판서브 분리)" className="flex-1 min-w-[240px] border border-gray-200 rounded-lg px-3 py-2 text-sm" />
        <button onClick={() => save('초안')} className="border border-gray-300 rounded-lg px-4 py-2 text-sm">초안 저장</button>
        <button onClick={() => save('확정')} className="bg-green-700 text-white rounded-lg px-4 py-2 text-sm">{nn}인 편성 확정</button>
        {saved && <button onClick={del} className="text-sm text-gray-400 hover:text-red-600">삭제</button>}
        {msg && <span className="text-sm text-gray-600 w-full">{msg}</span>}
      </div>
    </div>
  )
}

const VC: Record<string, { label: string; color: string }> = {
  VA: { label: 'VA 가치 작업', color: '#16a34a' }, BVA: { label: 'BVA 필수 부수', color: '#2563eb' },
  NVA: { label: 'NVA 낭비', color: '#ef4444' }, '': { label: '분류 없음', color: '#9ca3af' },
}
/** LOB(Line of Balance): 작업자별 작업시간 막대 — 요소작업을 VA/BVA/NVA 색으로 쌓고, C/T(가장 바쁜 사람)·평균선과 대기시간을 보여 줌 */
function LobChart({ els, assign, load, ct, avg }: { els: El[]; assign: number[]; load: number[]; ct: number; avg: number }) {
  if (!ct) return null
  const H = 200, top = ct * 1.08
  const y = (v: number) => H - v / top * H
  const used = Array.from(new Set(els.map(e => VC[e.value_class ?? ''] ? (e.value_class ?? '') : '')))
  const order = ['VA', 'BVA', 'NVA', ''].filter(c => used.includes(c))
  const max = load.indexOf(ct), min = load.indexOf(Math.min(...load))
  return (
    <div className="bg-white rounded-xl p-4 shadow-sm">
      <div className="flex items-baseline gap-3 flex-wrap mb-1">
        <h4 className="font-semibold text-sm">작업자별 LOB</h4>
        <span className="text-xs text-gray-500">가장 바쁜 {max + 1}번 {f1(ct)}초 · 가장 여유 있는 {min + 1}번 {f1(load[min])}초 · 차이 {f1(ct - load[min])}초</span>
        <div className="ml-auto flex gap-3 text-xs text-gray-600">
          {order.map(c => <span key={c} className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: VC[c].color }} />{VC[c].label}</span>)}
          <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 rounded-sm border border-dashed border-gray-400" />대기</span>
        </div>
      </div>
      <div className="relative mt-5 ml-10" style={{ height: H }}>
        {[['C/T', ct, 'border-red-400', 'text-red-600'], ['평균', avg, 'border-gray-400', 'text-gray-500']].map(([l, v, b, t]) => (
          <div key={l as string} className={`absolute left-0 right-0 border-t border-dashed ${b} pointer-events-none z-10`} style={{ top: y(v as number) }}>
            <span className={`absolute -left-10 -translate-y-1/2 text-[11px] tabular-nums ${t}`}>{l} {f1(v as number)}</span>
          </div>))}
        <div className="absolute inset-0 flex items-end justify-around gap-3 border-b border-gray-200">
          {load.map((L, s) => (
            <div key={s} className="flex-1 max-w-[72px] h-full flex flex-col justify-end items-stretch relative">
              <div className="absolute left-0 right-0 text-[11px] text-center tabular-nums text-gray-700 font-medium bg-white/80" style={{ bottom: L / top * H + 2 }}>{f1(L)}</div>
              {ct - L > 0.05 && <div className="border border-dashed border-gray-300 rounded-t" style={{ height: (ct - L) / top * H }} title={`${s + 1}번 대기 ${f1(ct - L)}초`} />}
              <div className="flex flex-col-reverse gap-[2px]">
                {els.map((e, i) => assign[i] !== s + 1 || !cyc(e) ? null : (
                  <div key={i} className="w-full first:rounded-b-none last:rounded-t" style={{ height: Math.max(1, e.sec / top * H - 2), background: (VC[e.value_class ?? ''] ?? VC['']).color }}
                    title={`${i + 1}. ${e.element_name} — ${f1(e.sec)}초${e.value_class ? ` (${e.value_class})` : ''}`} />))}
              </div>
            </div>))}
        </div>
      </div>
      <div className="flex justify-around gap-3 ml-10 mt-1">
        {load.map((L, s) => <div key={s} className="flex-1 max-w-[72px] text-center text-xs"><div className={s === max ? 'text-red-600 font-semibold' : 'text-gray-700'}>{s + 1}번</div>{ct - L > 0.05 && <div className="text-[11px] text-gray-400 tabular-nums">대기 {f1(ct - L)}</div>}</div>)}
      </div>
      <p className="text-[11px] text-gray-400 mt-2">막대에 마우스를 올리면 요소작업 이름·시간이 보여요. 아래 카드에서 ◀ ▶로 요소작업을 옮기면 막대가 바로 바뀌어요.</p>
    </div>)
}

/** 버전 근거: 측정 방법 + 링크(영상·서류)는 눌러서 열고, 나머지 글은 그대로 */
function Evidence({ method, source }: { method: string | null; source: string | null }) {
  return (
    <div className="space-y-0.5">
      {method && <div>{method}</div>}
      {(source ?? '').split(/\r?\n/).filter(s => s.trim()).map((line, i) => (
        <div key={i} className="break-all">{line.split(/(https?:\/\/\S+)/).map((part, j) => /^https?:\/\//.test(part)
          ? <a key={j} href={part} target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">{/youtu\.?be/.test(part) ? '▶ 영상' : '🔗 링크'}</a>
          : <span key={j}>{part}</span>)}</div>))}
    </div>)
}

/** 요소작업 세분화·수정: 줄 추가·나누기·삭제·순서 바꾸기, 측정 회차 빼기 → 저장하면 새 버전 */
function ElementsEditor({ st, onSaved, onDirty }: { st: St; onSaved: () => void; onDirty: (d: boolean) => void }) {
  const init = () => st.elements.map(e => ({ ...e, meas: [...(e.meas ?? [e.sec])], meas_excluded: [...(e.meas_excluded ?? [])] }))
  const [rows, setRows] = useState<El[]>(init)
  const [reason, setReason] = useState(''); const [status, setStatus] = useState(st.version?.status ?? '측정'); const [msg, setMsg] = useState('')
  const [method, setMethod] = useState('스톱워치 직접 측정'); const [source, setSource] = useState('')
  const vid = ytId(st.version?.source ?? '')   // 이 버전 측정 근거 영상 — 요소작업 구간(clip)을 앱 안에서 그 구간만 재생
  const [clipPlay, setClipPlay] = useState<{ i: number; s: number; e: number; n: number } | null>(null)
  const isDirty = JSON.stringify(rows) !== JSON.stringify(init()) || reason.trim() !== '' || source.trim() !== ''
  useEffect(() => { onDirty(isDirty) }, [isDirty])
  useEffect(() => () => onDirty(false), [])
  const upd = (i: number, p: Partial<El>) => setRows(r => r.map((x, j) => j === i ? { ...x, ...p } : x))
  const toggle = (i: number, m: number) => setRows(r => r.map((x, j) => {
    if (j !== i) return x
    const ex = x.meas.map((_, k) => k === m ? !x.meas_excluded[k] : !!x.meas_excluded[k])
    const used = x.meas.filter((_, k) => !ex[k])
    return { ...x, meas_excluded: ex, sec: used.length ? Math.round(used.reduce((a, b) => a + b, 0) / used.length * 10) / 10 : x.sec }
  }))
  const split = (i: number) => setRows(r => {
    const x = r[i]; const h = Math.round(x.sec / 2 * 10) / 10; const h2 = Math.round((x.sec - h) * 10) / 10
    return [...r.slice(0, i), { ...x, sec: h, meas: [h], meas_excluded: [false], element_name: x.element_name + ' (1)' }, { ...x, sec: h2, meas: [h2], meas_excluded: [false], element_name: x.element_name + ' (2)' }, ...r.slice(i + 1)]
  })
  const swap = (i: number, j: number) => setRows(r => { if (j < 0 || j >= r.length) return r; const c = [...r]; [c[i], c[j]] = [c[j], c[i]]; return c })
  const moveTo = (i: number, j: number) => setRows(r => { const c = [...r]; const [x] = c.splice(i, 1); c.splice(j, 0, x); return c })
  async function save() {
    if (!reason.trim()) { setMsg('바꾼 이유를 적어 주세요 (예: 등판 볼트 체결 세분화, 지그 도입)'); return }
    setMsg('저장 중…')
    const r = await api(`/api/st/${encodeURIComponent(st.st_code)}/elements`, 'PUT', { reason, status, method, source: source.trim() || null, elements: rows })
    setMsg(r.ok ? `v${r.version_no} 저장됨` : r.error); if (r.ok) onSaved()
  }
  return (
    <div className="space-y-3">
      {clipPlay && vid && (
        <div className="fixed right-6 bottom-6 z-50 w-[480px] bg-white rounded-xl shadow-2xl border border-gray-200 overflow-hidden">
          <div className="flex items-center gap-2 px-3 py-2 text-xs">
            <b className="truncate">{clipPlay.i + 1}. {rows[clipPlay.i]?.element_name}</b>
            <span className="text-gray-500 tabular-nums whitespace-nowrap">{mmss(clipPlay.s)}~{mmss(clipPlay.e)}</span>
            <button onClick={() => setClipPlay({ ...clipPlay, n: Date.now() })} className="ml-auto text-indigo-600 whitespace-nowrap">다시 재생</button>
            <a href={`https://www.youtube.com/watch?v=${vid}&t=${Math.floor(clipPlay.s)}s`} target="_blank" rel="noopener noreferrer" className="text-gray-500 whitespace-nowrap">YouTube ↗</a>
            <button onClick={() => setClipPlay(null)} className="text-gray-400 hover:text-gray-800">✕</button>
          </div>
          <div className="aspect-video bg-black">
            <iframe key={clipPlay.n} className="w-full h-full" src={`https://www.youtube.com/embed/${vid}?start=${Math.max(0, Math.floor(clipPlay.s))}&end=${Math.ceil(clipPlay.e)}&autoplay=1`} allow="autoplay; encrypted-media" allowFullScreen title="요소작업 영상 구간" />
          </div>
          <div className="px-3 py-1.5 text-[11px] text-gray-400">구간이 끝나면 멈춰요 · 다른 구간을 누르면 바로 바뀌어요</div>
        </div>)}
      <p className="text-xs text-gray-500">작업자(WP): 같은 번호의 요소작업은 같은 사람이 해요 (1 = 1번 작업자). 새 요소작업은 바로 위 줄의 번호를 이어받아서 인원이 늘지 않아요. 세분화: '나누기'로 한 작업을 둘로 쪼개고 이름·시간을 고쳐요. 순서: 맨 앞 번호를 고르면 그 자리로 옮겨요 (새로 추가한 요소작업을 맨 위로 올릴 때 1). 로트: 로트마다 한 번 하는 작업(철물 준비·대포장 개봉 등)은 체크하면 C/T에서 빠지고 개당 공수에 시간 ÷ 로트 수량으로 더해져요. 측정값을 누르면 그 회차를 빼고 평균을 다시 내요(이상 회차 제외). 저장하면 새 버전이 되고, 확정했던 인원별 편성은 '요소작업 바뀜 — 다시 확정'으로 표시돼요 (오늘 현황에도 떠요).</p>
      <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-gray-500 bg-gray-50"><tr>{['순서', '작업자(WP)', '구간명', '요소작업', '영상 구간', '측정값 (누르면 제외)', '정미(초)', '로트', '난이도 H·방·A·Hd·치 (1~5)', ''].map(h => <th key={h} className="px-2 py-1.5 text-left font-medium whitespace-nowrap">{h}{h.startsWith('난이도') && <DiffHelp />}</th>)}</tr></thead>
          <tbody>
            {rows.map((e, i) => (
              <tr key={i} className="border-t border-gray-100">
                <td className="px-1 py-1"><select value={i} onChange={ev => moveTo(i, Number(ev.target.value))} title="순서 — 고르면 그 자리로 옮겨요 (1 = 맨 위)"
                  className="border border-gray-200 rounded px-0.5 py-0.5 text-gray-600 tabular-nums">{rows.map((_, k) => <option key={k} value={k}>{k + 1}</option>)}</select></td>
                <td className="px-1 py-1"><input value={e.wp_no ?? ''} onChange={ev => upd(i, { wp_no: ev.target.value === '' ? null : Number(ev.target.value) })} className="w-10 border border-gray-200 rounded px-1 py-0.5 text-center" /></td>
                <td className="px-1 py-1"><input value={e.wp_name ?? ''} onChange={ev => upd(i, { wp_name: ev.target.value })} className="w-28 border border-gray-200 rounded px-1 py-0.5" /></td>
                <td className="px-1 py-1"><input value={e.element_name} onChange={ev => upd(i, { element_name: ev.target.value })} className="w-full min-w-[220px] border border-gray-200 rounded px-1 py-0.5" /></td>
                <td className="px-2 py-1 text-xs whitespace-nowrap tabular-nums">{e.clip?.length === 2
                  ? vid ? <button onClick={() => setClipPlay({ i, s: e.clip![0], e: e.clip![1], n: Date.now() })} className={`hover:underline ${clipPlay?.i === i ? 'text-indigo-800 font-semibold' : 'text-indigo-600'}`} title="이 구간만 재생">▶ {mmss(e.clip[0])}~{mmss(e.clip[1])}</button>
                    : <span className="text-gray-500">{mmss(e.clip[0])}~{mmss(e.clip[1])}</span>
                  : <span className="text-gray-300">—</span>}</td>
                <td className="px-2 py-1 text-xs whitespace-nowrap">{e.meas.map((m, k) => <button key={k} onClick={() => toggle(i, k)} className={`mr-1 px-1 rounded ${e.meas_excluded[k] ? 'line-through text-gray-300' : 'hover:bg-gray-100'}`}>{f1(m)}</button>)}</td>
                <td className="px-1 py-1"><input type="number" step="0.1" min={0} value={e.sec} onChange={ev => upd(i, { sec: Number(ev.target.value), meas: [Number(ev.target.value)], meas_excluded: [false] })} className="w-20 border border-gray-200 rounded px-1 py-0.5 text-right" /></td>
                <td className="px-2 py-1 text-center"><input type="checkbox" checked={!!e.lot} onChange={ev => upd(i, { lot: ev.target.checked })} title="로트마다 한 번 하는 작업 (예: 철물 준비·대포장 개봉) — C/T에서 빼고 개당 공수에 ÷ 로트 수량으로 더해요" /></td>
                <td className="px-1 py-1 whitespace-nowrap" title={diffTip(e.diff ?? [0, 0, 0, 0, 0], e.diff_note)}>
                  {DIFF.map((x, k) => { const v = e.diff?.[k] ?? 0; return (
                    <select key={k} value={v} onChange={ev => upd(i, { diff: DIFF.map((_, j) => j === k ? Number(ev.target.value) : e.diff?.[j] ?? 0) })} title={x.k}
                      className={`w-8 border rounded text-xs text-center appearance-none ${v >= 4 ? 'border-red-300 bg-red-50 text-red-700' : 'border-gray-200'}`}>
                      <option value={0}>·</option>{x.lv.map((l, n) => <option key={n} value={n + 1} title={l}>{n + 1}</option>)}</select>) })}
                  {diffAvg(e.diff) != null && <span className="ml-1 text-xs font-semibold tabular-nums">{diffAvg(e.diff)!.toFixed(1)}</span>}
                </td>
                <td className="px-1 py-1 whitespace-nowrap text-xs">
                  <button onClick={() => swap(i, i - 1)} className="px-1 text-gray-400 hover:text-gray-900">↑</button>
                  <button onClick={() => swap(i, i + 1)} className="px-1 text-gray-400 hover:text-gray-900">↓</button>
                  <button onClick={() => split(i)} className="px-1 text-blue-700">나누기</button>
                  <button onClick={() => setRows(r => r.filter((_, j) => j !== i))} className="px-1 text-gray-400 hover:text-red-600">삭제</button>
                </td>
              </tr>))}
          </tbody>
        </table>
        <div className="p-2 flex justify-between items-center text-sm">
          <button onClick={() => setRows(r => [...r, { wp_no: r[r.length - 1]?.wp_no ?? 1, wp_name: r[r.length - 1]?.wp_name ?? null, element_name: '새 요소작업', sec: 0, meas: [0], meas_excluded: [false], waste: null }])} className="border border-dashed border-gray-300 rounded-lg px-3 py-1 text-gray-600">+ 요소작업 추가</button>
          <span className="tabular-nums">{(() => { const a = rows.map(e => diffAvg(e.diff)).filter((x): x is number => x != null); return a.length ? <span className="mr-3 text-gray-600" title="요소작업별 난이도 평균의 평균 · 평균 3 이상 = 어려운 요소작업">난이도 평균 <b>{(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1)}</b> · 어려운 요소 <b className="text-red-700">{a.filter(x => x >= 3).length}</b>개</span> : null })()}정미 합계 W <b>{f1(W(rows))}초</b> (기존 {f1(W(st.elements))}초){lotSum(rows) > 0 && <> · 로트 작업 <b className="text-amber-700">{f1(lotSum(rows))}초</b> ÷ {st.lot_qty || 1}개 = 개당 {f1(lotSum(rows) / (st.lot_qty || 1))}초{!st.lot_qty && <span className="text-red-600"> (로트 수량은 [단품 묶음·설정]에서)</span>}</>}</span>
        </div>
      </div>
      <div className="bg-white rounded-xl p-4 shadow-sm flex gap-2 items-center flex-wrap">
        <div className="w-full flex gap-2 flex-wrap items-start">
          <select value={method} onChange={e => setMethod(e.target.value)} className="border border-gray-200 rounded-lg px-2 py-2 text-sm" title="측정 방법">
            {['스톱워치 직접 측정', '영상 분석', '라인레코더 기록', 'MOST·표준자료', '추정', '기타'].map(s => <option key={s}>{s}</option>)}</select>
          <textarea value={source} onChange={e => setSource(e.target.value)} rows={2}
            placeholder={'측정 근거 — 유튜브 영상·근거 서류 링크, 측정일·측정자·회차 등 (줄마다 하나)\n예: https://youtu.be/… 26.12.09 2라인 5회 측정'}
            className="flex-1 min-w-[280px] border border-gray-200 rounded-lg px-3 py-2 text-sm" />
        </div>
        <input value={reason} onChange={e => setReason(e.target.value)} placeholder="바꾼 이유 (필수)" className="flex-1 min-w-[240px] border border-gray-200 rounded-lg px-3 py-2 text-sm" />
        <select value={status} onChange={e => setStatus(e.target.value)} className="border border-gray-200 rounded-lg px-2 py-2 text-sm">{['추정', '측정', '확정', '검증'].map(s => <option key={s}>{s}</option>)}</select>
        <button onClick={save} className="bg-indigo-500 text-white rounded-lg px-4 py-2 text-sm">새 버전으로 저장</button>
        {msg && <span className="text-sm text-gray-600">{msg}</span>}
      </div>
    </div>
  )
}

function Settings({ st, lotHint, onSaved, onDirty }: { st: St; lotHint?: { cnt: number; qty: number; avg: number; source: string } | null; onSaved: () => void; onDirty: (d: boolean) => void }) {
  const init = () => ({ name: st.name ?? '', product_codes: st.product_codes.join(', '), series: st.series.join(', '), line: st.line ?? '', video_url: st.video_url ?? '', allowance_pct: String(st.allowance_pct ?? 0), lot_qty: st.lot_qty != null ? String(st.lot_qty) : '', note: st.note ?? '' })
  const [f, setF] = useState(init)
  useEffect(() => { setF(init()) }, [st])   // 저장 후 다시 불러온 값으로 맞춤
  const isDirty = JSON.stringify(f) !== JSON.stringify(init())
  useEffect(() => { onDirty(isDirty) }, [isDirty])
  useEffect(() => () => onDirty(false), [])
  const [msg, setMsg] = useState('')
  async function save() {
    setMsg('저장 중…')
    const r = await api(`/api/st/${encodeURIComponent(st.st_code)}`, 'PATCH', { ...f, allowance_pct: Number(f.allowance_pct) })
    setMsg(r.ok ? '저장했어요' : r.error); if (r.ok) onSaved()
  }
  const inp = (k: keyof typeof f, label: string, ph = '', wide = false) => (
    <label className={`block ${wide ? 'md:col-span-2' : ''}`}><span className="text-xs text-gray-500">{label}</span>
      <input value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} placeholder={ph} className="mt-1 w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" /></label>)
  return (
    <div className="bg-white rounded-xl p-4 shadow-sm space-y-3">
      <div className="grid md:grid-cols-2 gap-3">
        {inp('name', '이름')}
        {inp('line', '조립라인·설비 (여유율은 라인별)')}
        {st.kind === '라인 조립' && inp('product_codes', '이 조립 ST를 쓰는 단품코드 (쉼표로 여러 개) — 같은 조립 작업이면 여기 묶어요', '예: CH5200, CH5200Z, CH5201', true)}
        {st.kind === '라인 조립' && <CandidatePicker st={st} value={f.product_codes} onChange={v => setF({ ...f, product_codes: v })} />}
        {st.kind === '라인 조립' && inp('series', '(보조) 시리즈로도 연결 — 단품코드 묶음에 없으면 시리즈표로 찾음', '예: Vesto')}
        {inp('allowance_pct', `${st.line ?? '라인'} 여유율 %`)}
        <div>{inp('lot_qty', '로트 수량 (개) — 요소작업에서 \'로트\'로 체크한 작업을 이 수량으로 나눠요', '예: 100')}
          {lotHint ? <p className="text-xs text-gray-600 mt-1">추천 <b>{Math.max(1, Math.round(lotHint.avg))}개</b> — {lotHint.source} 투입 {lotHint.cnt.toLocaleString()}건 · {Math.round(lotHint.qty).toLocaleString()}개 → 1회 평균 {f1(lotHint.avg)}개
            {String(Math.max(1, Math.round(lotHint.avg))) !== f.lot_qty && <button onClick={() => setF({ ...f, lot_qty: String(Math.max(1, Math.round(lotHint.avg))) })} className="ml-2 text-indigo-600 underline">넣기</button>}</p>
            : <p className="text-xs text-gray-400 mt-1">추천 없음 — 이 ST(묶인 {st.kind === '공정' ? '재공' : '단품'})의 생산일지 투입 이력이 없어요</p>}
          {lotSum(st.elements) > 0 && <p className="text-xs text-indigo-700 mt-1">로트 작업 {f1(lotSum(st.elements))}초 ÷ {Number(f.lot_qty) > 0 ? Number(f.lot_qty) : 1}개 = 개당 {f1(lotSum(st.elements) / (Number(f.lot_qty) > 0 ? Number(f.lot_qty) : 1))}초 → 개당 공수에 더해요</p>}</div>
        {inp('video_url', '대표 작업 영상 (유튜브)', 'https://youtu.be/…', true)}
        {inp('note', '메모', '', true)}
      </div>
      <div className="flex gap-2 items-center"><button onClick={save} className="bg-indigo-500 text-white rounded-lg px-4 py-2 text-sm">저장</button>{msg && <span className="text-sm text-gray-600">{msg}</span>}</div>
    </div>
  )
}

// ───────────────────────── 목록 · 데이터 ─────────────────────────
export function Manage({ ver, onEdit, onChanged }: { ver: number; onEdit: (c: string) => void; onChanged: () => void }) {
  const [open, setOpen] = useState<'' | 'list'>('')
  const [items, setItems] = useState<any[]>([])
  const [kind, setKind] = useState(''); const [line, setLine] = useState(''); const [stat, setStat] = useState(''); const [fix, setFix] = useState(''); const [q, setQ] = useState('')
  // 편성 확정 상태: 최신 버전에 확정 편성이 있으면 '확정', 확정했지만 요소작업이 바뀌었으면 '다시 확정', 그 밖은 '미확정'
  const fixOf = (it: any) => it.balances.some((b: any) => b.status === '확정' && !b.stale) ? '확정' : it.balances.some((b: any) => b.status === '확정') ? '다시 확정' : '미확정'
  useEffect(() => { if (open === 'list') api('/api/st').then(r => setItems(r.items ?? [])) }, [open, ver])
  const Q = q.trim().toUpperCase()
  const list = items.filter(it => (!kind || (it.kind === '공정' ? '공정' : '조립') === kind) && (!line || it.line === line) && (!stat || (it.status ?? '') === stat) && (!fix || fixOf(it) === fix)
    && (!Q || it.st_code.toUpperCase().includes(Q) || (it.name ?? '').toUpperCase().includes(Q) || it.product_codes.some((c: string) => c.includes(Q))))
  return (
    <div className="bg-white rounded-xl p-5 shadow-sm">
      <div className="flex gap-2">
        <button onClick={() => setOpen(open === 'list' ? '' : 'list')} className={`text-sm rounded-lg px-3 py-1.5 border ${open === 'list' ? 'bg-indigo-500 text-white' : 'border-gray-200'}`}>전체 ST 목록</button>
        <a href="/admin/data" className="text-sm rounded-lg px-3 py-1.5 border border-gray-200">데이터 올리기 · 쿼리 안내 →</a>
      </div>
      {open === 'list' && (
        <div className="overflow-x-auto mt-3 space-y-2">
          <div className="flex flex-wrap gap-x-3 gap-y-2 items-end">
            <Field label="구분"><SearchSelect value={kind} onChange={setKind} width={120} options={[{ value: '조립' }, { value: '공정' }]} /></Field>
            <Field label="라인 · 설비"><SearchSelect value={line} onChange={setLine} options={optsOf(items.map(i => i.line), lineGroup)} /></Field>
            <Field label="편성 확정"><SearchSelect value={fix} onChange={setFix} width={130} options={[{ value: '확정' }, { value: '다시 확정' }, { value: '미확정' }]} /></Field>
            <Field label="ST 버전 상태"><SearchSelect value={stat} onChange={setStat} width={130} options={optsOf(items.map(i => i.status))} /></Field>
            <Field label="ST 코드 · 이름 · 단품코드"><TextBox value={q} onChange={setQ} placeholder="예: T80, CH6600" width={220} /></Field>
            <span className="ml-auto text-sm text-gray-500 self-center">{list.length}개 · <span className="text-green-700">확정 {list.filter(i => fixOf(i) === '확정').length}</span> · <span className="text-amber-700">다시 확정 {list.filter(i => fixOf(i) === '다시 확정').length}</span> · 미확정 {list.filter(i => fixOf(i) === '미확정').length}</span>
          </div>
          <table className="w-full text-sm">
            <thead className="text-xs text-gray-500 bg-gray-50"><tr>{['구분', 'ST 코드', '이름', '라인', '편성 확정', 'ST 버전', '요소', '정미 W(초)', '인원별 편성 (C/T초)', '묶인 단품', '기록'].map(h => <th key={h} className="px-2 py-1.5 text-left font-medium whitespace-nowrap">{h}{h.startsWith('난이도') && <DiffHelp />}</th>)}</tr></thead>
            <tbody>
              {list.map(it => (
                <tr key={it.st_code} onClick={() => onEdit(it.st_code)} className="border-t border-gray-100 cursor-pointer hover:bg-blue-50">
                  <td className="px-2 py-1.5 text-xs">{it.kind === '공정' ? '공정' : '조립'}</td>
                  <td className="px-2 py-1.5 font-mono text-xs">{it.st_code}</td>
                  <td className="px-2 py-1.5">{it.name}</td>
                  <td className="px-2 py-1.5 text-xs">{it.line}</td>
                  <td className="px-2 py-1.5 whitespace-nowrap">{(() => { const f = fixOf(it); return <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${f === '확정' ? 'bg-green-600 text-white' : f === '다시 확정' ? 'bg-amber-100 text-amber-800 border border-amber-300' : 'bg-gray-100 text-gray-500'}`}>{f === '확정' ? '✓ 확정' : f === '다시 확정' ? '⚠ 다시 확정' : '미확정'}</span> })()}</td>
                  <td className="px-2 py-1.5">{it.status && <Pill s={it.status}>{it.status} v{it.version_no}</Pill>}</td>
                  <td className="px-2 py-1.5 text-right">{it.n}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{f1(it.w)}</td>
                  <td className="px-2 py-1.5 text-xs whitespace-nowrap">{it.balances.map((b: any) => { const s = b.status !== '확정' ? '초안' : b.stale ? '다시' : '확정'; return <span key={b.headcount} title={s === '확정' ? '확정' : s === '다시' ? '확정했지만 요소작업이 바뀜 — 다시 확정' : '초안 (확정 안 함)'} className={`inline-block mr-1 px-1.5 py-0.5 rounded border ${s === '확정' ? 'border-green-500 bg-green-50 text-green-800 font-semibold' : s === '다시' ? 'border-amber-400 bg-amber-50 text-amber-800' : 'border-dashed border-gray-300 text-gray-400'}`}>{s === '확정' ? '✓ ' : s === '다시' ? '⚠ ' : ''}{b.headcount}인 {f1(b.cycle_sec ?? 0)}</span> })}</td>
                  <td className="px-2 py-1.5 text-xs font-mono max-w-xs truncate">{it.product_codes.join(', ')}</td>
                  <td className="px-2 py-1.5 text-right text-xs">{it.records || ''}</td>
                </tr>))}
            </tbody>
          </table>
        </div>)}
    </div>
  )
}

// ── 출고량 CSV 읽기: UTF-16(엑셀 '유니코드 텍스트')·UTF-8·CP949, 탭·쉼표 모두 ──
export function decodeFile(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf)
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf)
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(buf)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf) } catch { return new TextDecoder('euc-kr').decode(buf) }
}
export function parseDelimited(text: string): string[][] {
  const firstLine = text.slice(0, 2000)
  const delim = firstLine.includes('\t') ? '\t' : ','
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += ch; continue }
    if (ch === '"') q = true
    else if (ch === delim) { row.push(cell); cell = '' }
    else if (ch === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = '' }
    else cell += ch
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows
}
function pickCols(rows: string[][]) {
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const h = rows[i].map(x => x.replace(/^﻿/, '').trim())
    const code = h.findIndex(x => /^(CODE|단품코드|품목코드)$/i.test(x))
    const series = h.findIndex(x => x.startsWith('시리즈'))
    if (code >= 0 && series >= 0) return { start: i + 1, code, series, name: h.findIndex(x => x.startsWith('단품명')) }
  }
  return null
}

// ── 단품코드 ↔ 시리즈 관리 ──────────────────────────────────────────
export function CodePanel({ onChanged }: { onChanged: () => void }) {
  const [info, setInfo] = useState<any>(null)
  const [msg, setMsg] = useState('')
  const [q, setQ] = useState('')
  const [nc, setNc] = useState({ code: '', series: '', name: '' })

  async function load(query = q) {
    const r = await fetch(`/api/st/codes?q=${encodeURIComponent(query)}`).then(r => r.json()).catch(() => null)
    if (r?.ok) setInfo(r)
  }
  useEffect(() => { load('') }, [])

  async function post(rows: { code: string; series: string; name?: string }[], source: string) {
    let ins = 0, upd = 0
    for (let i = 0; i < rows.length; i += 2000) {
      setMsg(`올리는 중… ${Math.min(i + 2000, rows.length)}/${rows.length}`)
      const send = () => fetch('/api/st/codes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows: rows.slice(i, i + 2000), source }) })
        .then(r => r.json()).catch(() => null)
      let r = await send()
      if (r?.needsMigration) {   // 새 칸(출고량 qty12 등)이 DB에 아직 없음 → DB 준비하기를 대신 실행하고 다시 시도
        setMsg('DB에 새 칸을 추가하는 중…')
        await fetch('/api/st/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => null)
        r = await send()
      }
      if (!r?.ok) { setMsg(r?.needsMigration ? 'DB 준비가 필요해요 — [오늘 현황]에서 DB 준비하기를 눌러 주세요' : (r?.error ?? '저장 실패')); return false }
      ins += r.inserted; upd += r.updated
    }
    setMsg(`완료: 새 코드 ${ins}개, 갱신 ${upd}개`); load(); onChanged(); return true
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    const rows = parseDelimited(decodeFile(await f.arrayBuffer()))
    const c = pickCols(rows)
    if (!c) { setMsg('CODE·시리즈 열을 찾지 못했어요. 그룹사 의자 출고량 파일인지 확인해 주세요'); return }
    let noSeries = 0
    const uniq = new Map<string, { code: string; series: string; name?: string; qty: number }>() // 색상 뗀 모델 단위로 한 번만
    // 최근 12개월 출고량 = 머리글이 'YYYY년 M월'인 열 중 마지막 12개 합 (시리즈별 ST 점검표의 '사용 코드' 판단)
    const head = rows[c.start - 1] ?? []
    const months = head.map((h, i) => (/^\d{4}년\s*\d{1,2}월$/.test(h.trim()) ? i : -1)).filter(i => i >= 0).slice(-12)
    const qtyOf = (r: string[]) => months.reduce((s, i) => s + (Number(String(r[i] ?? '').replace(/[",\s]/g, '')) || 0), 0)
    const bySeries = new Map<string, string>()
    const body = rows.slice(c.start).map(r => ({ code: (r[c.code] ?? '').trim(), series: (r[c.series] ?? '').trim(), name: c.name >= 0 ? (r[c.name] ?? '').trim() : '', qty: qtyOf(r) }))
    for (const r of body) if (r.code && r.series) bySeries.set(r.code.toUpperCase().split('-')[0], r.series)
    for (const r of body) {
      if (!r.code) continue
      // 시리즈가 빈 주문품(CHXX…)은 단품명 앞 모델(CHN0802G-…)의 시리즈를 따라감
      const series = r.series || bySeries.get((r.name.match(/^[A-Z0-9]+/i)?.[0] ?? '').toUpperCase()) || ''
      if (!series) { noSeries++; continue }
      const base = r.code.toUpperCase().split('-')[0]
      uniq.set(base, { code: base, series, name: r.name || uniq.get(base)?.name, qty: (uniq.get(base)?.qty ?? 0) + r.qty })
    }
    const out = Array.from(uniq.values())
    if (!out.length) { setMsg('넣을 행이 없어요'); return }
    if (await post(out, '출고량') && noSeries) setMsg(m => `${m} · 시리즈가 빈 ${noSeries}행은 건너뜀`)
  }

  async function addOne(e: React.FormEvent) {
    e.preventDefault()
    if (await post([{ code: nc.code, series: nc.series, name: nc.name }], '직접 추가')) setNc({ code: '', series: nc.series, name: '' })
  }
  async function del(code: string) {
    if (!confirm(`${code} 를 시리즈표에서 지울까요?`)) return
    await fetch(`/api/st/codes?code=${encodeURIComponent(code)}`, { method: 'DELETE' }); load(); onChanged()
  }

  const s = info?.summary
  return (
    <div className="bg-white rounded-xl p-5 shadow-sm">
      <div className="flex items-baseline gap-3 flex-wrap">
        <h2 className="font-semibold text-sm">단품코드 ↔ 시리즈</h2>
        <span className="text-xs text-gray-500">{s ? `단품코드 ${s.codes.toLocaleString()}개 · 시리즈 ${s.series}개 · 직접 추가 ${s.manual}개${s.updated_at ? ` · 최근 갱신 ${dt(s.updated_at)}` : ''}` : ''}</span>
      </div>
      <div className="grid lg:grid-cols-3 gap-4 mt-3 text-sm">
        <div>
          <div className="text-xs text-gray-500 mb-1">① 출고량 파일로 갱신 (그룹사 의자 출고량 CSV를 받을 때마다)</div>
          <label className="inline-block bg-indigo-500 text-white rounded-lg px-4 py-2 cursor-pointer">CSV 올리기
            <input type="file" accept=".csv,.txt,.tsv" onChange={onFile} className="hidden" /></label>
          <p className="text-xs text-gray-400 mt-1">색상은 떼고(CH5200-A941L → CH5200) 저장해요. 같은 코드는 최신 시리즈로 바뀌어요.</p>
        </div>
        <form onSubmit={addOne}>
          <div className="text-xs text-gray-500 mb-1">② 신제품 직접 추가 (출고 실적이 아직 없는 코드)</div>
          <div className="flex gap-2 flex-wrap">
            <input value={nc.code} onChange={e => setNc({ ...nc, code: e.target.value })} placeholder="단품코드" required className="w-32 border border-gray-200 rounded-lg px-2 py-2 font-mono" />
            <input value={nc.series} onChange={e => setNc({ ...nc, series: e.target.value })} placeholder="시리즈" required className="w-28 border border-gray-200 rounded-lg px-2 py-2" />
            <input value={nc.name} onChange={e => setNc({ ...nc, name: e.target.value })} placeholder="단품명 (선택)" className="flex-1 min-w-[120px] border border-gray-200 rounded-lg px-2 py-2" />
            <button className="bg-indigo-500 text-white rounded-lg px-3 py-2">추가</button>
          </div>
          {!!info?.manual?.length && (
            <ul className="mt-2 text-xs text-gray-600 max-h-28 overflow-auto divide-y divide-gray-100">
              {info.manual.map((m: any) => (
                <li key={m.item_code} className="py-1 flex gap-2 items-center">
                  <span className="font-mono">{m.item_code}</span><span>{m.series}</span><span className="text-gray-400 truncate flex-1">{m.item_name}</span>
                  <button type="button" onClick={() => del(m.item_code)} className="text-gray-400 hover:text-red-500">삭제</button>
                </li>))}
            </ul>)}
        </form>
        <div>
          <div className="text-xs text-gray-500 mb-1">③ 찾기 (코드·시리즈·단품명)</div>
          <form onSubmit={e => { e.preventDefault(); load() }} className="flex gap-2">
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="예: CH5200, Vesto" className="flex-1 border border-gray-200 rounded-lg px-2 py-2" />
            <button className="border border-gray-300 rounded-lg px-3 py-2">찾기</button>
          </form>
          {!!info?.found?.length && (
            <ul className="mt-2 text-xs text-gray-600 max-h-28 overflow-auto divide-y divide-gray-100">
              {info.found.map((m: any) => <li key={m.item_code} className="py-1 flex gap-2"><span className="font-mono">{m.item_code}</span><span>{m.series}</span><span className="text-gray-400 truncate">{m.item_name}</span></li>)}
            </ul>)}
        </div>
      </div>
      {msg && <p className="text-sm text-gray-600 mt-3">{msg}</p>}
    </div>
  )
}

// ── 데이터 가져오기 안내: 매번 쓰는 쿼리·태블로 경로 ─────────────────────
// 경로는 알려주면 여기만 고치면 됨 (빈 값이면 '경로 미입력'으로 보임)
const DATA_SOURCES: { title: string; when: string; path: string; query?: string; note: string }[] = [
  {
    title: '① 가공비(공정·라인) — 제품별 필요한 공정 ST 목록',
    when: '신제품 등록·공정 변경 때 / 월 1회',
    path: '데이터링크에서 아래 쿼리 실행 → 결과 CSV 다운로드 → "가공비 CSV 올리기"',
    query: `-- 시디즈 평택공장 가공비 전체 (제품 + 재공: 조립라인·서브조립·틸트 등). 데이터링크는 한 번에 한 문장만, 끝에 ; 없이
SELECT *
FROM sidiz.DM_ERP_시디즈_제품자재비가공비조회_PCO0080_M01
WHERE "자재비/가공비" = '가공비'
  AND 사업장명 LIKE '%평택%'
ORDER BY "단품(재공)코드", "단품(재공)컬러", 자재코드`,
    note: '자재컬러가 빈 행(라인]T80 등) = 조립라인 → LB 분석 ST, 나머지(C0CH…/ETHW…/NSNW…) = 재공 공정(서브조립·틸트·베이스·도장). 제품 행에 필요한 공정이 모두 펼쳐져 있어 제품 행만 씀. 2026-11-18 결과: 평택 37.7만 행 → 제품 3.5만개 · 연결 약 20.6만건.',
  },
  {
    title: '② 월 가공실적 — 재공이 거치는 설비(가공라인)',
    when: '월 1회 (전월 1일~말일) / 처음에는 최근 24개월',
    path: '데이터링크에서 아래 쿼리 실행(날짜만 바꿈) → 결과 CSV 다운로드 → "월 가공실적 CSV 올리기"',
    query: `-- 생산일지_가공의 설비명 = 가공라인. 제품코드·색상·설비별로 묶고, 가장 최근 실적의 공정명·기준인원·표준시간(개당 초)을 붙임
SELECT g.*, s.공정명, s.기준인원, s.표준시간
FROM (SELECT 제품코드, 색상, 설비명,
             MAX(생산처) AS 생산처,
             MAX(부품명) AS 부품명,
             COUNT(*)    AS 건수,
             MAX(생산일) AS 최근생산일,
             SUM(생산량) AS 생산량   -- 건수(투입 횟수)와 함께 → 로트 수량 추천
      FROM sidiz.DM_ERP_시디즈_생산일지_가공_PRS0020_M01
      WHERE 사업장코드 = 'PSE'
        AND 생산일 BETWEEN '20261101' AND '20261130'
        AND 설비명 IS NOT NULL
      GROUP BY 제품코드, 색상, 설비명) g
OUTER APPLY (SELECT TOP 1 x.공정명, x.기준인원, x.표준시간
             FROM sidiz.DM_ERP_시디즈_생산일지_가공_PRS0020_M01 x
             WHERE x.사업장코드 = 'PSE' AND x.제품코드 = g.제품코드 AND x.색상 = g.색상
               AND x.설비명 = g.설비명 AND x.생산일 = g.최근생산일
             ORDER BY x.작업완료시간 DESC) s
ORDER BY g.제품코드, g.색상, g.설비명`,
    note: '제품코드는 대부분 단품코드라서, 부품명이 가공비의 재공 이름과 같은 것으로 재공코드를 찾아 설비에 연결해요. 가공비를 먼저 올려야 연결돼요. 쇼트·도장 설비는 ST 관리에서 빠져요(설비 기준표에서 바꿀 수 있음).',
  },
  {
    title: '⑤ 조립 실적 — 단품별 조립라인 기준인원·표준시간 (ERP 생산일지_포장실적상세)',
    when: '월 1회 (전월 1일~말일) / 처음에는 최근 24개월',
    path: '데이터링크에서 아래 쿼리 실행(날짜만 바꿈) → 결과 CSV 다운로드 → "조립 실적 CSV 올리기"',
    query: `-- 생산일지_포장실적상세의 생산라인 = 조립라인. 제품코드·색상·라인별로 묶고, 가장 최근 실적의 기준인원·표준작업시간(개당 초)을 붙임
SELECT g.*, s.기준인원, s.[표준작업시간(초)] AS 표준시간
FROM (SELECT 제품코드, 색상, 생산라인,
             MAX(제품명) AS 제품명,
             COUNT(*)    AS 건수,
             SUM(생산량) AS 생산량,
             MAX(생산일) AS 최근생산일
      FROM sidiz.DM_ERP_시디즈_생산일지_포장실적상세_PRS0010_M01
      WHERE 사업장코드 = 'PSE'
        AND 생산일 BETWEEN '20261101' AND '20261130'
        AND 생산라인 IS NOT NULL
      GROUP BY 제품코드, 색상, 생산라인) g
OUTER APPLY (SELECT TOP 1 x.기준인원, x.[표준작업시간(초)]
             FROM sidiz.DM_ERP_시디즈_생산일지_포장실적상세_PRS0010_M01 x
             WHERE x.사업장코드 = 'PSE' AND x.제품코드 = g.제품코드 AND x.색상 = g.색상
               AND x.생산라인 = g.생산라인 AND x.생산일 = g.최근생산일
             ORDER BY x.작업종료시간 DESC) s
ORDER BY g.제품코드, g.색상, g.생산라인`,
    note: '표준작업시간 = 한 개가 나오는 간격(C/T), 인·초 = 기준인원 × 표준작업시간. 단품별 ST 조립 칸에서 같은 인원의 앱 확정 편성과 비교해요.',
  },
  {
    title: '③ 그룹사 의자 출고량 — 단품코드↔시리즈',
    when: '월 1회 / 신규 품목 생겼을 때',
    path: 'EP 로그인 후 https://bi.fursys.com/#/views/1_5/1 접속 → CSV 다운로드',
    note: '태블로에서 CSV(유니코드 텍스트)로 내려받아 아래 "CSV 올리기"에 그대로 올리면 됨. 출고 없는 신제품은 직접 추가.',
  },
  {
    title: '④ 시디즈 사별단품마스터목록 — 상/제품구분',
    when: '신제품이 생길 때 / 시리즈별 점검표에 "마스터에 없는 코드"가 보일 때',
    path: '데이터링크에서 아래 쿼리 실행 → 결과 CSV 다운로드 → "사별단품마스터 CSV 올리기"',
    query: `SELECT 단품코드, 단품색상, 단품명칭, [상/제품구분], 사용구분
FROM [group].DM_ERP_사별단품마스터목록_TII0040_M01
WHERE 회사 = N'시디즈'
ORDER BY 단품코드, 단품색상`,
    note: '단품코드·상/제품구분 열만 있으면 돼요. 시리즈별 ST 점검표는 상/제품구분이 제품인 단품코드만 세요 (외주·수입·관계사상품 제외). 올릴 때마다 전체를 바꿔요.',
  },
]

export function DataGuide() {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState('')
  async function copy(t: string, k: string) {
    try { await navigator.clipboard.writeText(t); setCopied(k); setTimeout(() => setCopied(''), 1500) } catch { setCopied('복사 실패') }
  }
  return (
    <div className="bg-white rounded-xl p-5 shadow-sm">
      <button onClick={() => setOpen(!open)} className="flex items-center gap-2 font-semibold text-sm">
        <span>{open ? '▾' : '▸'}</span> 데이터 가져오기 안내 <span className="text-xs text-gray-400 font-normal">— 매번 쓰는 쿼리·태블로 경로</span>
      </button>
      {open && (
        <div className="mt-3 space-y-4">
          {DATA_SOURCES.map((d, i) => (
            <div key={i} className="border border-gray-200 rounded-lg p-3">
              <div className="flex items-baseline gap-3 flex-wrap">
                <div className="font-medium text-sm">{d.title}</div>
                <div className="text-xs text-gray-500">언제: {d.when}</div>
              </div>
              <div className="text-xs mt-2 flex items-center gap-2 flex-wrap">
                <span className="text-gray-500">받는 곳</span>
                {d.path
                  ? <><code className="bg-gray-100 px-2 py-0.5 rounded break-all">{d.path}</code>
                      <button onClick={() => copy(d.path, 'p' + i)} className="text-blue-700">{copied === 'p' + i ? '복사됨' : '복사'}</button></>
                  : <span className="text-amber-700">경로 미입력</span>}
              </div>
              {d.query && (
                <div className="mt-2">
                  <div className="flex items-center justify-between text-xs text-gray-500 mb-1"><span>쿼리</span>
                    <button onClick={() => copy(d.query!, 'q' + i)} className="text-blue-700">{copied === 'q' + i ? '복사됨' : '쿼리 복사'}</button></div>
                  <pre className="bg-gray-900 text-gray-100 text-xs rounded-lg p-3 overflow-auto whitespace-pre">{d.query}</pre>
                </div>
              )}
              <p className="text-xs text-gray-500 mt-2">{d.note}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
export function ProcImport({ onDone }: { onDone: () => void }) {
  const [sum, setSum] = useState<any>(null)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  async function load() { const r = await fetch('/api/st/procs').then(r => r.json()).catch(() => null); if (r?.ok) setSum(r.summary) }
  useEffect(() => { load() }, [])
  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    setBusy(true); setMsg('파일 읽는 중… (크면 몇 초 걸려요)')
    const rows = parseDelimited(decodeFile(await f.arrayBuffer()))
    const h = (rows[0] ?? []).map(x => x.replace(/^﻿/, '').trim())
    const ix = (n: string) => h.indexOf(n)
    const c = { kind: ix('상품/제품/재공'), code: ix('단품(재공)코드'), color: ix('단품(재공)컬러'), name: ix('단품(재공)명'), proc: ix('자재코드'), pcolor: ix('자재컬러'), type: ix('자재비/가공비'), qty: ix('소요량'), price: ix('자재(가공)단가'), pname: ix('자재명칭') }
    if ([c.kind, c.code, c.proc, c.pcolor, c.pname].some(i => i < 0)) { setBusy(false); setMsg(h.includes('설비명') ? '월 가공실적 파일로 보여요 — ② 월 가공실적에 올려 주세요' : '데이터링크 가공비 쿼리 결과 파일이 아니에요 (단품(재공)코드·자재코드·자재명칭 열 필요)'); return }
    const m = new Map<string, any[]>()
    for (const r of rows.slice(1)) {
      if (!r[c.code] || r[c.kind] === '재공' || (c.type >= 0 && r[c.type] && r[c.type] !== '가공비')) continue
      const product = r[c.code].trim().toUpperCase(), color = (c.color >= 0 ? r[c.color] ?? '' : '').trim().toUpperCase(), proc = (r[c.proc] ?? '').trim().toUpperCase()
      if (!proc) continue
      const k = product + '|' + color + '|' + proc
      const price = r[c.price] ?? ''
      const prev = m.get(k)
      if (prev && (prev[8] !== '' || price === '')) continue // 같은 제품·색상·공정이 겹치면 단가 있는 행 우선
      // 자재컬러가 빈 행 = 조립라인(라인]T80 등), 나머지 = 재공 공정
      m.set(k, [product, color, r[c.name] ?? '', r[c.kind], proc, r[c.pname] ?? '', (r[c.pcolor] ?? '') === '' ? '라인' : '공정', r[c.qty] ?? '', price, r[c.pcolor] ?? ''])
    }
    const all = Array.from(m.values())
    if (!all.length) { setBusy(false); setMsg('넣을 행이 없어요'); return }
    for (let i = 0; i < all.length; i += 10000) {
      setMsg(`올리는 중… ${Math.min(i + 10000, all.length).toLocaleString()}/${all.length.toLocaleString()}`)
      const r = await fetch('/api/st/procs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reset: i === 0, file_name: f.name, rows: all.slice(i, i + 10000) }) })
        .then(r => r.json()).catch(() => null)
      if (!r?.ok) { setBusy(false); setMsg(`${r?.error ?? '저장 실패'} — 중간에 멈췄어요. 파일을 다시 올려 주세요 (처음부터 새로 채워요)`); return }
    }
    setBusy(false); setMsg(`완료: 제품(색상)-공정 ${all.length.toLocaleString()}건`); load(); onDone()
  }
  return (
    <div>
      <div className="text-xs text-gray-500 mb-1">가공비 데이터 (데이터링크 쿼리 결과)</div>
      <label className={`inline-block text-white rounded-lg px-4 py-2 text-sm cursor-pointer ${busy ? 'bg-gray-400' : 'bg-indigo-500'}`}>가공비 CSV 올리기
        <input type="file" accept=".csv,.txt" onChange={onFile} disabled={busy} className="hidden" /></label>
      <p className="text-xs text-gray-500 mt-1">{sum ? `제품 ${sum.products.toLocaleString()}개(색상 ${sum.variants.toLocaleString()}) · 연결 ${sum.links.toLocaleString()}건 · 공정 ${sum.procs.toLocaleString()} · 라인 ${sum.lines}${sum.updated_at ? ` · 최근 ${dt(sum.updated_at)}` : ''}` : ''}</p>
      {msg && <p className="text-xs text-gray-700 mt-1">{msg}</p>}
    </div>
  )
}


// ───────────────────────── AI 영상 분석 (Gemini) ─────────────────────────
type AiRow = { cycle: number; wp_no: number; wp_name: string; seq: number; element_name: string; start_sec: number; end_sec: number; waste: string; value_class: string; prep: string; note: string; diff?: number[]; diff_note?: string }
type AiJob = { job_id: number; video_url: string; context: string | null; model: string | null; status: string; result: { cycles: { cycle: number; complete: boolean; note?: string }[]; rows: AiRow[]; summary?: string } | null; error: string | null; created_at: string; finished_at: string | null }
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`
/** 요소작업 이름 비슷한 정도 (글자 2개 묶음 겹침, 0~1) */
function sim(a: string, b: string) {
  const g = (s: string) => { const t = s.replace(/[\s()·,./-]/g, ''); const o = new Set<string>(); for (let i = 0; i < t.length - 1; i++) o.add(t.slice(i, i + 2)); return o }
  const x = g(a), y = g(b); if (!x.size || !y.size) return 0
  let n = 0; x.forEach(v => { if (y.has(v)) n++ })
  return (2 * n) / (x.size + y.size)
}
const ytId = (u: string) => (String(u).match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/) ?? [])[1] ?? null

function AiTab({ st, onApplied }: { st: St; onApplied: () => void }) {
  const [d, setD] = useState<any>(null)
  const [url, setUrl] = useState(st.video_url ?? '')
  const [ctx, setCtx] = useState('')
  const [model, setModel] = useState('')
  const [msg, setMsg] = useState('')
  const [sel, setSel] = useState<number | null>(null)
  async function load() {
    const r = await api(`/api/st/${encodeURIComponent(st.st_code)}/ai`); setD(r)
    if (r.ok && sel == null && r.jobs.length) setSel(r.jobs[0].job_id)
  }
  useEffect(() => { load() }, [st.st_code])
  const running = d?.jobs?.some((j: AiJob) => j.status === '분석 중')
  useEffect(() => { if (!running) return; const t = setInterval(load, 5000); return () => clearInterval(t) }, [running])

  async function start() {
    setMsg('분석 요청 중…')
    const r = await api(`/api/st/${encodeURIComponent(st.st_code)}/ai`, 'POST', { video_url: url, context: ctx, model: model || undefined })
    if (!r.ok) { setMsg(r.error ?? '실패'); return }
    setMsg('분석을 시작했어요. 긴 영상은 몇 분 걸려요 — 이 화면을 닫아도 서버에서 계속돼요'); setSel(r.job_id); load()
  }
  if (!d) return <p className="text-sm text-gray-400">불러오는 중…</p>
  if (d.needsMigration) return (
    <div className="bg-white rounded-xl p-4 shadow-sm text-sm">AI 분석 표가 아직 없어요. <button className="underline" onClick={async () => { await api('/api/st/setup', 'POST', {}); load() }}>DB 준비하기(추가 항목)</button></div>)
  const job: AiJob | undefined = d.jobs?.find((j: AiJob) => j.job_id === sel)
  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl p-4 shadow-sm space-y-3">
        <p className="text-xs text-gray-500">유튜브 <b>공개</b> 영상을 Gemini가 보고 회차·WP·요소작업·시작/완료 시각 초안을 만들어요. 사람은 아래에서 검토·이름 수정 후 [요소작업으로 적용]만 하면 돼요. 영상은 구글로 보내져 분석돼요.</p>
        <div className="grid md:grid-cols-[2fr_3fr] gap-3">
          <label className="block"><span className="text-xs text-gray-500">유튜브 링크 (공개)</span>
            <input value={url} onChange={e => setUrl(e.target.value)} placeholder="https://youtu.be/…" className="mt-1 w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" /></label>
          <label className="block"><span className="text-xs text-gray-500">촬영 메모 (회차·빠진 구간 등 — 정확도가 올라가요)</span>
            <input value={ctx} onChange={e => setCtx(e.target.value)} placeholder="예: 1회차 중반부 시작, 2회차 풀사이클, 3회차 후반부 중단 / 1인 셀" className="mt-1 w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" /></label>
        </div>
        {!d.configured ? <ManualAi st={st} url={url} ctx={ctx} onDone={(id) => { setSel(id); load() }} /> : (
        <div className="flex gap-2 items-center flex-wrap">
          <button onClick={start} disabled={running || !d.configured} className="bg-indigo-500 text-white rounded-lg px-4 py-2 text-sm disabled:bg-gray-400">{running ? '분석 중…' : 'AI 분석 시작'}</button>
          <input value={model} onChange={e => setModel(e.target.value)} placeholder="모델 (비우면 서버 기본값)" className="w-56 border border-gray-200 rounded-lg px-3 py-2 text-xs" />
          {msg && <span className="text-sm text-gray-600">{msg}</span>}
        </div>)}
        {!!d.jobs?.length && (
          <div className="flex gap-1.5 flex-wrap text-xs">
            {d.jobs.map((j: AiJob) => <button key={j.job_id} onClick={() => setSel(j.job_id)}
              className={`border rounded-full px-2.5 py-1 ${sel === j.job_id ? 'bg-indigo-500 text-white border-indigo-500' : 'border-gray-200'}`}>
              #{j.job_id} {dt(j.created_at)} · {j.status}</button>)}
          </div>)}
      </div>
      {job?.status === '분석 중' && <p className="text-sm text-gray-500">분석 중이에요… (5초마다 확인)</p>}
      {job?.status === '실패' && <p className="text-sm text-red-600">실패: {job.error}</p>}
      {job?.result && <AiReview key={job.job_id} st={st} job={job} onApplied={() => { load(); onApplied() }} />}
    </div>
  )
}

/** API 키 없이: 프롬프트 복사 → AI 스튜디오(웹)에서 영상과 함께 실행 → 결과 붙여넣기 */
const AI_STUDIO_URL = 'https://aistudio.google.com/prompts/new_chat'
function ManualAi({ st, url, ctx, onDone }: { st: St; url: string; ctx: string; onDone: (jobId: number) => void }) {
  const [text, setText] = useState('')
  const [msg, setMsg] = useState('')
  async function copyPrompt() {
    if (!url.trim()) return setMsg('유튜브 링크를 먼저 넣어 주세요')
    const r = await api(`/api/st/${encodeURIComponent(st.st_code)}/ai?prompt=1&video_url=${encodeURIComponent(url)}&context=${encodeURIComponent(ctx)}`)
    if (!r.ok) return setMsg(r.error)
    try { await navigator.clipboard.writeText(r.prompt); setMsg('프롬프트를 복사했어요 → AI 스튜디오에 붙여넣고 실행하세요') } catch { setMsg('복사가 막혔어요 — 브라우저 권한을 확인해 주세요') }
  }
  async function load() {
    setMsg('읽는 중…')
    const r = await api(`/api/st/${encodeURIComponent(st.st_code)}/ai`, 'POST', { manual: true, video_url: url, context: ctx, text })
    if (!r.ok) return setMsg(r.error ?? '읽지 못했어요')
    setMsg(`요소작업 ${r.rows}줄을 불러왔어요 — 아래에서 검토 후 [요소작업으로 적용]`); setText(''); onDone(r.job_id)
  }
  return (
    <div className="border border-blue-200 bg-blue-50/40 rounded-lg p-3 space-y-2 text-sm">
      <div className="font-medium">AI 스튜디오에서 직접 분석하기 <span className="text-xs text-gray-500 font-normal">(서버 API 키 없이)</span></div>
      <ol className="text-xs text-gray-600 list-decimal pl-4 space-y-0.5">
        <li>위에 유튜브 링크(공개)와 촬영 메모를 넣고 <b>[프롬프트 복사]</b></li>
        <li><b>[AI 스튜디오 열기]</b> → 새 채팅에 붙여넣고 실행 (영상 링크가 프롬프트 첫 줄에 들어 있어요)</li>
        <li>나온 결과 표를 통째로 복사해 아래 칸에 붙여넣고 <b>[결과 불러오기]</b> — 요소작업마다 <b>조립 난이도</b>(Human·방향·Align·Handling·치공구 1~5)도 같이 나와요</li>
      </ol>
      <div className="flex gap-2 flex-wrap">
        <button onClick={copyPrompt} className="border border-gray-300 bg-white rounded-lg px-3 py-1.5 text-sm">프롬프트 복사</button>
        <a href={AI_STUDIO_URL} target="_blank" rel="noopener noreferrer" className="border border-blue-300 bg-white text-blue-700 rounded-lg px-3 py-1.5 text-sm">AI 스튜디오 열기 ↗</a>
      </div>
      <textarea value={text} onChange={e => setText(e.target.value)} rows={5} placeholder={'결과 붙여넣기 — 예)\n회차|WP|WP이름|순번|요소작업|시작초|완료초|낭비요소|가치|준비|메모\n1|1|등판 준비|1|등판 지그 안착|0|8|-|VA|내준비|'}
        className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs font-mono bg-white" />
      <div className="flex gap-2 items-center">
        <button onClick={load} disabled={!text.trim()} className="bg-indigo-500 text-white rounded-lg px-4 py-1.5 text-sm disabled:bg-gray-400">결과 불러오기</button>
        {msg && <span className="text-sm text-gray-700">{msg}</span>}
      </div>
    </div>
  )
}

function AiReview({ st, job, onApplied }: { st: St; job: AiJob; onApplied: () => void }) {
  const res = job.result!
  const rows = res.rows
  const cycles = Array.from(new Set(rows.map(r => r.cycle))).sort((a, b) => a - b)
  const info = (c: number) => res.cycles?.find(x => x.cycle === c)
  const cnt = (c: number) => rows.filter(r => r.cycle === c).length
  const [base, setBase] = useState(() => (cycles.filter(c => info(c)?.complete).sort((a, b) => cnt(b) - cnt(a))[0] ?? [...cycles].sort((a, b) => cnt(b) - cnt(a))[0]))
  const [use, setUse] = useState<Record<number, boolean>>(() => Object.fromEntries(cycles.map(c => [c, true])))
  const [seek, setSeek] = useState<{ s: number; e: number; n?: number } | null>(null)   // 영상 구간 재생 (시작~완료초)
  const [names, setNames] = useState<Record<string, string>>({})
  const [vcs, setVcs] = useState<Record<string, string>>({})      // 가치(VA/BVA/NVA) 고친 값
  const [secs, setSecs] = useState<Record<string, string>>({})    // 평균(초) 대신 직접 넣은 값
  const [lots, setLots] = useState<Record<string, boolean>>({})   // 로트마다 한 번 하는 작업
  const [drop, setDrop] = useState<Record<string, boolean>>({})
  const [status, setStatus] = useState('측정'); const [msg, setMsg] = useState('')
  const dur = (r: AiRow) => Math.round((r.end_sec - r.start_sec) * 10) / 10
  const tmpl = rows.filter(r => r.cycle === base).sort((a, b) => a.start_sec - b.start_sec)
  // 회차마다 AI가 나눈 방식이 조금씩 달라서(합치거나 쪼갬) 순번만이 아니라 같은 WP 안에서 이름이 가장 비슷한 줄과 짝짓는다
  const match = (t: AiRow, c: number) => {
    if (c === t.cycle) return t
    const cand = rows.filter(r => r.cycle === c && r.wp_no === t.wp_no)
    let best: AiRow | undefined, bs = 0
    for (const r of cand) { const v = sim(r.element_name, t.element_name) + (r.seq === t.seq ? 0.1 : 0); if (v > bs) { bs = v; best = r } }
    return bs >= 0.45 ? best : undefined
  }
  const key = (t: AiRow) => `${t.wp_no}-${t.seq}`
  const wps = Array.from(new Set(rows.map(r => r.wp_no))).sort((a, b) => a - b)
  const wpName = (w: number) => rows.find(r => r.wp_no === w)?.wp_name ?? ''
  const wpSum = (w: number, c: number) => rows.filter(r => r.cycle === c && r.wp_no === w).reduce((s, r) => s + dur(r), 0)
  const vid = ytId(job.video_url)
  // 기준 회차와 50% 넘게 다르면 AI가 범위를 다르게 묶은 것 → 평균에서 뺌 (주황색)
  const off = (t: AiRow, r: AiRow) => r !== t && Math.abs(dur(r) - dur(t)) > 0.5 * Math.max(dur(t), 1)
  const elements = tmpl.filter(t => !drop[key(t)]).map(t => {
    const vals = cycles.filter(c => use[c]).map(c => match(t, c)).filter(r => r && !off(t, r)).map(r => dur(r!))
    const avg = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length * 10) / 10 : dur(t)
    const own = secs[key(t)], o = own != null && own.trim() !== '' && Number(own) >= 0 ? Math.round(Number(own) * 10) / 10 : null   // 직접 넣은 초가 있으면 그 값
    const meas = o != null ? [o] : vals.length ? vals : [dur(t)]
    return { wp_no: t.wp_no, wp_name: t.wp_name, element_name: (names[key(t)] ?? t.element_name).trim(), sec: o ?? avg, meas, meas_excluded: meas.map(() => false), waste: t.waste === '-' ? null : t.waste,
      value_class: vcs[key(t)] ?? t.value_class, note: t.note, diff: t.diff ?? null, diff_note: t.diff_note ?? null, clip: [t.start_sec, t.end_sec], lot: !!lots[key(t)] }
  })
  const W2 = W(elements)
  async function apply() {
    if (!confirm(`요소작업 ${elements.length}개(정미 W ${f1(W2)}초)를 새 버전으로 저장할까요?\n기존 버전은 이력에 남아요.`)) return
    setMsg('저장 중…')
    const r = await api(`/api/st/${encodeURIComponent(st.st_code)}/elements`, 'PUT', {
      reason: `AI 영상 분석 #${job.job_id} 초안 검토 적용 (기준 ${base}회차, 평균 ${cycles.filter(c => use[c]).join('·')}회차)`, status,
      method: 'AI 영상 분석 + 검토', source: job.video_url, elements })
    if (!r.ok) { setMsg(r.error); return }
    await api(`/api/st/${encodeURIComponent(st.st_code)}/ai`, 'POST', { job_id: job.job_id, applied: true })
    setMsg(`v${r.version_no}로 저장했어요 — 인원별 편성 탭에서 다시 편성·확정하세요`); onApplied()
  }
  return (
    <div className="space-y-4">
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4">
        <div>
        <div className="bg-black rounded-xl overflow-hidden aspect-video">
          {vid && <iframe key={seek ? `${seek.s}-${seek.e}-${seek.n ?? 0}` : -1} className="w-full h-full" src={`https://www.youtube.com/embed/${vid}?start=${Math.max(0, Math.floor(seek?.s ?? 0))}${seek ? `&end=${Math.ceil(seek.e)}&autoplay=1` : ''}`} allow="autoplay; encrypted-media" allowFullScreen title="작업 영상" />}
        </div>
        {seek && <div className="mt-1 text-xs text-gray-600">재생 구간 <b className="tabular-nums">{mmss(seek.s)} ~ {mmss(seek.e)}</b> ({f1(seek.e - seek.s)}초) — 구간이 끝나면 멈춰요
          <button onClick={() => setSeek({ ...seek, n: (seek.n ?? 0) + 1 })} className="ml-2 text-indigo-600">다시 재생</button></div>}
        </div>
        <div className="bg-white rounded-xl p-4 shadow-sm text-sm space-y-3">
          <div className="text-xs text-gray-500">#{job.job_id} · {job.model ?? ''} · {job.context ?? ''}</div>
          <table className="w-full text-xs">
            <thead className="text-gray-500"><tr><th className="text-left">회차</th><th className="text-left">촬영</th><th className="text-right">요소</th><th className="text-right">합계(초)</th><th>평균에 포함</th><th>기준</th></tr></thead>
            <tbody>{cycles.map(c => (
              <tr key={c} className="border-t border-gray-100">
                <td className="py-1">{c}회차</td><td className={info(c)?.complete ? 'text-green-700' : 'text-amber-700'}>{info(c)?.complete ? '전체' : '일부'} <span className="text-gray-400">{info(c)?.note ?? ''}</span></td>
                <td className="text-right">{cnt(c)}</td><td className="text-right tabular-nums">{f1(rows.filter(r => r.cycle === c).reduce((s, r) => s + dur(r), 0))}</td>
                <td className="text-center"><input type="checkbox" checked={!!use[c]} onChange={e => setUse({ ...use, [c]: e.target.checked })} /></td>
                <td className="text-center"><input type="radio" checked={base === c} onChange={() => setBase(c)} /></td>
              </tr>))}</tbody>
          </table>
          <table className="w-full text-xs">
            <thead className="text-gray-500"><tr><th className="text-left">WP</th>{cycles.map(c => <th key={c} className="text-right">{c}회</th>)}</tr></thead>
            <tbody>{wps.map(w => <tr key={w} className="border-t border-gray-100"><td className="py-0.5">WP{w} {wpName(w)}</td>{cycles.map(c => <td key={c} className="text-right tabular-nums">{wpSum(w, c) ? f1(wpSum(w, c)) : '—'}</td>)}</tr>)}</tbody>
          </table>
          {res.summary && <p className="text-xs text-gray-600 whitespace-pre-line">{res.summary}</p>}
        </div>
      </div>
      <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
        <div className="px-4 pt-3 text-xs text-gray-500">기준 {base}회차의 요소작업 목록으로 만들고, 체크한 회차의 시간을 평균내요 (규칙 ①). <span className="text-amber-600">주황색 줄그은 값</span>은 AI가 그 회차를 다른 범위로 묶어 기준과 50% 넘게 달라 평균에서 뺐어요. 시각을 누르면 영상이 그 장면부터 재생돼요. 이름은 바로 고칠 수 있고, 빼고 싶은 줄은 체크를 풀어요.</div>
        <table className="w-full text-sm mt-2">
          <thead className="text-xs text-gray-500 bg-gray-50"><tr>
            {['적용', 'WP', '요소작업', '가치', '낭비요소', ...cycles.map(c => `${c}회 (초 · 구간)`), '평균 (초, 고칠 수 있음)', '로트', '난이도 H·방·A·Hd·치', '메모'].map(h => <th key={h} className="px-2 py-1.5 text-left font-medium whitespace-nowrap">{h}{h.startsWith('난이도') && <DiffHelp />}</th>)}
          </tr></thead>
          <tbody>
            {tmpl.map(t => {
              const k = key(t); const el = elements.find(e => e.wp_no === t.wp_no && e.element_name === (names[k] ?? t.element_name).trim())
              return (
                <tr key={k} className={`border-t border-gray-100 ${drop[k] ? 'opacity-40' : ''}`}>
                  <td className="px-2 py-1"><input type="checkbox" checked={!drop[k]} onChange={e => setDrop({ ...drop, [k]: !e.target.checked })} /></td>
                  <td className="px-2 py-1 text-xs whitespace-nowrap">WP{t.wp_no}</td>
                  <td className="px-1 py-1"><input value={names[k] ?? t.element_name} onChange={e => setNames({ ...names, [k]: e.target.value })} className="w-full min-w-[260px] border border-gray-200 rounded px-1 py-0.5" /></td>
                  <td className="px-2 py-1">{(() => { const v = vcs[k] ?? t.value_class; return (
                    <select value={v} onChange={e => setVcs({ ...vcs, [k]: e.target.value })} title="VA 가치 작업 · BVA 필수 부수 작업 · NVA 비부가가치"
                      className={`text-xs px-1 py-0.5 rounded border-0 ${v === 'VA' ? 'bg-green-100 text-green-800' : v === 'BVA' ? 'bg-blue-100 text-blue-800' : 'bg-red-100 text-red-700'}`}>
                      {['VA', 'BVA', 'NVA'].map(x => <option key={x}>{x}</option>)}</select>) })()}</td>
                  <td className="px-2 py-1 text-xs text-gray-500 whitespace-nowrap">{t.waste === '-' ? '' : t.waste}</td>
                  {cycles.map(c => { const r = match(t, c); return (
                    <td key={c} className={`px-2 py-1 text-right tabular-nums whitespace-nowrap ${!use[c] ? 'text-gray-300' : r && off(t, r) ? 'text-amber-600 line-through' : ''}`}>
                      {r ? <button onClick={() => setSeek({ s: r.start_sec, e: r.end_sec })} className={`hover:underline ${seek?.s === r.start_sec && seek?.e === r.end_sec ? 'text-indigo-600 font-semibold' : ''}`} title={`${mmss(r.start_sec)}~${mmss(r.end_sec)} 구간 재생${off(t, r) ? ` — '${r.element_name}': 나눈 범위가 달라 평균에서 뺌` : ''}`}>{f1(dur(r))} <span className="text-[10px] text-gray-400">▶ {mmss(r.start_sec)}~{mmss(r.end_sec)}</span></button> : '—'}
                    </td>) })}
                  <td className="px-1 py-1 text-right"><input type="number" step="0.1" min={0} value={secs[k] ?? (el ? String(el.sec) : '')} onChange={e => setSecs({ ...secs, [k]: e.target.value })}
                    title="회차 평균이에요. 직접 고치면 그 값으로 저장돼요 (지우면 다시 평균)" className={`w-16 border rounded px-1 py-0.5 text-right tabular-nums font-semibold ${secs[k] != null && secs[k] !== '' ? 'border-indigo-400 bg-indigo-50' : 'border-gray-200'}`} /></td>
                  <td className="px-2 py-1 text-center"><input type="checkbox" checked={!!lots[k]} onChange={e => setLots({ ...lots, [k]: e.target.checked })} title="로트마다 한 번 하는 작업 (예: 철물 준비·대포장 개봉) — C/T에서 빼고 개당 공수에 ÷ 로트 수량으로 더해요" /></td>
                  <td className="px-2 py-1"><DiffCell d={t.diff} note={t.diff_note} /></td>
                  <td className="px-2 py-1 text-xs text-gray-500 max-w-xs">{t.note}{t.diff_note && <div className="text-gray-400">난이도: {t.diff_note}</div>}</td>
                </tr>)
            })}
          </tbody>
        </table>
        <div className="p-3 flex gap-2 items-center flex-wrap border-t border-gray-100">
          <span className="text-sm">요소작업 <b>{elements.length}</b>개 · 정미 W <b>{f1(W2)}초</b> <span className="text-gray-400">(지금 v{st.version?.version_no} {f1(W(st.elements))}초)</span>{lotSum(elements) > 0 && <> · 로트 작업 <b className="text-amber-700">{f1(lotSum(elements))}초</b></>}</span>
          <select value={status} onChange={e => setStatus(e.target.value)} className="ml-auto border border-gray-200 rounded-lg px-2 py-2 text-sm">{['추정', '측정'].map(s => <option key={s}>{s}</option>)}</select>
          <button onClick={apply} disabled={job.status === '적용'} className="bg-green-700 text-white rounded-lg px-4 py-2 text-sm disabled:bg-gray-400">{job.status === '적용' ? '적용됨' : '요소작업으로 적용 (새 버전)'}</button>
          {msg && <span className="text-sm text-gray-600 w-full">{msg}</span>}
        </div>
      </div>
    </div>
  )
}

/** 조립 ST에 묶을 단품코드 추천 — 시리즈표(출고량 CSV)에서 같은 시리즈 단품을 모두 보여 주고 체크로 넣고 빼기 */
function CandidatePicker({ st, value, onChange }: { st: St; value: string; onChange: (v: string) => void }) {
  const [d, setD] = useState<any>(null)
  const [search, setSearch] = useState('')
  const [q, setQ] = useState('')
  const [custom, setCustom] = useState(false)   // 주문품·비규격 포함 여부 (기본: 숨김)
  async function load(s = search.trim(), c = custom) {
    const p = new URLSearchParams(); if (s) p.set('q', s); if (c) p.set('custom', '1')
    setD(await api(`/api/st/${encodeURIComponent(st.st_code)}/candidates${p.toString() ? `?${p}` : ''}`))
  }
  useEffect(() => { load('', false) }, [st.st_code])
  const parse = (v: string) => new Set(v.split(',').map(s => s.trim().toUpperCase()).filter(Boolean))
  const sel = parse(value)
  // 드래그 중에는 화면이 다시 그려지기 전에 이벤트가 이어 와서, 최신 선택값을 ref로 들고 있음
  const cur = useRef(value); cur.current = value
  const setMany = (codes: string[], on: boolean) => {
    const n = parse(cur.current); codes.forEach(c => on ? n.add(c) : n.delete(c))
    const v = Array.from(n).join(', '); cur.current = v; onChange(v)
  }
  const set = (codes: Set<string>) => { const v = Array.from(codes).join(', '); cur.current = v; onChange(v) }
  const toggle = (c: string) => setMany([c], !parse(cur.current).has(c))
  const items: any[] = (d?.items ?? []).filter((x: any) => !q || `${x.item_code} ${x.item_name ?? ''}`.toLowerCase().includes(q.toLowerCase()))
  // 마우스로 여러 개: 누른 채 끌면 지나간 줄을 모두 같은 상태로, Shift+클릭이면 마지막으로 누른 줄부터 여기까지 한 번에
  const drag = useRef<{ on: boolean; value: boolean }>({ on: false, value: true })
  const anchor = useRef<number | null>(null)
  useEffect(() => { const up = () => { drag.current.on = false }; window.addEventListener('mouseup', up); return () => window.removeEventListener('mouseup', up) }, [])
  const down = (i: number, e: React.MouseEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    const c = items[i].item_code, v = !parse(cur.current).has(c)
    if (e.shiftKey && anchor.current != null) {
      const [a, b] = [Math.min(anchor.current, i), Math.max(anchor.current, i)]
      setMany(items.slice(a, b + 1).map(x => x.item_code), v)
    } else setMany([c], v)
    drag.current = { on: true, value: v }
    anchor.current = i
  }
  const enter = (i: number) => { if (drag.current.on) setMany([items[i].item_code], drag.current.value) }
  return (
    <div className="md:col-span-2 border border-gray-200 rounded-lg p-3 bg-gray-50">
      <div className="flex items-center gap-2 flex-wrap text-sm">
        <b>추천 단품코드</b>
        <span className="text-xs text-gray-500">{d?.ok ? (d.q ? `'${d.q}' 검색 ${d.items.length}개` : `시리즈 ${d.series?.join(', ') || '—'} · ${d.items.length}개 (출고 = 출고량 CSV, ERP = 가공비 데이터의 같은 조립라인 단품)`) : d?.needsMigration ? 'DB 준비가 필요해요' : '불러오는 중…'}</span>
        <form onSubmit={e => { e.preventDefault(); load(search.trim()) }} className="ml-auto flex gap-1">
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="코드·이름으로 더 찾기 (예: T800, 아마존)" className="w-56 border border-gray-200 rounded px-2 py-1 text-xs" />
          <button className="text-xs border border-gray-300 rounded px-2 py-1 bg-white">찾기</button>
          {d?.q && <button type="button" onClick={() => { setSearch(''); load('') }} className="text-xs text-gray-500 px-1">추천으로</button>}
        </form>
        <label className="text-xs flex items-center gap-1 text-gray-600"><input type="checkbox" checked={custom} onChange={e => { setCustom(e.target.checked); load(search.trim(), e.target.checked) }} /> 주문품 포함</label>
      </div>
      {d?.ok && !d.items?.length && <p className="text-xs text-gray-500 mt-2">추천할 단품이 없어요 — 출고량·가공비 CSV를 올렸는지, 시리즈가 맞는지 확인하거나 오른쪽에서 검색해 보세요.</p>}
      {!!d?.items?.length && (
        <>
          <div className="flex gap-2 items-center mt-2 text-xs">
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="코드·이름으로 거르기 (예: HLDA, 수출)" className="w-56 border border-gray-200 rounded px-2 py-1" />
            <button type="button" onClick={() => { const n = new Set(sel); items.filter(x => !x.bound?.length).forEach(x => n.add(x.item_code)); set(n) }} className="border border-gray-300 rounded px-2 py-1 bg-white">보이는 것 모두 넣기 ({items.filter(x => !x.bound?.length).length})</button>
            <button type="button" onClick={() => { const n = new Set(sel); items.forEach(x => n.delete(x.item_code)); set(n) }} className="border border-gray-300 rounded px-2 py-1 bg-white">보이는 것 빼기</button>
            {!custom && d?.hiddenCustom > 0 && <span className="text-gray-400">주문품·비규격 {d.hiddenCustom}개 숨김</span>}
            {Array.from(sel).filter(c => isCustomCode(c)).length > 0 && (
              <button type="button" onClick={() => set(new Set(Array.from(sel).filter(c => !isCustomCode(c))))} className="border border-amber-300 text-amber-800 rounded px-2 py-1 bg-amber-50">
                선택에서 주문품 {Array.from(sel).filter(c => isCustomCode(c)).length}개 빼기</button>)}
            <span className="text-gray-500 ml-auto">선택 {sel.size}개</span>
          </div>
          <div className="mt-2 max-h-56 overflow-auto grid sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-0.5 bg-white rounded border border-gray-100 p-2">
            {items.map((x, i) => (
              <div key={x.item_code} onMouseDown={e => down(i, e)} onMouseEnter={() => enter(i)}
                className={`flex items-center gap-2 text-xs py-0.5 px-1 rounded cursor-pointer select-none ${sel.has(x.item_code) ? 'bg-blue-50' : 'hover:bg-gray-50'} ${x.bound?.length ? 'text-gray-400' : ''}`}>
                <input type="checkbox" className="pointer-events-none" checked={sel.has(x.item_code)} onChange={() => toggle(x.item_code)} aria-label={x.item_code} />
                <span className="font-mono">{x.item_code}</span>
                <span className={`text-[10px] px-1 rounded ${String(x.src).includes('출고') ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{x.src}</span>
                <span className="truncate text-gray-500">{x.item_name}</span>
                {x.bound?.length ? <span className="text-amber-700 whitespace-nowrap">· {x.bound.join(',')}에 묶임</span> : null}
              </div>))}
          </div>
          <p className="text-xs text-gray-400 mt-1"><b className="text-gray-600">여러 개 한 번에:</b> 누른 채로 끌면 지나간 줄이 모두 체크(또는 해제)되고, 하나를 누른 뒤 <b className="text-gray-600">Shift+클릭</b>하면 그 사이가 한 번에 바뀌어요. 단품코드는 색상을 뗀 코드라 하나로 모든 색상이 묶여요. 체크한 단품이 위 칸에 들어가요. 저장해야 반영돼요. 다른 조립 ST에 이미 묶인 단품은 회색이에요(같이 묶으면 두 조립 ST에 모두 나와요).</p>
        </>
      )}
    </div>
  )
}
