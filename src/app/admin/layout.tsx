'use client'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'

// 생산 기록 통합 앱 — 왼쪽 메뉴 (2026-11-27, 2026-12-09 MES 시안 화면으로). 비밀번호 없음: 허브 로그인으로만 들어옴
type Item = { href: string; label: string; ext?: boolean }
const MENU: { group: string; icon: string; items: Item[] }[] = [
  { group: '대시보드', icon: 'grid', items: [{ href: '/admin/home', label: '오늘 현황' }] },
  { group: '표준시간', icon: 'clock', items: [
    { href: '/admin/check', label: '시리즈별 점검표' },
    { href: '/admin/st', label: '단품별 ST' },
    { href: '/admin/equip', label: '설비별 ST' },
    { href: '/admin/groups', label: '묶음 관리' },
    { href: '/admin/videos', label: '영상 모음' },
  ] },
  { group: '신제품', icon: 'box', items: [
    { href: '/admin/plans', label: '시양산 투입 계획' },
    { href: '/admin/import', label: '계획·BOM 올리기' },
    { href: '/field', label: '불량 기록 (현장 화면)', ext: true },
    { href: '/admin/records', label: '점검 기록' },
    { href: '/admin/defects', label: '불량 처리 추적' },
  ] },
  { group: '기준정보', icon: 'db', items: [
    { href: '/admin/data', label: '데이터 올리기' },
    { href: '/admin/master', label: '설비 기준표' },
  ] },
]
const NUM: Record<string, string> = {}
MENU.forEach((g, gi) => g.items.forEach((n, ii) => { NUM[n.href] = `${gi + 1}.${ii + 1}` }))
const ITEMS = MENU.flatMap(g => g.items)
const find = (p: string) => ITEMS.find(n => n.href === p)

function Icon({ name, className = 'w-4 h-4' }: { name: string; className?: string }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      {name === 'grid' && <g {...p}><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><rect x="14" y="14" width="6" height="6" rx="1" /></g>}
      {name === 'clock' && <g {...p}><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></g>}
      {name === 'box' && <g {...p}><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" /><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" /></g>}
      {name === 'db' && <g {...p}><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" /></g>}
      {name === 'search' && <g {...p}><circle cx="11" cy="11" r="6" /><path d="M20 20l-4-4" /></g>}
      {name === 'star' && <path {...p} d="M12 4l2.5 5 5.5.8-4 3.9.9 5.5L12 16.6 7.1 19.2 8 13.7 4 9.8l5.5-.8z" />}
      {name === 'starOn' && <path fill="currentColor" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" d="M12 4l2.5 5 5.5.8-4 3.9.9 5.5L12 16.6 7.1 19.2 8 13.7 4 9.8l5.5-.8z" />}
      {name === 'dots' && <g fill="currentColor"><circle cx="12" cy="5.5" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="12" cy="18.5" r="1.6" /></g>}
      {name === 'chev' && <path {...p} d="M9 6l6 6-6 6" />}
      {name === 'fold' && <g {...p}><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M10 4v16M16 10l-2 2 2 2" /></g>}
      {name === 'app' && <g {...p}><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M4 9h16M8 13h3M8 16h6" /></g>}
    </svg>
  )
}

// session = 창(탭)을 닫으면 지워짐, local = 계속 기억
function useStored<T>(key: string, init: T, where: 'local' | 'session' = 'local'): [T, (v: T) => void, boolean] {
  const [v, setV] = useState<T>(init)
  const [ready, setReady] = useState(false)   // 저장값을 읽은 뒤에만 덮어씀
  const store = () => (where === 'session' ? sessionStorage : localStorage)
  useEffect(() => { try { const s = store().getItem(key); if (s) setV(JSON.parse(s)) } catch {} setReady(true) }, [key])
  return [v, (x: T) => { setV(x); try { store().setItem(key, JSON.stringify(x)) } catch {} }, ready]
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const [open, setOpen] = useState(false)            // 좁은 화면에서 메뉴 열기
  const [folded, setFolded] = useStored('lr_side_folded', false)   // 넓은 화면에서 메뉴 접기
  const [closed, setClosed] = useStored<string[]>('lr_menu_closed', [])   // 접힌 그룹
  const [favs, setFavs] = useStored<string[]>('lr_favs', [])
  const [tabs, setTabs, tabsReady] = useStored<string[]>('lr_tabs', [], 'session')   // 열린 탭: 브라우저를 닫으면 정리
  const [favOnly, setFavOnly] = useState(false)
  const [q, setQ] = useState('')
  const [more, setMore] = useState(false)

  // 연 화면은 위쪽 탭으로 남김
  useEffect(() => { if (tabsReady && find(pathname) && !tabs.includes(pathname)) setTabs([...tabs, pathname].slice(-8)) }, [pathname, tabs, tabsReady]) // eslint-disable-line react-hooks/exhaustive-deps
  const closeTab = (h: string) => {
    const rest = tabs.filter(t => t !== h); setTabs(rest)
    if (h === pathname) router.push(rest[rest.length - 1] ?? '/admin/home')
  }
  const toggleFav = (h: string) => setFavs(favs.includes(h) ? favs.filter(f => f !== h) : [...favs, h])
  const cur = find(pathname)

  const kw = q.trim().toLowerCase()
  const groups = MENU.map((g, gi) => ({ ...g, gi, items: g.items.filter(n => (!favOnly || favs.includes(n.href)) && (!kw || n.label.toLowerCase().includes(kw) || g.group.includes(kw))) }))
    .filter(g => g.items.length || (!kw && !favOnly))

  const sidebar = (
    <div className="flex flex-col h-full">
      <div className="p-3 flex items-center gap-1.5 relative">
        <div className="flex-1 min-w-0 flex items-center gap-1.5 border border-gray-200 rounded-lg px-2.5 h-9 focus-within:border-indigo-400">
          <Icon name="search" className="w-4 h-4 text-gray-400" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="메뉴 검색" className="flex-1 min-w-0 text-sm outline-none bg-transparent" />
        </div>
        <button onClick={() => setFavOnly(!favOnly)} title={favOnly ? '전체 메뉴 보기' : '즐겨찾기만 보기'}
          className={`w-8 h-8 rounded-md flex items-center justify-center hover:bg-gray-100 ${favOnly ? 'text-amber-500' : 'text-gray-600'}`}>
          <Icon name={favOnly ? 'starOn' : 'star'} className="w-[18px] h-[18px]" />
        </button>
        <button onClick={() => setMore(!more)} title="메뉴 옵션" className="w-6 h-8 rounded-md flex items-center justify-center text-gray-600 hover:bg-gray-100"><Icon name="dots" /></button>
        {more && (
          <div className="absolute right-3 top-12 z-50 bg-white border border-gray-200 rounded-lg shadow-lg py-1 text-sm w-36" onMouseLeave={() => setMore(false)}>
            <button className="w-full text-left px-3 py-1.5 hover:bg-gray-50" onClick={() => { setClosed([]); setMore(false) }}>모두 펼치기</button>
            <button className="w-full text-left px-3 py-1.5 hover:bg-gray-50" onClick={() => { setClosed(MENU.map(g => g.group)); setMore(false) }}>모두 접기</button>
            <button className="w-full text-left px-3 py-1.5 hover:bg-gray-50" onClick={() => { setTabs([]); setMore(false) }}>열린 탭 모두 닫기</button>
          </div>)}
      </div>
      <nav className="flex-1 overflow-y-auto px-2 pb-3">
        {favOnly && !groups.length && <p className="px-3 py-2 text-xs text-gray-400">메뉴 이름 옆 ☆을 눌러 즐겨찾기를 추가해요.</p>}
        {groups.map(g => {
          const isOpen = !!kw || favOnly || !closed.includes(g.group)
          return (
            <div key={g.group} className="mb-1">
              <button onClick={() => setClosed(closed.includes(g.group) ? closed.filter(c => c !== g.group) : [...closed, g.group])}
                className="w-full flex items-center gap-2 px-2 py-2 rounded-md text-[15px] font-semibold text-gray-800 hover:bg-gray-50">
                <Icon name={g.icon} className="w-[18px] h-[18px] text-gray-600" />
                <span className="flex-1 text-left">{g.gi + 1}. {g.group}</span>
                <Icon name="chev" className={`w-4 h-4 text-gray-400 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
              </button>
              {isOpen && (
                <div className="ml-[17px] border-l border-gray-200 pl-2 mt-0.5 mb-1">
                  {g.items.map(n => {
                    const on = pathname === n.href, fav = favs.includes(n.href)
                    return (
                      <div key={n.href} className={`group flex items-center rounded-md ${on ? 'bg-indigo-50' : 'hover:bg-gray-50'}`}>
                        <Link href={n.href} onClick={() => setOpen(false)}
                          className={`flex-1 px-2 py-1.5 text-[13px] ${on ? 'text-indigo-700 font-medium' : 'text-gray-600 hover:text-gray-900'}`}>
                          <span className={`mr-1.5 tabular-nums ${on ? 'text-indigo-500' : 'text-gray-400'}`}>{NUM[n.href]}</span>{n.label}{n.ext ? ' ↗' : ''}
                        </Link>
                        <button onClick={() => toggleFav(n.href)} title={fav ? '즐겨찾기 빼기' : '즐겨찾기'}
                          className={`px-1.5 ${fav ? 'text-amber-500' : 'text-gray-300 opacity-0 group-hover:opacity-100'}`}>
                          <Icon name={fav ? 'starOn' : 'star'} className="w-3.5 h-3.5" />
                        </button>
                      </div>)
                  })}
                </div>)}
            </div>)
        })}
      </nav>
      <button onClick={() => setFolded(true)} className="hidden md:flex items-center gap-2 px-4 h-10 border-t border-gray-200 text-sm text-gray-500 hover:text-gray-800">
        <Icon name="fold" /> 접기
      </button>
    </div>
  )

  return (
    <div className="min-h-screen bg-[#f5f6fa] flex flex-col">
      <header className="h-14 bg-white border-b border-gray-200 flex items-center gap-3 px-4 sticky top-0 z-40">
        <button onClick={() => setOpen(true)} className="md:hidden text-gray-600" aria-label="메뉴">☰</button>
        {folded && <button onClick={() => setFolded(false)} className="hidden md:block text-gray-600 hover:text-gray-900" title="메뉴 펴기">☰</button>}
        <Link href="/admin/home" className="flex items-center gap-2">
          <span className="w-8 h-8 rounded-lg bg-indigo-500 text-white flex items-center justify-center"><Icon name="app" className="w-5 h-5" /></span>
          <span className="font-semibold text-gray-900 whitespace-nowrap">생산 기록 <span className="text-gray-400 font-normal">-</span> ST 관리</span>
        </Link>
        <div className="flex-1" />
        <div className="hidden sm:block w-full max-w-md"><GlobalSearch /></div>
      </header>
      <div className="flex flex-1 min-h-0">
        <aside className={`bg-white border-r border-gray-200 w-60 flex-shrink-0 fixed top-14 bottom-0 left-0 z-40 transition-transform md:sticky md:h-[calc(100vh-3.5rem)] ${open ? 'translate-x-0' : '-translate-x-full'} ${folded ? 'md:hidden' : 'md:translate-x-0'}`}>
          {sidebar}
        </aside>
        {open && <div className="fixed inset-0 bg-black/30 z-30 md:hidden" onClick={() => setOpen(false)} />}
        <div className="flex-1 min-w-0">
          <div className="bg-white border-b border-gray-200 px-4 h-12 flex items-end gap-1.5 overflow-x-auto overflow-y-hidden">
            {tabs.filter(find).map(h => {
              const on = h === pathname
              return (
                <div key={h} className={`flex items-center gap-1.5 h-9 px-3 text-sm rounded-t-md border border-b-0 whitespace-nowrap ${on ? 'bg-white border-gray-300 text-gray-900 font-medium -mb-px' : 'bg-gray-50 border-transparent text-gray-500 hover:text-gray-800'}`}>
                  <Link href={h}>{NUM[h]} {find(h)!.label}</Link>
                  <button onClick={() => closeTab(h)} className="text-gray-400 hover:text-gray-700 text-xs" aria-label="탭 닫기">✕</button>
                </div>)
            })}
          </div>
          <div className="sm:hidden px-4 pt-3"><GlobalSearch /></div>
          {cur && (
            <div className="px-4 md:px-6 pt-5 flex items-center gap-2">
              <button onClick={() => toggleFav(pathname)} className={favs.includes(pathname) ? 'text-amber-500' : 'text-gray-400 hover:text-gray-600'} title="즐겨찾기">
                <Icon name={favs.includes(pathname) ? 'starOn' : 'star'} className="w-5 h-5" />
              </button>
              <h1 className="text-xl font-bold text-gray-900">{cur.label}</h1>
            </div>)}
          <main className="w-full px-4 md:px-6 py-4">{children}</main>
        </div>
      </div>
    </div>
  )
}

/** 상단 통합 검색: 단품코드 · 재공코드 · 명칭 · 설비 · ST 를 한 번에. 누르면 그 화면으로 */
function GlobalSearch() {
  const [q, setQ] = useState('')
  const [exact, setExact] = useState(false)
  const [r, setR] = useState<any>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (q.trim().length < 2) { setR(null); return }
    const t = setTimeout(() => fetch(`/api/st/search?q=${encodeURIComponent(q.trim())}${exact ? '&exact=1' : ''}`).then(x => x.json()).then(setR).catch(() => setR(null)), 250)
    return () => clearTimeout(t)
  }, [q, exact])
  useEffect(() => {
    const h = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setR(null) }
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h)
  }, [])
  const go = (url: string) => { window.location.href = url }
  const Group = ({ title, rows }: { title: string; rows: { key: string; main: string; sub?: string | null; url: string }[] }) => !rows.length ? null : (
    <div className="py-1"><div className="px-3 text-[11px] font-semibold text-gray-400">{title}</div>
      {rows.map(x => <button key={x.key} onClick={() => go(x.url)} className="w-full text-left px-3 py-1.5 hover:bg-indigo-50 text-sm"><span className="font-mono text-xs">{x.main}</span> <span className="text-gray-500">{x.sub}</span></button>)}</div>)
  const empty = r?.ok && !r.products.length && !r.wips.length && !r.equips.length && !r.sts.length
  return (
    <div ref={box} className="relative w-full">
      <div className="flex items-center gap-2 bg-gray-50 rounded-lg border border-gray-200 px-3 focus-within:border-indigo-400 focus-within:bg-white">
        <Icon name="search" className="w-4 h-4 text-gray-400" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="단품코드 · 재공코드 · 명칭 · 설비 찾기" className="flex-1 py-2 text-sm outline-none bg-transparent" />
        <label className="text-xs text-gray-500 flex items-center gap-1 whitespace-nowrap"><input type="checkbox" checked={exact} onChange={e => setExact(e.target.checked)} />정확히 일치</label>
      </div>
      {r?.ok && (
        <div className="absolute z-50 mt-1 w-full bg-white rounded-lg shadow-lg border border-gray-200 max-h-[60vh] overflow-y-auto">
          {empty ? <p className="px-3 py-2 text-sm text-gray-400">찾은 것이 없어요</p> : <>
            <Group title="단품" rows={r.products.map((x: any) => ({ key: 'p' + x.code, main: x.code, sub: x.name, url: `/admin/st?code=${encodeURIComponent(x.code)}` }))} />
            <Group title="재공" rows={r.wips.map((x: any) => ({ key: 'w' + x.code, main: x.code, sub: x.name, url: `/admin/equip?q=${encodeURIComponent(x.code)}` }))} />
            <Group title="설비" rows={r.equips.map((x: any) => ({ key: 'e' + x.equip, main: x.equip, sub: x.plant, url: `/admin/equip?equip=${encodeURIComponent(x.equip)}` }))} />
            <Group title="ST" rows={r.sts.map((x: any) => ({ key: 's' + x.st_code, main: x.st_code, sub: `${x.name ?? ''} · ${x.kind === '공정' ? '가공' : '조립'}`, url: `/admin/st?edit=${encodeURIComponent(x.st_code)}` }))} />
          </>}
        </div>)}
    </div>
  )
}
