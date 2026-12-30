'use client'
import Link from 'next/link'
import { Fragment, useEffect, useState } from 'react'
import { api, dt, Setup, Editor } from '../st/ui'

const ymd = (s: string | null) => s ? `${s.slice(2, 4)}.${+s.slice(4, 6)}.${+s.slice(6, 8)}` : '—'

export default function Home() {
  const [d, setD] = useState<any>(null)
  const [edit, setEdit] = useState<string | null>(null)
  const load = () => api('/api/st/dashboard').then(setD)
  useEffect(() => { load() }, [])
  if (!d) return <p className="text-sm text-gray-400">불러오는 중…</p>
  if (d.needsMigration) return <Setup onDone={load} />
  if (!d.ok) return <p className="text-sm text-red-500">{d.error}</p>
  const kind = (k: string) => d.st.find((x: any) => x.kind === k) ?? { total: 0, fixed: 0 }
  const up = (k: string) => d.uploads.find((u: any) => u.kind === k)
  const Card = ({ title, children, to }: { title: string; children: any; to?: string }) => (
    <div className="bg-white rounded-xl p-4 shadow-sm">
      <div className="flex items-center mb-2"><h2 className="font-semibold text-sm">{title}</h2>{to && <Link href={to} className="ml-auto text-xs text-blue-700">열기 →</Link>}</div>
      {children}
    </div>)
  return (
    <div className="space-y-4 max-w-[1200px]">
      <div className="grid gap-4 md:grid-cols-3">
        <Card title="조립 ST" to="/admin/st"><div className="text-2xl font-semibold tabular-nums">{kind('라인 조립').fixed}<span className="text-sm text-gray-400 font-normal"> / {kind('라인 조립').total} 확정</span></div></Card>
        <Card title="가공 ST" to="/admin/equip"><div className="text-2xl font-semibold tabular-nums">{kind('공정').fixed}<span className="text-sm text-gray-400 font-normal"> / {kind('공정').total} 확정</span></div></Card>
        <Card title="데이터 최근 올림" to="/admin/data">
          <div className="text-xs space-y-1">
            {['가공비', '가공실적'].map(k => <div key={k}><span className="text-gray-500 inline-block w-16">{k === '가공실적' ? '월 가공실적' : k}</span>{up(k) ? dt(up(k).created_at) : <span className="text-amber-700">아직 없음</span>}</div>)}
            <div><span className="text-gray-500 inline-block w-16">최신 실적일</span>{ymd(d.latestRecord)}</div>
          </div>
        </Card>
      </div>

      {d.kpi && <Kpi kpi={d.kpi} onChanged={load} />}

      <Card title={`다시 확정할 것 ${d.restale.length}개 — 요소작업이 바뀌어 확정 편성을 다시 봐야 해요`}>
        {!d.restale.length ? <p className="text-xs text-gray-400">없어요</p> : (
          <table className="w-full text-sm"><tbody>{d.restale.map((r: any) => (
            <tr key={r.st_code} onClick={() => setEdit(r.st_code)} className="border-t border-gray-100 cursor-pointer hover:bg-blue-50">
              <td className="px-2 py-1.5 text-xs">{r.kind === '공정' ? '가공' : '조립'}</td><td className="px-2 py-1.5 font-mono text-xs">{r.st_code}</td>
              <td className="px-2 py-1.5">{r.name}</td><td className="px-2 py-1.5 text-xs">v{r.version_no} · {r.heads.map((h: number) => `${h}인`).join(' ')} 다시 확정</td></tr>))}</tbody></table>)}
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card title={`새 조립라인 ${d.newLines.length}개`} to="/admin/master">
          {!d.newLines.length ? <p className="text-xs text-gray-400">마지막 가공비 올리기에서 새로 나온 라인이 없어요</p>
            : d.newLines.map((l: any) => <div key={l.proc_code} className="text-sm">{l.proc_name} <span className="text-xs text-gray-500">단품 {l.products}개</span></div>)}
        </Card>
        <Card title={`설비 알림 — 새 설비 ${d.newEquips.length}개 · 3개월 넘게 실적 없음 ${d.staleEquips.length}개`} to="/admin/master">
          {d.newEquips.map((e: string) => <div key={e} className="text-sm">🆕 {e}</div>)}
          {d.staleEquips.map((e: any) => <div key={e.equip} className="text-sm text-gray-600">{e.equip} <span className="text-xs text-gray-400">{e.plant} · 마지막 {ymd(e.last_date)}</span></div>)}
          {!d.newEquips.length && !d.staleEquips.length && <p className="text-xs text-gray-400">없어요</p>}
        </Card>
      </div>
      {edit && <Editor code={edit} onClose={() => { setEdit(null); load() }} />}
    </div>
  )
}

/** ST 입력 KPI — 최근 3개월 생산한 단품(조립)·재공(가공) 중 ST가 입력·확정된 비율, 라인·설비별 미입력 목록 */
function Kpi({ kpi, onChanged }: { kpi: any[]; onChanged: () => void }) {
  const [kind, setKind] = useState('조립')
  const [open, setOpen] = useState<string | null>(null)
  const k = kpi.find(x => x.kind === kind) ?? kpi[0]
  const pct = (a: number, b: number) => b ? Math.round(a / b * 1000) / 10 : 0
  const rate = pct(k.entered, k.total), need = Math.max(0, Math.ceil(k.total * k.target / 100) - k.entered)
  async function setTarget() {
    const v = prompt(`${k.kind} ST 입력 목표 (%)`, String(k.target)); if (v == null) return
    const r = await api('/api/st/dashboard', 'PATCH', { kind: k.kind, target: Number(v) }); if (!r.ok) alert(r.error); else onChanged()
  }
  const bar = (a: number, f: number, t: number, target: number) => (
    <div className="relative h-2 bg-gray-100 rounded-full overflow-hidden w-full" title={`확정 ${f} · 입력 ${a} / 대상 ${t}`}>
      <div className="absolute inset-y-0 left-0 bg-indigo-200" style={{ width: `${pct(a, t)}%` }} />
      <div className="absolute inset-y-0 left-0 bg-indigo-600" style={{ width: `${pct(f, t)}%` }} />
      <div className="absolute inset-y-0 w-0.5 bg-red-500" style={{ left: `${target}%` }} />
    </div>)
  const link = (code: string) => k.kind === '조립' ? `/admin/st?code=${encodeURIComponent(code)}` : `/admin/equip?q=${encodeURIComponent(code)}`
  return (
    <div className="bg-white rounded-xl p-4 shadow-sm">
      <div className="flex items-center gap-2 flex-wrap mb-3">
        <h2 className="font-semibold text-sm">ST 입력 KPI</h2>
        <span className="inline-flex rounded-lg border border-gray-200 overflow-hidden">
          {kpi.map(x => <button key={x.kind} onClick={() => { setKind(x.kind); setOpen(null) }} className={`text-xs px-2.5 py-1 ${x.kind === k.kind ? 'bg-gray-800 text-white' : 'bg-white text-gray-600'}`}>{x.kind}</button>)}
        </span>
        <span className="text-xs text-gray-500">대상: {k.from ? `${k.from.slice(2, 4)}.${+k.from.slice(4, 6)}.${+k.from.slice(6, 8)}` : '—'} 이후 생산한 {k.kind === '조립' ? '단품 (생산일지_포장실적상세)' : '재공 (생산일지_가공, 제외 설비 쇼트·도장·우레탄 등 빼고)'}</span>
      </div>
      <div className="grid md:grid-cols-[260px_minmax(0,1fr)] gap-4 items-start">
        <div className="space-y-2">
          <div className="flex items-baseline gap-2"><span className="text-3xl font-semibold tabular-nums">{rate}%</span><span className="text-sm text-gray-500">입력 {k.entered.toLocaleString()} / {k.total.toLocaleString()}</span></div>
          {bar(k.entered, k.fixed, k.total, k.target)}
          <div className="text-xs text-gray-600 space-y-0.5">
            <div><span className="inline-block w-2 h-2 bg-indigo-600 rounded-sm mr-1" />확정 {k.fixed.toLocaleString()} ({pct(k.fixed, k.total)}%) <span className="inline-block w-2 h-2 bg-indigo-200 rounded-sm ml-2 mr-1" />입력만</div>
            <div><span className="inline-block w-2 h-0.5 bg-red-500 mr-1 align-middle" />목표 <b>{k.target}%</b> <button onClick={setTarget} className="text-indigo-600 ml-1">바꾸기</button>
              {need > 0 ? <span className="ml-2 text-red-700">목표까지 <b>{need.toLocaleString()}</b>개 더</span> : <span className="ml-2 text-green-700">목표 달성</span>}</div>
            <div className="text-gray-400">미입력 {(k.total - k.entered).toLocaleString()}개 · 라인 {k.lines.length}개</div>
          </div>
        </div>
        <div className="max-h-[360px] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-gray-500 sticky top-0 bg-white"><tr>
              {[k.kind === '조립' ? '조립라인' : '설비', '대상', '입력', '확정', '미입력', '입력률'].map(h => <th key={h} className={`px-2 py-1 font-medium whitespace-nowrap ${h === (k.kind === '조립' ? '조립라인' : '설비') ? 'text-left' : 'text-right'}`}>{h}</th>)}
              <th className="px-2 py-1 w-40" /></tr></thead>
            <tbody>{k.lines.map((l: any) => { const r = pct(l.entered, l.total); return (<Fragment key={l.line}>
              <tr onClick={() => setOpen(open === l.line ? null : l.line)} className={`border-t border-gray-100 cursor-pointer hover:bg-blue-50 ${open === l.line ? 'bg-blue-50' : ''}`}>
                <td className="px-2 py-1 text-xs whitespace-nowrap">{l.line}</td>
                <td className="px-2 py-1 text-right tabular-nums">{l.total}</td>
                <td className="px-2 py-1 text-right tabular-nums">{l.entered}</td>
                <td className="px-2 py-1 text-right tabular-nums text-indigo-700">{l.fixed}</td>
                <td className={`px-2 py-1 text-right tabular-nums ${l.total - l.entered ? 'text-red-700 font-semibold' : 'text-gray-300'}`}>{l.total - l.entered}</td>
                <td className={`px-2 py-1 text-right tabular-nums ${r >= k.target ? 'text-green-700' : ''}`}>{r}%</td>
                <td className="px-2 py-1">{bar(l.entered, l.fixed, l.total, k.target)}</td>
              </tr>
              {open === l.line && <tr><td colSpan={7} className="px-3 py-2 bg-gray-50">
                {!l.missing.length ? <p className="text-xs text-gray-400">미입력 없어요</p> : (
                  <div className="text-xs"><div className="text-gray-500 mb-1">ST 미입력 (없거나 0초) {k.kind === '조립' ? '단품 (최근 3개월 생산량 많은 순)' : '재공 (최근 생산 순)'}{l.total - l.entered > l.missing.length ? ` — ${l.missing.length}개만` : ''}</div>
                    <div className="grid sm:grid-cols-2 gap-x-4">{l.missing.map((m: any) => (
                      <Link key={m.code} href={link(m.code)} className="flex gap-2 py-0.5 hover:underline"><span className="font-mono text-indigo-700">{m.code}</span>
                        <span className="text-gray-600 truncate">{m.name ?? ''}</span><span className="ml-auto text-gray-400 tabular-nums whitespace-nowrap">{m.qty != null ? `${Math.round(m.qty).toLocaleString()}개 · ` : ''}{ymd(m.last_date)}</span></Link>))}</div></div>)}
              </td></tr>}
            </Fragment>) })}</tbody>
          </table>
        </div>
      </div>
    </div>)
}
