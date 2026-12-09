'use client'
import { useEffect, useState } from 'react'
import { api, dt, decodeFile, parseDelimited, ProcImport, CodePanel, DataGuide, Setup } from '../st/ui'

// 기준정보 > 데이터 올리기: ① 가공비 ② 월 가공실적 ③ 출고량(단품↔시리즈) + 쿼리 안내 + 올리기 이력
export default function DataPage() {
  const [logs, setLogs] = useState<any[] | null>(null)
  const [need, setNeed] = useState(false)
  const loadLogs = async () => { const r = await api('/api/st/equip?logs=1'); if (r.needsMigration) setNeed(true); else setLogs(r.logs ?? []) }
  useEffect(() => { loadLogs() }, [])
  if (need) return <Setup onDone={() => { setNeed(false); loadLogs() }} />
  return (
    <div className="space-y-4 max-w-[1100px]">
      <h1 className="text-lg font-semibold">데이터 올리기</h1>
      <p className="text-sm text-gray-500">데이터링크에서 쿼리를 실행해 받은 CSV를 그대로 올려요. 쿼리는 아래 [데이터 가져오기 안내]에서 복사할 수 있어요. (ERP API는 나중에 연결)</p>
      <div className="bg-white rounded-xl p-5 shadow-sm grid gap-6 md:grid-cols-2">
        <div><div className="text-sm font-semibold mb-2">① 가공비 <span className="text-xs text-gray-400 font-normal">월 1회 · 신제품 등록 때</span></div><ProcImport onDone={loadLogs} /></div>
        <div><div className="text-sm font-semibold mb-2">② 월 가공실적 <span className="text-xs text-gray-400 font-normal">월 1회 · 가공비 다음에</span></div><EquipImport onDone={loadLogs} /></div>
      </div>
      <CodePanel onChanged={() => {}} />
      <DataGuide />
      <div className="bg-white rounded-xl p-5 shadow-sm">
        <h2 className="font-semibold text-sm mb-2">올리기 이력</h2>
        {!logs ? <p className="text-xs text-gray-400">불러오는 중…</p> : !logs.length ? <p className="text-xs text-gray-400">아직 없어요</p> : (
          <table className="w-full text-sm"><tbody>{logs.map((l, i) => (
            <tr key={i} className="border-t border-gray-100">
              <td className="px-2 py-1.5 text-xs whitespace-nowrap">{dt(l.created_at)} {new Date(l.created_at).toTimeString().slice(0, 5)}</td>
              <td className="px-2 py-1.5 text-xs">{l.kind === '가공실적' ? '월 가공실적' : l.kind}</td>
              <td className="px-2 py-1.5 text-xs text-gray-500">{l.file_name}</td>
              <td className="px-2 py-1.5 text-xs text-gray-500">{l.summary ? `${l.summary.rows?.toLocaleString()}행 · 재공-설비 ${l.summary.links?.toLocaleString()}건${l.summary.new_equips?.length ? ` · 새 설비 ${l.summary.new_equips.length}` : ''}` : ''}</td>
            </tr>))}</tbody></table>)}
      </div>
    </div>
  )
}

function EquipImport({ onDone }: { onDone: () => void }) {
  const [msg, setMsg] = useState<React.ReactNode>('')
  const [busy, setBusy] = useState(false)
  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    setBusy(true); setMsg('파일 읽는 중…')
    const rows = parseDelimited(decodeFile(await f.arrayBuffer()))
    const h = (rows[0] ?? []).map(x => x.replace(/^﻿/, '').trim())
    const ix = (n: string) => h.indexOf(n)
    const c = [ix('제품코드'), ix('색상'), ix('설비명'), ix('생산처'), ix('부품명'), ix('건수'), ix('최근생산일'), ix('공정명'), ix('기준인원'), ix('표준시간')]
    if (c[0] < 0 || c[2] < 0 || c[4] < 0) {
      setBusy(false)
      setMsg(h.includes('단품(재공)코드') ? '가공비 파일로 보여요 — 왼쪽 ① 가공비에 올려 주세요' : '월 가공실적 쿼리 결과 파일이 아니에요 (제품코드·설비명·부품명 열 필요)')
      return
    }
    const data = rows.slice(1).filter(r => r[c[0]] && r[c[2]]).map(r => c.map(i => (i >= 0 ? r[i] ?? '' : '')))
    if (!data.length) { setBusy(false); setMsg('넣을 행이 없어요'); return }
    setMsg(`올리는 중… ${data.length.toLocaleString()}행`)
    const r = await api('/api/st/equip', 'POST', { file_name: f.name, rows: data })
    setBusy(false)
    if (!r.ok) { setMsg(r.error ?? '저장 실패'); return }
    const s = r.summary
    setMsg(<span>완료: {s.rows.toLocaleString()}행 → 재공-설비 연결 {s.links.toLocaleString()}건
      {s.unlinked_rows ? <> · 재공을 못 찾은 행 {s.unlinked_rows.toLocaleString()}개{s.unknown_product_rows ? ` (가공비에 없는 제품 ${s.unknown_product_rows.toLocaleString()})` : ''}</> : ''}
      {s.new_equips.length ? <> · <b>새 설비 {s.new_equips.length}개</b>: {s.new_equips.slice(0, 8).join(', ')}{s.new_equips.length > 8 ? ' …' : ''}</> : ''}</span>)
    onDone()
  }
  return (
    <div>
      <label className={`inline-block text-white rounded-lg px-4 py-2 text-sm cursor-pointer ${busy ? 'bg-gray-400' : 'bg-indigo-500'}`}>월 가공실적 CSV 올리기
        <input type="file" accept=".csv,.txt" onChange={onFile} disabled={busy} className="hidden" /></label>
      <p className="text-xs text-gray-500 mt-1">재공이 거치는 설비를 연결하고, 새 설비·실적 끊긴 설비를 찾아요. 같은 기간을 다시 올려도 겹치지 않아요.</p>
      {msg && <p className="text-xs text-gray-700 mt-1">{msg}</p>}
    </div>
  )
}
