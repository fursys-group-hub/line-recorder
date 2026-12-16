'use client'
import { useState } from 'react'
import BomApi from './BomApi'
import QuickPlan from './QuickPlan'

function StatusBadge({ s }: { s:string }) {
  const map: Record<string,string> = { idle:'', parsing:'분석 중...', preview:'미리보기', uploading:'업로드 중...', done:'완료', error:'오류' }
  const color: Record<string,string> = { done:'text-green-700 bg-green-50', error:'text-red-700 bg-red-50', parsing:'text-blue-700 bg-blue-50', uploading:'text-blue-700 bg-blue-50', preview:'text-gray-700 bg-gray-100' }
  if(s==='idle') return null
  return <span className={`text-xs px-2 py-0.5 rounded font-medium ${color[s]}`}>{map[s]}</span>
}

export default function ImportPage() {
  const [planStatus,setPlanStatus]=useState('idle'); const [planRows,setPlanRows]=useState<any[]>([]); const [planMsg,setPlanMsg]=useState(''); const [planKind,setPlanKind]=useState<'assembly'|'process'|''>('')
  const [fromFile,setFromFile]=useState<{rows:any[];n:number}>()

  async function parsePlans(file:File) {
    setPlanStatus('parsing'); setPlanMsg(''); setPlanKind('')
    try {
      const XLSX=await import('xlsx'); const buf=await file.arrayBuffer(); const wb=XLSX.read(buf,{type:'array',cellDates:true}); const ws=wb.Sheets[wb.SheetNames[0]]
      const raw:any[]=XLSX.utils.sheet_to_json(ws,{defval:null})
      // 엑셀 날짜는 이 PC 시간대 자정으로 읽힘 → toISOString(UTC)을 쓰면 하루 앞당겨지므로 그 날짜 그대로 씀
      const toDate=(v:any)=>v?(v instanceof Date?`${v.getFullYear()}-${String(v.getMonth()+1).padStart(2,'0')}-${String(v.getDate()).padStart(2,'0')}`:String(v).slice(0,10)):''
      // 가공 파일은 '부품코드' 컬럼, 조립 파일은 '품목코드' 컬럼으로 자동 구분
      const isProcess = raw.length>0 && raw.some(r=>r['부품코드'])
      let rows:any[]
      if (isProcess) {
        rows=raw.filter(r=>r['부품코드']&&r['부품코드']!=='Total').map(r=>({
          item_code:String(r['부품코드']??'').trim(), color_code:String(r['부품색상']??'').trim(), item_name:String(r['부품명']??'').trim(),
          // 가공: 생산라인=작업설비(공정), line_code=현공정
          production_line:String(r['작업설비']??'').trim(), line_code:String(r['현공정']??'').trim(),
          pack_plan_date:toDate(r['투입일자']), first_pack_date:toDate(r['최초투입일자']),
          plan_qty:parseInt(r['계획량'])||0, partner:String(r['청구자']??'').trim(),
          shift:String(r['SHIFT_가공']??r['SHIFT_포장']??'').trim(), lot_number:String(r['Lotno']??'').trim(),
        })).filter(r=>r.item_code)
        setPlanKind('process')
      } else {
        rows=raw.filter(r=>r['품목코드']&&r['품목코드']!=='Total').map(r=>({
          item_code:String(r['품목코드']??'').trim(), color_code:String(r['색상']??'').trim(), item_name:String(r['단품명칭']??'').trim(),
          production_line:String(r['생산라인']??'').trim(), line_code:String(r['생산라인코드']??'').trim(),
          pack_plan_date:toDate(r['포장계획일']), first_pack_date:toDate(r['최초포장계획일']),
          plan_qty:parseInt(r['계획량'])||0, partner:String(r['협력사']??'').trim(), shift:String(r['Shift']??'').trim(), lot_number:String(r['Lot번호']??'').trim(),
        })).filter(r=>r.item_code)
        // 조립 계획은 아래 '계획 직접 입력' 칸으로 넘겨 BOM을 풀고 재공 가공 계획까지 같이 등록
        setFromFile({rows,n:Date.now()}); setPlanStatus('done'); setPlanMsg(`조립 계획 ${rows.length}줄을 아래 'BOM 풀어 조립·가공 계획 만들기'로 넘겼어요 — 표를 확인하고 등록해 주세요`)
        return
      }
      setPlanRows(rows); setPlanStatus('preview')
    } catch(e:any){ setPlanStatus('error'); setPlanMsg('파싱 오류: '+e.message) }
  }

  async function uploadPlans() {
    setPlanStatus('uploading')
    const send=()=>fetch('/api/admin/import-plans',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(planRows)}).then(r=>r.json())
    let data=await send()
    if(data.needsMigration){ await fetch('/api/st/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}).catch(()=>null); data=await send() }   // 예전 DB: 계획 표 설정을 넣고 한 번 더
    if(data.ok){
      setPlanStatus('done'); setPlanMsg(`${data.inserted}건 등록 완료`)
    }
    else{ setPlanStatus('error'); setPlanMsg(data.error) }
  }

  return (
    <div className="space-y-6">

      {/* XLS */}
      <div className="bg-white rounded-xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center gap-3">
          <div className="w-8 h-8 bg-green-100 rounded-lg flex items-center justify-center text-green-700 text-sm font-bold">XL</div>
          <div className="flex-1"><h2 className="text-sm font-medium text-gray-900">생산 계획 등록 <span className="text-xs font-normal text-gray-400">(조립·가공 자동 감지)</span></h2><p className="text-xs text-gray-400 mt-0.5">조립/가공 계획 .xls·.xlsx 파일 업로드 — 부품코드 유무로 자동 구분. 조립 계획은 BOM을 풀어 재공 가공 계획까지 만들어요</p></div>
          {planKind&&(planStatus==='preview'||planStatus==='uploading')&&<span className={`text-xs px-2 py-0.5 rounded font-medium ${planKind==='process'?'bg-orange-50 text-orange-700':'bg-green-50 text-green-700'}`}>{planKind==='process'?'가공':'조립'}</span>}
          <StatusBadge s={planStatus} />
        </div>
        <div className="p-5 space-y-4">
          {(planStatus==='idle'||planStatus==='error')&&(
            <div>
              <label className="flex items-center gap-2 px-4 py-2.5 border-2 border-dashed border-gray-300 rounded-xl text-sm text-gray-500 hover:border-green-400 hover:text-green-700 transition-colors w-full justify-center cursor-pointer">XLS·XLSX 파일 선택
                <input type="file" accept=".xls,.xlsx" className="hidden" onChange={e=>{ const f=e.target.files?.[0]; e.target.value=''; if(f) parsePlans(f) }} /></label>
              {planMsg&&<p className="text-xs text-red-600 mt-2">{planMsg}</p>}
            </div>
          )}
          {planStatus==='parsing'&&<p className="text-sm text-blue-600">파일 분석 중...</p>}
          {planStatus==='done'&&<div className="flex items-center gap-3"><span className="text-sm text-green-700 font-medium">✓ {planMsg}</span><button onClick={()=>{setPlanStatus('idle');setPlanRows([]);setPlanMsg('');setPlanKind('')}} className="text-xs text-gray-400 hover:text-gray-600">다시 업로드</button></div>}
          {(planStatus==='preview'||planStatus==='uploading')&&(
            <div>
              <div className="overflow-x-auto border border-gray-200 rounded-lg mb-3">
                <table className="text-xs w-full">
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>{(planKind==='process'?['부품코드','색상','부품명','생산라인(설비)','투입일자','계획량','Shift','Lot']:['품목코드','색상','단품명칭','생산라인','포장계획일','계획량','Shift','Lot번호']).map(h=><th key={h} className="px-3 py-2 text-left text-gray-500 font-medium whitespace-nowrap">{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {planRows.slice(0,8).map((r,i)=>(
                      <tr key={i} className="hover:bg-gray-50">
                        <td className="px-3 py-2 font-mono font-medium">{r.item_code}</td><td className="px-3 py-2 font-mono">{r.color_code}</td>
                        <td className="px-3 py-2 max-w-32 truncate">{r.item_name}</td><td className="px-3 py-2 whitespace-nowrap">{r.production_line}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{r.pack_plan_date}</td><td className="px-3 py-2 text-right">{r.plan_qty}</td>
                        <td className="px-3 py-2">{r.shift}</td><td className="px-3 py-2 font-mono">{r.lot_number}</td>
                      </tr>
                    ))}
                    {planRows.length>8&&<tr><td colSpan={8} className="px-3 py-2 text-gray-400 text-center">... 외 {planRows.length-8}건</td></tr>}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between">
                <p className="text-sm text-gray-600">총 <strong>{planRows.length}건</strong> 등록 예정</p>
                <div className="flex gap-2">
                  <button onClick={()=>{setPlanStatus('idle');setPlanRows([])}} className="px-3 py-1.5 border border-gray-200 rounded-lg text-xs text-gray-600 hover:bg-gray-50">취소</button>
                  <button onClick={uploadPlans} disabled={planStatus==='uploading'} className="px-4 py-1.5 bg-green-800 text-white rounded-lg text-xs font-medium disabled:bg-gray-400">{planStatus==='uploading'?'등록 중...':'등록 확정'}</button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <QuickPlan fromFile={fromFile} />
      <BomApi />
    </div>
  )
}
