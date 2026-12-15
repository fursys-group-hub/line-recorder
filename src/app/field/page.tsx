'use client'
import { useState, useEffect, useRef, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { DEFECT_TYPES } from '@/lib/config'

type Mode = 'quick'
type Plan = { id:string; item_code:string; color_code:string; item_name:string; production_line:string; pack_plan_date:string; plan_qty:number; shift:string; lot_number:string; status:string }
type Material = { id:string; material_code:string; material_color:string; material_name:string; material_category:string }

function Section({ title, children, accent }: { title:string; children:React.ReactNode; accent?:string }) {
  return (
    <div className={`bg-white rounded-2xl mx-3 mt-3 p-4 shadow-sm ${accent?`border-l-4 ${accent}`:''}`}>
      <p className="text-xs font-medium text-gray-400 uppercase tracking-widest mb-3">{title}</p>
      {children}
    </div>
  )
}
function Counter({ label, value, onChange, min=0, max=9999, hl }: { label:string; value:number; onChange:(v:number)=>void; min?:number; max?:number; hl?:string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-gray-500 text-center mb-2">{label}</p>
      <div className="flex items-center gap-1">
        <button className="counter-btn bg-red-50 text-red-600 flex-shrink-0" onClick={()=>onChange(Math.max(min,value-1))}>−</button>
        <input type="number" value={value} min={min} max={max}
          onChange={e=>onChange(Math.max(min,Math.min(max,parseInt(e.target.value)||0)))}
          className={`min-w-0 w-full text-center text-2xl font-medium border-2 rounded-xl py-2 focus:outline-none ${hl||'border-gray-200 focus:border-green-700'}`} />
        <button className="counter-btn bg-green-50 text-green-700 flex-shrink-0" onClick={()=>onChange(Math.min(max,value+1))}>＋</button>
      </div>
    </div>
  )
}
// 업로드 전 브라우저에서 리사이즈+JPEG 압축 (긴 변 1600px, 품질 0.7)
async function compressImage(file: File, maxDim=1600, quality=0.7): Promise<Blob> {
  if(!file.type.startsWith('image/')) return file
  const bitmap = await createImageBitmap(file).catch(()=>null)
  if(!bitmap) return file
  let { width, height } = bitmap
  if(width>maxDim || height>maxDim){
    const scale = maxDim/Math.max(width,height)
    width=Math.round(width*scale); height=Math.round(height*scale)
  }
  const canvas=document.createElement('canvas'); canvas.width=width; canvas.height=height
  const ctx=canvas.getContext('2d'); if(!ctx) return file
  ctx.drawImage(bitmap,0,0,width,height); bitmap.close?.()
  const blob: Blob|null = await new Promise(res=>canvas.toBlob(res,'image/jpeg',quality))
  // 압축 결과가 원본보다 크면 원본 사용 (이미 작은 파일 보호)
  return (blob && blob.size < file.size) ? blob : file
}

function PhotoUpload({ photos, onPhotos }: { photos:{path:string;url:string}[]; onPhotos:(p:{path:string;url:string}[])=>void }) {
  const fileRef=useRef<HTMLInputElement>(null); const slotRef=useRef(0); const MAX=5
  const [uploading,setUploading]=useState(false)
  async function handleFile(e:React.ChangeEvent<HTMLInputElement>) {
    const file=e.target.files?.[0]; if(!file)return
    setUploading(true)
    try {
      const blob=await compressImage(file)
      const formData=new FormData()
      formData.append('file',blob,'photo.jpg')
      const res=await fetch('/api/upload',{method:'POST',body:formData})
      const data=await res.json()
      if(!data.ok) throw new Error(data.error)
      const next=[...photos]; next[slotRef.current]={path:data.path,url:data.url}; onPhotos(next)
    } catch(err){ alert('사진 업로드 실패. 다시 시도해주세요.') }
    setUploading(false); e.target.value=''
  }
  function del(i:number){ const next=[...photos]; next.splice(i,1); onPhotos(next) }
  return (
    <div>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFile} />
      <div className="grid grid-cols-4 gap-2">
        {Array.from({length:Math.min(MAX,photos.length+1)}).map((_,i)=>{
          const src=photos[i]
          return src?(
            <div key={i} className="relative aspect-square rounded-xl overflow-hidden bg-black border-2 border-green-200">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src.url} alt="" className="w-full h-full object-cover" />
              <button onClick={()=>del(i)} className="absolute top-1 right-1 w-5 h-5 bg-black/60 text-white rounded-full text-xs flex items-center justify-center">×</button>
            </div>
          ):(
            <button key={i} onClick={()=>{ slotRef.current=i; fileRef.current?.click() }} disabled={uploading}
              className="aspect-square rounded-xl border-2 border-dashed border-gray-300 flex flex-col items-center justify-center text-gray-400 hover:border-green-500 hover:text-green-600 transition-colors bg-gray-50 disabled:opacity-50">
              {uploading&&i===photos.length?<span className="text-xs">올리는 중...</span>:<><span className="text-xl mb-0.5">+</span><span className="text-xs">추가</span></>}
            </button>
          )
        })}
      </div>
      <p className="text-xs text-gray-400 text-center mt-2">카메라 촬영 또는 갤러리 · 최대 {MAX}장</p>
    </div>
  )
}

function RecordForm() {
  const router=useRouter(); const params=useSearchParams(); const lineParam=params.get('line')
  // 신제품은 불량만 기록 (2026-11-27): ST는 영상 + AI 분석으로 관리자 화면에서, 로트 마감·스톱워치 없음
  const mode: Mode='quick'
  const [plans,setPlans]=useState<Plan[]>([]); const [selPlan,setSelPlan]=useState<Plan|null>(null)
  const [kind,setKind]=useState<'불량'|'개선 요청'>('불량')   // 이슈 구분 (2026-12-15)
  const isDefect=kind==='불량'
  const [defectQty,setDefectQty]=useState(0)
  const [defects,setDefects]=useState<string[]>([]); const [materials,setMaterials]=useState<Material[]>([])
  const [selMats,setSelMats]=useState<string[]>([])
  const [photos,setPhotos]=useState<{path:string;url:string}[]>([])
  const [videos,setVideos]=useState<{url:string;desc:string}[]>([{url:'',desc:''}])
  const [memo,setMemo]=useState('')
  const [submitting,setSubmitting]=useState(false); const [plansLoading,setPlansLoading]=useState(true)
  const [showCompleted,setShowCompleted]=useState(false)
  const [now,setNow]=useState(new Date())
  const todayStr = `${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}-${String(new Date().getDate()).padStart(2,'0')}`
  const [dateFrom,setDateFrom]=useState(todayStr)
  const [dateTo,setDateTo]=useState(todayStr)
  const [filterLine,setFilterLine]=useState('')

  useEffect(()=>{ const t=setInterval(()=>setNow(new Date()),1000); return ()=>clearInterval(t) },[])
  useEffect(()=>{ loadPlans() },[dateFrom,dateTo])
  useEffect(()=>{ if(selPlan){ loadBom(selPlan.item_code,selPlan.color_code); setSelMats([]) } },[selPlan])

  async function loadPlans() {
    setPlansLoading(true)
    const params=new URLSearchParams()
    if(dateFrom&&dateTo) { params.set('dateFrom',dateFrom); params.set('dateTo',dateTo) }
    if(lineParam) params.set('line',lineParam)
    const res=await fetch(`/api/plans?${params.toString()}`)
    const p=res.ok?await res.json():[]
    setPlans(p)
    setPlansLoading(false)
  }

  const allLines = Array.from(new Set(plans.map(p=>p.production_line).filter(Boolean))).sort()
  const visiblePlans = plans.filter(p=> p.status!=='completed' && (filterLine===''||p.production_line===filterLine))
  const completedPlans = plans.filter(p=> p.status==='completed' && (filterLine===''||p.production_line===filterLine))

  // selPlan은 항상 "현재 화면에 보이는 계획" 중 하나여야 한다.
  // (목록 재조회·라인 필터 변경 시 숨겨진/삭제된 계획이 선택된 채로 남아 오기록되는 것 방지)
  useEffect(()=>{
    const vis = plans.filter(p=> p.status!=='completed' && (filterLine===''||p.production_line===filterLine))
    if(!selPlan || !vis.some(p=>p.id===selPlan.id)){
      const first = vis[0] ?? null
      setSelPlan(first)
    }
  },[plans,filterLine])
  async function loadBom(itemCode:string,colorCode:string) {
    const res=await fetch(`/api/bom?item_code=${encodeURIComponent(itemCode)}&color_code=${encodeURIComponent(colorCode)}`)
    const data=res.ok?await res.json():[]
    setMaterials(data as Material[])
  }
  function toggleDefect(k:string){ setDefects(p=>p.includes(k)?p.filter(d=>d!==k):[...p,k]) }
  function toggleMat(key:string){ setSelMats(p=>p.includes(key)?p.filter(c=>c!==key):[...p,key]) }
  function matKey(m:Material){ return `${m.material_code}::${m.material_color}` }
  const matByCat=materials.reduce((acc,m)=>{ const c=m.material_category||'기타'; if(!acc[c])acc[c]=[]; acc[c].push(m); return acc },{} as Record<string,Material[]>)

  async function handleSubmit() {
    if(!selPlan){ alert('제품을 선택해주세요'); return }
    // 선택된 계획이 현재 화면 목록에 없으면(숨김/삭제/필터 불일치) 오기록 방지
    if(!visiblePlans.some(p=>p.id===selPlan.id)){
      alert('선택한 계획이 현재 목록에 없습니다. 제품을 다시 선택해주세요.'); return
    }
    setSubmitting(true)
    const send=()=>fetch('/api/record',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({ mode, issue_kind:kind, plan_id:selPlan.id, item_code:selPlan.item_code, color_code:selPlan.color_code,
        item_name:selPlan.item_name, production_line:selPlan.production_line, shift:selPlan.shift,
        input_qty:null, good_qty:null,
        defect_qty:isDefect?(defectQty||null):null, defect_types:defects, defect_materials:selMats,
        st_seconds:null, photo_urls:photos.map(p=>p.path),
        video_url:videos.some(v=>v.url.trim())?JSON.stringify(videos.filter(v=>v.url.trim())):null,
        memo:memo||null})}).then(r=>r.json()).catch(()=>({ok:false}))
    let data=await send()
    if(data.needsMigration){ await fetch('/api/st/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}).catch(()=>null); data=await send() }   // 예전 DB: 이슈 구분 칸을 넣고 한 번 더
    if(data.ok){
      const q=new URLSearchParams({ mode, kind, item_code:selPlan.item_code, color_code:selPlan.color_code,
        item_name:selPlan.item_name, line:selPlan.production_line,
        defect:isDefect?String(defectQty):'', defects:defects.join(','), photos:String(photos.length) })
      router.push('/done?'+q.toString())
    } else { alert('저장 실패. 다시 시도해주세요.') }
    setSubmitting(false)
  }

  return (
    <div className="pb-8 max-w-md mx-auto bg-gray-100 min-h-screen">
      <div className="bg-green-800 text-white px-4 pt-4 pb-5">
        <div className="flex justify-between items-start mb-4">
          <div className="flex items-center gap-3">
            <div>
              <h1 className="text-lg font-medium">생산 기록</h1>
              <p className="text-xs text-green-200 mt-0.5">Sidiz 평택공장</p>
            </div>
            <button onClick={()=>router.push('/history')}
              className="bg-green-700/60 hover:bg-green-700 text-white text-xs px-3 py-1.5 rounded-full transition-colors">
              기록 현황
            </button>
          </div>
          <div className="text-right">
            <div className="text-xl font-medium tabular-nums">{now.getHours().toString().padStart(2,'0')}:{now.getMinutes().toString().padStart(2,'0')}</div>
            <div className="text-xs text-green-200">{now.toLocaleDateString('ko-KR',{month:'long',day:'numeric',weekday:'short'})}</div>
          </div>
        </div>
      </div>

      <Section title="① 시양산 제품 선택">
        {/* 날짜 기간 필터 */}
        <div className="mb-3">
          <div className="flex gap-1.5 mb-2 flex-wrap">
            <button onClick={()=>{setDateFrom(todayStr);setDateTo(todayStr)}}
              className={`px-3 py-1 rounded-full text-xs font-medium border ${dateFrom===todayStr&&dateTo===todayStr?'bg-green-700 text-white border-green-700':'bg-white text-gray-600 border-gray-200'}`}>오늘</button>
            <button onClick={()=>{const d=new Date();d.setDate(d.getDate()+6);const s=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;setDateFrom(todayStr);setDateTo(s)}}
              className="px-3 py-1 rounded-full text-xs font-medium border bg-white text-gray-600 border-gray-200">앞으로 7일</button>
            <button onClick={()=>{setDateFrom('');setDateTo('')}}
              className={`px-3 py-1 rounded-full text-xs font-medium border ${!dateFrom&&!dateTo?'bg-green-700 text-white border-green-700':'bg-white text-gray-600 border-gray-200'}`}>전체</button>
          </div>
          <div className="flex items-center gap-2">
            <input type="date" value={dateFrom} max={dateTo||undefined} onChange={e=>{setDateFrom(e.target.value); if(!dateTo)setDateTo(e.target.value)}}
              className="flex-1 min-w-0 border-2 border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-green-700 bg-white" />
            <span className="text-gray-400 text-sm">~</span>
            <input type="date" value={dateTo} min={dateFrom||undefined} onChange={e=>{setDateTo(e.target.value); if(!dateFrom)setDateFrom(e.target.value)}}
              className="flex-1 min-w-0 border-2 border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-green-700 bg-white" />
          </div>
        </div>
        {/* 라인 필터 */}
        {allLines.length>0&&(
          <div className="flex gap-1.5 overflow-x-auto pb-2 mb-1">
            <button onClick={()=>setFilterLine('')}
              className={`flex-shrink-0 px-3 py-1 rounded-full text-xs font-medium border ${filterLine===''?'bg-green-700 text-white border-green-700':'bg-white text-gray-600 border-gray-200'}`}>
              전체
            </button>
            {allLines.map(line=>(
              <button key={line} onClick={()=>setFilterLine(line)}
                className={`flex-shrink-0 px-3 py-1 rounded-full text-xs font-medium border ${filterLine===line?'bg-green-700 text-white border-green-700':'bg-white text-gray-600 border-gray-200'}`}>
                {line}
              </button>
            ))}
          </div>
        )}
        {plansLoading?<p className="text-sm text-gray-400 text-center py-3">불러오는 중...</p>
        :visiblePlans.length===0&&completedPlans.length===0?(
          <div className="text-center py-4">
            <p className="text-sm text-gray-400">등록된 투입 계획이 없습니다</p>
            <a href="/admin/import" className="text-xs text-green-700 mt-1 block">관리 화면 → 계획·BOM 올리기 →</a>
          </div>
        ):(
          <div className="flex flex-col gap-2">
            {visiblePlans.map(p=>(
              <button key={p.id} onClick={()=>setSelPlan(p)}
                className={`flex items-start gap-3 p-3 rounded-xl border-2 text-left transition-all ${selPlan?.id===p.id?'border-green-500 bg-green-50':'border-gray-200 bg-white'}`}>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`text-xs font-mono font-bold px-2 py-0.5 rounded ${selPlan?.id===p.id?'bg-green-200 text-green-800':'bg-gray-100 text-gray-600'}`}>{p.item_code}</span>
                    <span className={`text-xs px-2 py-0.5 rounded ${selPlan?.id===p.id?'bg-green-100 text-green-700':'bg-gray-50 text-gray-500'}`}>{p.color_code}</span>
                  </div>
                  <p className="text-sm font-medium text-gray-800 mt-1.5 leading-tight">{p.item_name}</p>
                  <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                    <span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded">{p.production_line}</span>
                    <span className="text-xs text-gray-400">{p.pack_plan_date}</span>
                    <span className="text-xs text-gray-400">계획 {p.plan_qty}개</span>
                    {p.shift&&<span className="text-xs bg-blue-50 text-blue-600 px-2 py-0.5 rounded">{p.shift}</span>}
                  </div>
                </div>
                {selPlan?.id===p.id&&<span className="text-green-600 text-xl flex-shrink-0 mt-1">✓</span>}
              </button>
            ))}
            {completedPlans.length>0&&(
              <div>
                <button onClick={()=>setShowCompleted(v=>!v)}
                  className="w-full text-xs text-gray-400 py-2 flex items-center justify-center gap-1 hover:text-gray-600">
                  {showCompleted?'▲':'▼'} 완료된 계획 {completedPlans.length}건
                </button>
                {showCompleted&&completedPlans.map(p=>(
                  <div key={p.id} className="flex items-start gap-3 p-3 rounded-xl border-2 border-gray-100 bg-gray-50 opacity-60 cursor-not-allowed">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-gray-200 text-gray-500">{p.item_code}</span>
                        <span className="text-xs px-2 py-0.5 rounded bg-gray-100 text-gray-400">{p.color_code}</span>
                        <span className="text-xs px-2 py-0.5 rounded bg-green-100 text-green-700 font-medium">✅ 완료</span>
                      </div>
                      <p className="text-sm text-gray-400 mt-1.5 leading-tight">{p.item_name}</p>
                      <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                        <span className="text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded">{p.production_line}</span>
                        <span className="text-xs text-gray-400">계획 {p.plan_qty}개</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Section>

      {(
        <Section title="② 이슈 구분 · 유형" accent={defects.length>0?(isDefect?'border-red-400':'border-blue-400'):''}>
          <div className="grid grid-cols-2 gap-2 mb-3">
            {(['불량','개선 요청'] as const).map(k=>(
              <button key={k} onClick={()=>setKind(k)}
                className={`py-3 rounded-xl border-2 text-base font-semibold transition-all ${kind===k?(k==='불량'?'border-red-500 bg-red-50 text-red-700':'border-blue-500 bg-blue-50 text-blue-700'):'border-gray-200 bg-white text-gray-500'}`}>{k}</button>
            ))}
          </div>
          <div className="grid grid-cols-4 gap-2 mb-4">
            {DEFECT_TYPES.map(d=>(
              <button key={d.key} onClick={()=>toggleDefect(d.key)}
                className={`py-3 px-1 rounded-xl border-2 text-center text-sm font-medium transition-all ${defects.includes(d.key)?(isDefect?'border-red-500 bg-red-50 text-red-700':'border-blue-500 bg-blue-50 text-blue-700'):'border-gray-200 bg-white text-gray-600'}`}>
                <div>{d.key}</div><div className={`text-xs mt-0.5 ${defects.includes(d.key)?(isDefect?'text-red-400':'text-blue-400'):'text-gray-400'}`}>{d.desc}</div>
              </button>
            ))}
          </div>
          {isDefect&&<div className="mb-3">
            <Counter label="불량 수량" value={defectQty} onChange={setDefectQty} min={0} hl="border-red-300 focus:border-red-500" />
          </div>}
          {defects.length>0&&materials.length>0&&(
            <div className="pt-3 border-t border-gray-100">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-semibold text-orange-500 uppercase tracking-widest">{isDefect?'불량 자재':'관련 자재'}</p>
                {selMats.length>0&&<span className="text-xs bg-orange-100 text-orange-700 px-2 py-0.5 rounded font-medium">{selMats.length}개 선택</span>}
              </div>
              <div className="h-52 overflow-y-auto border-2 border-orange-200 rounded-xl bg-white">
                {Object.entries(matByCat).map(([cat,mats])=>(
                  <div key={cat}>
                    <div className="sticky top-0 px-3 py-1.5 bg-orange-50 text-xs font-bold text-orange-700 border-b border-orange-100">{cat}</div>
                    {mats.map(m=>{ const key=matKey(m); const on=selMats.includes(key); return (
                      <button key={m.id} onClick={()=>toggleMat(key)}
                        className={`w-full flex items-center gap-2 px-3 py-2.5 border-b border-gray-50 text-left transition-colors ${on?'bg-orange-50':'hover:bg-gray-50'}`}>
                        <span className={`text-xs font-mono px-1.5 py-0.5 rounded font-medium flex-shrink-0 ${on?'bg-orange-200 text-orange-800':'bg-gray-100 text-gray-600'}`}>{m.material_code}</span>
                        <span className={`text-xs px-1.5 py-0.5 rounded font-medium flex-shrink-0 ${m.material_color==='XX'?'bg-gray-100 text-gray-500':on?'bg-orange-100 text-orange-700':'bg-blue-50 text-blue-600'}`}>{m.material_color}</span>
                        <span className={`text-sm flex-1 min-w-0 ${on?'text-orange-800 font-medium':'text-gray-700'}`}>{m.material_name}</span>
                        {on&&<span className="text-orange-500 flex-shrink-0 font-bold">✓</span>}
                      </button>
                    )})}
                  </div>
                ))}
              </div>
            </div>
          )}
        </Section>
      )}

      <Section title="③ 현장 사진 (선택)">
        <PhotoUpload photos={photos} onPhotos={setPhotos} />
      </Section>

      <Section title="④ 작업 동영상 (선택)">
        <p className="text-xs text-gray-400 mb-3">YouTube 링크와 간단한 설명을 입력하세요 (여러 개 가능)</p>
        <div className="space-y-3">
          {videos.map((v,i)=>(
            <div key={i} className="border-2 border-gray-200 rounded-xl p-3 space-y-2 bg-white">
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-400 font-medium w-4">{i+1}</span>
                <input type="url" value={v.url} onChange={e=>{const n=[...videos];n[i]={...n[i],url:e.target.value};setVideos(n)}}
                  placeholder="https://youtube.com/..."
                  className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-green-700" />
                {videos.length>1&&(
                  <button onClick={()=>setVideos(videos.filter((_,j)=>j!==i))}
                    className="w-7 h-7 flex items-center justify-center rounded-full bg-gray-100 text-gray-400 hover:bg-red-50 hover:text-red-500 text-lg flex-shrink-0">×</button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="w-4"/>
                <input type="text" value={v.desc} onChange={e=>{const n=[...videos];n[i]={...n[i],desc:e.target.value};setVideos(n)}}
                  placeholder="예) 조립 공정 ST 측정 / 불량 발생 현장"
                  className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-green-700" />
              </div>
              {v.url.trim()&&(
                <a href={v.url} target="_blank" rel="noopener noreferrer"
                  className="ml-6 flex items-center gap-1.5 text-xs text-red-500 font-medium">
                  <span>▶</span> 링크 확인 ↗
                </a>
              )}
            </div>
          ))}
        </div>
        <button onClick={()=>setVideos([...videos,{url:'',desc:''}])}
          className="mt-2 w-full py-2 border-2 border-dashed border-gray-200 rounded-xl text-xs text-gray-400 hover:border-green-400 hover:text-green-700 transition-colors">
          + 영상 추가
        </button>
      </Section>

      <Section title="⑤ 특이사항 (선택)">
        <textarea className="w-full border-2 border-gray-200 rounded-xl p-3 text-sm focus:outline-none focus:border-green-700 resize-none bg-white"
          rows={3} placeholder="설비 이상, 자재 교체, 특이사항 등..." value={memo} onChange={e=>setMemo(e.target.value)} />
      </Section>

      <div className="px-3 mt-5">
        {selPlan&&(
          <div className="bg-gray-50 rounded-xl p-3 mb-3 text-xs text-gray-600 flex flex-wrap gap-x-4 gap-y-1">
            <span>📦 {selPlan.item_code}/{selPlan.color_code}</span>
            <span className={isDefect?'text-red-600':'text-blue-600'}>{kind}</span>
            {isDefect&&defectQty>0&&<span>불량 {defectQty}개</span>}
            {defects.length>0&&<span>⚠ {defects.join('·')}</span>}
            {photos.length>0&&<span>📷 {photos.length}장</span>}
          </div>
        )}
        <button onClick={handleSubmit} disabled={submitting||!selPlan}
          className="w-full py-5 bg-green-800 text-white rounded-2xl text-lg font-medium transition-all disabled:bg-gray-400 disabled:cursor-not-allowed shadow-lg shadow-green-900/20">
          {submitting?'저장 중...':'기록 제출'}
        </button>
        <p className="text-center text-xs text-gray-400 mt-2">DB에 저장 · Google Sheets 5분 내 반영</p>
      </div>
    </div>
  )
}
export default function RecordPage(){ return <Suspense><RecordForm /></Suspense> }
