'use client'
import { Fragment, useEffect, useState } from 'react'

// 통합BOM 조회(API 허브)로 BOM 가져오기 — CSV 'BOM 데이터 등록'과 같은 표에 저장
type BomRes = { key: string; state: 'wait' | 'run' | 'ok' | 'empty' | 'err'; text: string; mats?: any[] }
const FAIL = { ok: false, kind: '서버 오류', error: '연결하지 못했어요' }

export default function BomApi() {
  const [info, setInfo] = useState<any>(null)
  const [store, setStore] = useState('')
  const [pick, setPick] = useState<Set<string>>(new Set())
  const [extra, setExtra] = useState('')
  const [res, setRes] = useState<BomRes[]>([])
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => {
    fetch('/api/admin/bom-api').then(r => r.json()).catch(() => FAIL).then(d => {
      setInfo(d)
      if (d.ok) {
        const last = localStorage.getItem('lr_bom_store')
        if (last && d.stores.some((s: any) => s.code === last)) setStore(last)   // 지난번에 고른 사업장만 다시 씀 (대신 고르지 않음)
        setPick(new Set(d.items.map((i: any) => `${i.item_code}::${i.color_code}`)))
      }
    })
  }, [])
  const extraKeys = extra.split(/[\n,]+/).map(x => x.trim().split(/[\s/]+/)).filter(x => x.length === 2 && x[0] && x[1])
    .map(([c, k]) => `${c.toUpperCase()}::${k.toUpperCase()}`)
  const keys = Array.from(new Set([...Array.from(pick), ...extraKeys]))

  async function run() {
    if (!store || !keys.length) return
    localStorage.setItem('lr_bom_store', store)
    setBusy(true); setOpen(null)
    const out: BomRes[] = keys.map(k => ({ key: k, state: 'wait', text: '대기' }))
    setRes([...out])
    for (let i = 0; i < out.length; i++) {
      out[i] = { ...out[i], state: 'run', text: '조회 중…' }; setRes([...out])
      const [item_code, color_code] = out[i].key.split('::')
      const send = () => fetch('/api/admin/bom-api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ storeCode: store, item_code, color_code }) })
        .then(r => r.json()).catch(() => FAIL)
      let d = await send()
      if (d.needsMigration) {   // 예전 DB: 중복 금지 규칙을 넣고(DB 준비) 한 번 더
        await fetch('/api/st/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => null)
        d = await send()
      }
      out[i] = !d.ok ? { ...out[i], state: 'err', text: `${d.kind}: ${d.error}${d.requestId ? ` (요청 ID ${d.requestId})` : ''}` }
        : d.empty ? { ...out[i], state: 'empty', text: '결과 없음 — 이 사업장에 BOM이 없어요 (기존 BOM은 그대로)' }
        : { ...out[i], state: 'ok', text: `BOM ${d.rows}줄 → 자재 ${d.saved}개 저장`, mats: d.materials }
      setRes([...out])
      if (!d.ok && ['키 무효', '이용 권한 없음', '설정 없음'].includes(d.kind)) {   // 다음 단품도 똑같이 실패하므로 멈춤
        for (let j = i + 1; j < out.length; j++) out[j] = { ...out[j], state: 'err', text: '멈춤 — 위 오류를 먼저 해결해 주세요' }
        setRes([...out]); break
      }
    }
    setBusy(false)
  }
  const toggle = (k: string) => { const n = new Set(pick); n.has(k) ? n.delete(k) : n.add(k); setPick(n) }
  const color = { wait: 'text-gray-400', run: 'text-blue-600', ok: 'text-green-700', empty: 'text-amber-700', err: 'text-red-600' }

  return (
    <div className="bg-white rounded-xl shadow-sm overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-100 flex items-center gap-3">
        <div className="w-8 h-8 bg-indigo-100 rounded-lg flex items-center justify-center text-indigo-700 text-xs font-bold">API</div>
        <div className="flex-1"><h2 className="text-sm font-medium text-gray-900">BOM 가져오기 — ERP 통합BOM 조회</h2>
          <p className="text-xs text-gray-400 mt-0.5">단품·색상마다 ERP BOM을 받아 현장 화면 부품 목록(아래 CSV와 같은 표)을 갱신해요. 반제품은 빼고 그 아래 자재까지 펼쳐요.</p></div>
      </div>
      <div className="p-5 space-y-3">
        {!info ? <p className="text-sm text-gray-400">사업장 목록 불러오는 중…</p> : !info.ok ? (
          <p className="text-sm text-red-600">{info.kind}: {info.error}{info.requestId ? ` (요청 ID ${info.requestId})` : ''} — 사업장 목록을 못 받아서 멈췄어요</p>
        ) : (<>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs text-gray-500">사업장
              <select value={store} onChange={e => { setStore(e.target.value); setRes([]) }} className="block mt-1 border border-gray-300 rounded-lg px-2 py-1.5 text-sm text-gray-900 min-w-[220px]">
                <option value="">— 사업장을 골라 주세요 —</option>
                {info.stores.map((s: any) => <option key={s.code} value={s.code}>{s.name} ({s.code}){s.main ? ' · 주사업장' : ''}</option>)}
              </select></label>
            <label className="text-xs text-gray-500 flex-1 min-w-[260px]">단품코드 색상 직접 넣기 <span className="text-gray-400">(한 줄에 하나, 예: ACH0015 371F)</span>
              <textarea value={extra} onChange={e => setExtra(e.target.value)} rows={1} className="block mt-1 w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm font-mono" /></label>
            <button onClick={run} disabled={busy || !store || !keys.length} className="px-4 py-2 bg-indigo-500 text-white rounded-lg text-sm disabled:bg-gray-300">{busy ? '가져오는 중…' : `${keys.length}개 가져오기`}</button>
          </div>
          {info.items.length > 0 && (
            <div>
              <div className="text-xs text-gray-500 mb-1">시양산 계획 중인 단품 {info.items.length}개
                <button onClick={() => setPick(new Set(pick.size ? [] : info.items.map((i: any) => `${i.item_code}::${i.color_code}`)))} className="ml-2 text-indigo-600">{pick.size ? '모두 빼기' : '모두 넣기'}</button></div>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {info.items.map((i: any) => { const k = `${i.item_code}::${i.color_code}`; return (
                  <label key={k} className={`text-xs border rounded px-2 py-0.5 cursor-pointer ${pick.has(k) ? 'border-indigo-300 bg-indigo-50' : 'border-gray-200 text-gray-400'}`} title={i.item_name ?? ''}>
                    <input type="checkbox" checked={pick.has(k)} onChange={() => toggle(k)} className="mr-1 align-middle" />{i.item_code} / {i.color_code}</label>) })}
              </div>
            </div>)}
          {res.length > 0 && (
            <table className="w-full text-xs border border-gray-200 rounded-lg"><tbody>{res.map(r => (<Fragment key={r.key}>
              <tr className="border-t border-gray-100">
                <td className="px-3 py-1.5 font-mono w-48">{r.key.replace('::', ' / ')}</td>
                <td className={`px-3 py-1.5 ${color[r.state]}`}>{r.text}</td>
                <td className="px-3 py-1.5 text-right w-20">{r.mats && <button onClick={() => setOpen(open === r.key ? null : r.key)} className="text-indigo-600">{open === r.key ? '접기' : '자재 보기'}</button>}</td>
              </tr>
              {open === r.key && r.mats && (
                <tr><td colSpan={3} className="px-3 pb-2"><table className="w-full">
                  <thead className="text-gray-400"><tr><th className="text-left font-normal">자재코드</th><th className="text-left font-normal">색상</th><th className="text-left font-normal">자재명</th><th className="text-left font-normal">자재구분</th><th className="text-right font-normal">소요량</th></tr></thead>
                  <tbody>{r.mats.map((m: any) => <tr key={m.code + m.color}><td className="font-mono">{m.code}</td><td className="font-mono">{m.color}</td><td>{m.name ?? '(이름 없음)'}</td><td>{m.category ?? '(미확인)'}</td><td className="text-right tabular-nums">{m.quantity ?? '(없음)'}</td></tr>)}</tbody>
                </table></td></tr>)}
            </Fragment>))}</tbody></table>)}
          <p className="text-xs text-gray-400">ERP 결과 한 줄 = BOM 트리의 구성품 1건. 자재구분은 ERP 자재계정 코드로 매겨요 (M03002 원재료 · M03003 부재료 · M03004 소모재료 · M03005 포장재료 · M03007 소모품, 그 밖의 코드는 코드 그대로).
            개발 키로 조회하는 동안은 키 주인의 ERP 권한으로 조회돼요.</p>
        </>)}
      </div>
    </div>)
}
