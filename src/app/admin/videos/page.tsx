'use client'
import { useEffect, useState } from 'react'

type VideoItem = {
  recordId: string
  recorded_at: string
  production_line: string
  item_code: string
  color_code: string
  item_name: string
  url: string
  desc: string
  series: string
  source: '기록' | 'ST'
}

function ytId(url:string): string|null {
  try {
    const u = new URL(url)
    if (u.hostname.includes('youtu.be')) return u.pathname.slice(1).split('/')[0] || null
    if (u.searchParams.get('v')) return u.searchParams.get('v')
    const m = u.pathname.match(/\/(shorts|embed)\/([^/?]+)/)
    if (m) return m[2]
  } catch {}
  return null
}
function thumb(url:string): string|null {
  const id = ytId(url)
  return id ? `https://img.youtube.com/vi/${id}/mqdefault.jpg` : null
}
const NONE = '미분류'
const fmt = (s:string) => { if(!s) return ''; const t=new Date(s); return `${t.getMonth()+1}/${t.getDate()} ${t.getHours().toString().padStart(2,'0')}:${t.getMinutes().toString().padStart(2,'0')}` }

// 시리즈별 폴더: 라인레코더 기록 영상 + ST 대표 영상(컨플 LB 분석). 시리즈는 단품코드↔시리즈표(출고량 CSV)로 찾음
export default function VideosPage() {
  const [videos, setVideos] = useState<VideoItem[]>([])
  const [loading, setLoading] = useState(true)
  const [filterLine, setFilterLine] = useState('ALL')
  const [q, setQ] = useState('')
  const [folder, setFolder] = useState<string|null>(null)

  useEffect(() => { load() }, [])

  async function load() {
    setLoading(true)
    const params = new URLSearchParams({
      filter: 'all',
      hasVideo: 'true',
      limit: '1000',
      fields: 'id,recorded_at,production_line,item_code,color_code,item_name,video_url',
    })
    const res = await fetch(`/api/records?${params}`)
    const data = res.ok ? await res.json() : []

    const out: VideoItem[] = []
    data.forEach((r:any) => {
      if (!r.video_url) return
      let list: {url:string;desc:string}[] = []
      try { list = JSON.parse(r.video_url) } catch { list = [{ url:r.video_url, desc:'' }] }
      list.forEach(v => {
        if (v.url && v.url.trim()) out.push({
          recordId: r.id, recorded_at: r.recorded_at,
          production_line: r.production_line ?? '', item_code: r.item_code ?? '',
          color_code: r.color_code ?? '', item_name: r.item_name ?? '',
          url: v.url.trim(), desc: v.desc ?? '', series: '', source: '기록',
        })
      })
    })
    // ST 대표 영상 (없거나 ST 표가 없으면 건너뜀)
    const st = await fetch('/api/st').then(r=>r.json()).catch(()=>null)
    for (const it of st?.items ?? []) {
      if (!it.video_url) continue
      out.push({ recordId: 'st-'+it.st_code, recorded_at: '', production_line: it.line ?? '', item_code: it.product_codes?.[0] ?? it.st_code,
        color_code: '', item_name: it.name ?? it.st_code, url: it.video_url, desc: `대표 영상 · ${it.name ?? it.st_code}`,
        series: it.series?.[0] ?? '', source: 'ST' })
    }
    // 품목코드 → 시리즈
    const codes = Array.from(new Set(out.filter(v=>!v.series).map(v=>v.item_code).filter(Boolean)))
    const m = codes.length ? await fetch('/api/st/series-of', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ codes }) }).then(r=>r.json()).catch(()=>null) : null
    for (const v of out) if (!v.series) v.series = m?.map?.[v.item_code.toUpperCase()] ?? ''
    out.forEach(v => { v.series = (v.series || NONE).trim() })
    setVideos(out)
    setLoading(false)
  }

  const allLines = Array.from(new Set(videos.map(v=>v.production_line).filter(Boolean))).sort()
  const filtered = videos.filter(v =>
    (filterLine==='ALL' || v.production_line===filterLine) &&
    (q==='' || `${v.item_code} ${v.color_code} ${v.item_name} ${v.desc} ${v.series}`.toLowerCase().includes(q.toLowerCase()))
  )
  // 폴더: 시리즈 이름 대소문자 무시로 묶음, 최근 영상 순
  const groups = new Map<string, VideoItem[]>()
  filtered.forEach(v => { const k = v.series.toUpperCase(); groups.set(k, [...(groups.get(k) ?? []), v]) })
  const folders = Array.from(groups.entries()).map(([k, vs]) => ({
    key: k, name: vs[0].series, videos: vs.sort((a,b)=>(b.recorded_at||'').localeCompare(a.recorded_at||'')),
    last: vs.map(v=>v.recorded_at).filter(Boolean).sort().pop() ?? '',
  })).sort((a,b)=> (a.key===NONE.toUpperCase()?1:0)-(b.key===NONE.toUpperCase()?1:0) || b.last.localeCompare(a.last) || a.name.localeCompare(b.name))
  const open = folder ? folders.find(f=>f.key===folder) : null

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-gray-900">
          <button onClick={()=>setFolder(null)} className={folder?'text-gray-400 hover:text-gray-700':''}>작업 영상 모음</button>
          {open && <span> <span className="text-gray-300">›</span> 📁 {open.name}</span>}
        </h1>
        <span className="text-sm text-gray-400">{loading?'불러오는 중…':`시리즈 ${folders.length}개 · 영상 ${videos.length}개`}</span>
      </div>

      <div className="bg-white rounded-xl p-4 shadow-sm flex flex-wrap gap-4 items-end">
        <div>
          <label className="block text-xs text-gray-500 mb-1">라인</label>
          <select value={filterLine} onChange={e=>setFilterLine(e.target.value)}
            className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm bg-white min-w-[160px] focus:outline-none">
            <option value="ALL">전체 라인</option>
            {allLines.map(l=><option key={l}>{l}</option>)}
          </select>
        </div>
        <div className="flex-1 min-w-[240px]">
          <label className="block text-xs text-gray-500 mb-1">검색 (시리즈 · 품목코드 · 부품명 · 설명)</label>
          <input value={q} onChange={e=>setQ(e.target.value)} placeholder="검색어 입력…"
            className="w-full border border-gray-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-green-700" />
        </div>
        <span className="text-sm text-gray-400">{open ? `${open.videos.length}개 표시` : `${filtered.length}개 영상`}</span>
      </div>

      {loading ? (
        <div className="py-20 text-center text-gray-400 text-sm">불러오는 중…</div>
      ) : filtered.length === 0 ? (
        <div className="py-20 text-center text-gray-400 text-sm">
          등록된 영상이 없습니다<br/>
          <span className="text-xs">라인 화면에서 기록 작성 시 YouTube 링크를 입력하면 여기에 모입니다.</span>
        </div>
      ) : !open ? (
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
          {folders.map(f => (
            <button key={f.key} onClick={()=>setFolder(f.key)} className="bg-white rounded-xl shadow-sm p-3 text-left hover:shadow-md hover:bg-amber-50/40 transition">
              <div className="grid grid-cols-2 gap-1 rounded-lg overflow-hidden bg-amber-100 aspect-video p-1">
                {f.videos.slice(0,4).map((v,i)=>{ const th=thumb(v.url); return th
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img key={i} src={th} alt="" className="w-full h-full object-cover rounded" />
                  : <div key={i} className="bg-gray-800 rounded" /> })}
              </div>
              <div className="mt-2 flex items-center gap-1.5"><span className="text-lg">📁</span><span className="font-semibold text-gray-800 truncate">{f.name}</span></div>
              <div className="text-xs text-gray-400 mt-0.5">영상 {f.videos.length}개{f.last ? ` · 최근 ${fmt(f.last)}` : ''}</div>
            </button>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {open.videos.map((v,i) => {
            const th = thumb(v.url)
            return (
              <a key={i} href={v.url} target="_blank" rel="noopener noreferrer"
                className="bg-white rounded-xl shadow-sm overflow-hidden hover:shadow-md transition-shadow group">
                <div className="relative aspect-video bg-gray-900">
                  {th ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={th} alt="" className="w-full h-full object-cover"
                      onError={e=>{(e.target as HTMLImageElement).style.display='none'}} />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-gray-600 text-3xl">▶</div>
                  )}
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="w-12 h-12 rounded-full bg-red-600/90 flex items-center justify-center text-white text-xl group-hover:scale-110 transition-transform">▶</div>
                  </div>
                  {v.source==='ST' && <span className="absolute top-2 left-2 text-xs bg-indigo-600 text-white px-1.5 py-0.5 rounded">ST 대표 영상</span>}
                </div>
                <div className="p-3">
                  <p className="text-sm font-medium text-gray-800 line-clamp-2 leading-snug">
                    {v.desc || v.item_name || '제목 없음'}
                  </p>
                  <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                    {v.production_line && <span className="text-xs bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded">{v.production_line}</span>}
                    <span className="text-xs font-mono text-gray-400">{v.item_code}</span>
                  </div>
                  {v.item_name && v.desc && <p className="text-xs text-gray-500 mt-1 truncate">{v.item_name}</p>}
                  <p className="text-xs text-gray-400 mt-1.5">{fmt(v.recorded_at)}</p>
                </div>
              </a>
            )
          })}
        </div>
      )}
    </div>
  )
}
