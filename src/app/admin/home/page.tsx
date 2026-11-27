'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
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
      <h1 className="text-lg font-semibold">오늘 현황</h1>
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
