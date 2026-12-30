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
      <p className="text-sm text-gray-500">데이터링크에서 쿼리를 실행해 받은 CSV를 그대로 올려요. 쿼리는 아래 [데이터 가져오기 안내]에서 복사할 수 있어요. (ERP API는 나중에 연결)</p>
      <div className="bg-white rounded-xl p-5 shadow-sm grid gap-6 md:grid-cols-2">
        <div><div className="text-sm font-semibold mb-2">① 가공비 <span className="text-xs text-gray-400 font-normal">월 1회 · 신제품 등록 때</span></div><ProcImport onDone={loadLogs} /></div>
        <div><div className="text-sm font-semibold mb-2">② 월 가공실적 <span className="text-xs text-gray-400 font-normal">월 1회 · 가공비 다음에</span></div><EquipImport onDone={loadLogs} /></div>
      </div>
      <PackImport onDone={loadLogs} />
      <CodePanel onChanged={() => {}} />
      <MasterImport />
      <DataGuide />
      <div className="bg-white rounded-xl p-5 shadow-sm">
        <h2 className="font-semibold text-sm mb-2">올리기 이력</h2>
        {!logs ? <p className="text-xs text-gray-400">불러오는 중…</p> : !logs.length ? <p className="text-xs text-gray-400">아직 없어요</p> : (
          <table className="w-full text-sm"><tbody>{logs.map((l, i) => (
            <tr key={i} className="border-t border-gray-100">
              <td className="px-2 py-1.5 text-xs whitespace-nowrap">{dt(l.created_at)} {new Date(l.created_at).toTimeString().slice(0, 5)}</td>
              <td className="px-2 py-1.5 text-xs">{l.kind === '가공실적' ? '월 가공실적' : l.kind === '조립실적' ? '조립 실적(포장실적상세)' : l.kind}</td>
              <td className="px-2 py-1.5 text-xs text-gray-500">{l.file_name}</td>
              <td className="px-2 py-1.5 text-xs text-gray-500">{l.summary ? `${l.summary.rows?.toLocaleString()}행 · ${l.kind === '조립실적' ? '단품-라인' : '재공-설비'} ${l.summary.links?.toLocaleString()}건${l.summary.new_equips?.length ? ` · 새 설비 ${l.summary.new_equips.length}` : ''}` : ''}</td>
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
    const c = [ix('제품코드'), ix('색상'), ix('설비명'), ix('생산처'), ix('부품명'), ix('건수'), ix('최근생산일'), ix('공정명'), ix('기준인원'), ix('표준시간'), ix('생산량')]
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

// 조립 실적(데이터링크 생산일지_포장실적상세 PRS0010) → 단품·색상·조립라인별 최근 기준인원·표준시간 = 조립 ERP 기준
function PackImport({ onDone }: { onDone: () => void }) {
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    setBusy(true); setMsg('파일 읽는 중…')
    const rows = parseDelimited(decodeFile(await f.arrayBuffer()))
    const h = (rows[0] ?? []).map(x => x.replace(/^\uFEFF/, '').trim())
    const c = ['제품코드', '색상', '생산라인', '건수', '생산량', '최근생산일', '기준인원', '표준시간'].map(n => h.indexOf(n))
    if (c[0] < 0 || c[2] < 0 || c[7] < 0) { setBusy(false); setMsg('조립 실적 쿼리 결과 파일이 아니에요 (제품코드·생산라인·표준시간 열 필요)'); return }
    const data = rows.slice(1).filter(r => r[c[0]] && r[c[2]]).map(r => c.map(i => (i >= 0 ? r[i] ?? '' : '')))
    if (!data.length) { setBusy(false); setMsg('넣을 행이 없어요'); return }
    setMsg(`올리는 중… ${data.length.toLocaleString()}행`)
    const send = () => api('/api/st/pack', 'POST', { file_name: f.name, rows: data })
    let r = await send()
    if (r.needsMigration) { await api('/api/st/setup', 'POST', {}); r = await send() }   // 예전 DB: 조립 실적 표를 만들고 한 번 더
    setBusy(false)
    if (!r.ok) { setMsg(r.error ?? '저장 실패'); return }
    setMsg(`완료: ${r.summary.rows.toLocaleString()}행 → 단품·색상·라인 ${r.summary.links.toLocaleString()}건`)
    onDone()
  }
  return (
    <div className="bg-white rounded-xl p-5 shadow-sm">
      <div className="text-sm font-semibold mb-2">⑤ 조립 실적 (생산일지_포장실적상세) <span className="text-xs text-gray-400 font-normal">데이터링크 · 월 1회</span></div>
      <label className={`inline-block text-white rounded-lg px-4 py-2 text-sm cursor-pointer ${busy ? 'bg-gray-400' : 'bg-indigo-500'}`}>조립 실적 CSV 올리기
        <input type="file" accept=".csv,.txt" onChange={onFile} disabled={busy} className="hidden" /></label>
      <p className="text-xs text-gray-500 mt-1">단품·색상·조립라인별 <b>가장 최근 실적의 기준인원·표준작업시간</b>을 조립 ERP 기준으로 남겨요. 단품별 ST의 조립 칸에 앱 확정 편성과 나란히 보여요. 같은 기간을 다시 올려도 겹치지 않아요.</p>
      {msg && <p className="text-xs text-gray-700 mt-1">{msg}</p>}
    </div>
  )
}

// 시디즈 사별단품마스터목록(데이터링크 CSV, 엑셀도 됨) → 상/제품구분. 시리즈별 ST 점검표가 '제품'만 집계해요
function MasterImport() {
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    setBusy(true); setMsg('파일 읽는 중…')
    const buf = await f.arrayBuffer()
    let sheets: any[][][]
    if (/\.(xlsx|xls)$/i.test(f.name)) {   // 엑셀: 행이 많으면 시트가 여러 개로 나뉘어 있음
      const XLSX = await import('xlsx')
      const wb = XLSX.read(buf, { type: 'array' })
      sheets = wb.SheetNames.map(n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' }) as any[][])
    } else sheets = [parseDelimited(decodeFile(buf))]   // 데이터링크 CSV (UTF-8/UTF-16/EUC-KR)
    const out: [string, string, string, string][] = []
    for (const rows of sheets) {
      const clean = (x: any) => String(x).replace(/^﻿/, '').trim()
      const hi = rows.slice(0, 10).findIndex(r => r.some(x => clean(x) === '단품코드') && r.some(x => clean(x) === '상/제품구분'))
      if (hi < 0) continue
      const h = rows[hi].map(clean), c = h.indexOf('단품코드'), t = h.indexOf('상/제품구분'), col = h.indexOf('단품색상'), u = h.indexOf('사용구분')
      for (const r of rows.slice(hi + 1)) if (r[c] && r[t]) out.push([String(r[c]).trim(), String(r[t]).trim(), col >= 0 ? String(r[col] ?? '').trim() : '', u >= 0 ? String(r[u] ?? '').trim() : ''])
    }
    if (!out.length) { setBusy(false); setMsg('단품코드·상/제품구분 열을 찾지 못했어요. 사별단품마스터목록 파일인지 확인해 주세요'); return }
    for (let i = 0; i < out.length; i += 20000) {
      setMsg(`올리는 중… ${Math.min(i + 20000, out.length).toLocaleString()}/${out.length.toLocaleString()}행`)
      const send = () => api('/api/st/codes', 'PUT', { rows: out.slice(i, i + 20000), reset: i === 0 })
      let r = await send()
      if (r.needsMigration) { await api('/api/st/setup', 'POST', {}); r = await send() }
      if (!r.ok) { setBusy(false); setMsg(r.error ?? '저장 실패'); return }
    }
    const goods = new Set(out.filter(r => r[1] === '제품').map(r => r[0].toUpperCase().split('-')[0])).size
    setBusy(false); setMsg(`완료: ${out.length.toLocaleString()}행 · 제품 단품코드 ${goods.toLocaleString()}개`)
  }
  return (
    <div className="bg-white rounded-xl p-5 shadow-sm">
      <div className="text-sm font-semibold mb-2">④ 사별단품마스터목록 <span className="text-xs text-gray-400 font-normal">데이터링크 · 신제품이 생길 때</span></div>
      <label className={`inline-block text-white rounded-lg px-4 py-2 text-sm cursor-pointer ${busy ? 'bg-gray-400' : 'bg-indigo-500'}`}>사별단품마스터 CSV 올리기
        <input type="file" accept=".xlsx,.xls,.csv" onChange={onFile} disabled={busy} className="hidden" /></label>
      <p className="text-xs text-gray-500 mt-1">데이터링크에서 받은 시디즈 사별단품마스터목록의 <b>상/제품구분</b>을 읽어, 시리즈별 ST 점검표에서 <b>제품</b>만 세요 (상품은 제외). <b>단품색상·사용구분</b>(사용/개발/단종)도 받아 단품별 ST에서 색상을 거를 수 있어요. 올릴 때마다 전체를 바꿔요.</p>
      {msg && <p className="text-xs text-gray-700 mt-1">{msg}</p>}
    </div>
  )
}
