'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'

// 생산 기록 통합 앱 — 왼쪽 메뉴 (2026-11-27). 비밀번호 없음: 허브 로그인으로만 들어옴
const MENU: { group: string; items: { href: string; label: string; ext?: boolean }[] }[] = [
  { group: '대시보드', items: [{ href: '/admin/home', label: '오늘 현황' }] },
  { group: '표준시간', items: [
    { href: '/admin/check', label: '시리즈별 점검표' },
    { href: '/admin/st', label: '단품별 ST' },
    { href: '/admin/equip', label: '설비별 ST' },
    { href: '/admin/groups', label: '묶음 관리' },
    { href: '/admin/videos', label: '영상 모음' },
  ] },
  { group: '신제품', items: [
    { href: '/admin/plans', label: '시양산 투입 계획' },
    { href: '/admin/import', label: '계획·BOM 올리기' },
    { href: '/field', label: '불량 기록 (현장 화면)', ext: true },
    { href: '/admin/records', label: '점검 기록' },
  ] },
  { group: '기준정보', items: [
    { href: '/admin/data', label: '데이터 올리기' },
    { href: '/admin/master', label: '설비 기준표' },
  ] },
]

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)   // 좁은 화면에서 메뉴 열기
  const nav = (
    <nav className="flex flex-col gap-4 text-sm">
      {MENU.map((g, gi) => (
        <div key={g.group}>
          <div className="text-[11px] font-semibold text-gray-400 px-3 mb-1">{gi + 1}. {g.group}</div>
          {g.items.map(n => (
            <Link key={n.href} href={n.href} onClick={() => setOpen(false)}
              className={`block px-3 py-1.5 rounded-md ${pathname === n.href ? 'bg-white/15 text-white font-medium' : 'text-gray-300 hover:text-white hover:bg-white/10'}`}>
              {n.label}{n.ext ? ' ↗' : ''}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  )
  return (
    <div className="min-h-screen bg-gray-100 flex">
      <aside className={`bg-gray-900 w-52 flex-shrink-0 py-4 px-2 fixed inset-y-0 left-0 z-40 overflow-y-auto transition-transform md:sticky md:top-0 md:h-screen md:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <Link href="/admin/home" className="block px-3 mb-5 text-white font-semibold">생산 기록</Link>
        {nav}
      </aside>
      {open && <div className="fixed inset-0 bg-black/30 z-30 md:hidden" onClick={() => setOpen(false)} />}
      <div className="flex-1 min-w-0">
        <div className="md:hidden bg-gray-900 text-white h-11 flex items-center px-4 gap-3">
          <button onClick={() => setOpen(true)} aria-label="메뉴">☰</button><span className="text-sm font-semibold">생산 기록</span>
        </div>
        <div className="px-4 md:px-6 pt-4"><GlobalSearch /></div>
        <main className="w-full px-4 md:px-6 py-4">{children}</main>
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
      {rows.map(x => <button key={x.key} onClick={() => go(x.url)} className="w-full text-left px-3 py-1.5 hover:bg-blue-50 text-sm"><span className="font-mono text-xs">{x.main}</span> <span className="text-gray-500">{x.sub}</span></button>)}</div>)
  const empty = r?.ok && !r.products.length && !r.wips.length && !r.equips.length && !r.sts.length
  return (
    <div ref={box} className="relative max-w-xl">
      <div className="flex items-center gap-2 bg-white rounded-lg border border-gray-300 px-3">
        <span className="text-gray-400">🔍</span>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="단품코드 · 재공코드 · 명칭 · 설비 찾기 (예: CH6800RA, TILT 4000G)" className="flex-1 py-2 text-sm outline-none bg-transparent" />
        <label className="text-xs text-gray-500 flex items-center gap-1 whitespace-nowrap"><input type="checkbox" checked={exact} onChange={e => setExact(e.target.checked)} />정확히 일치</label>
      </div>
      {r?.ok && (
        <div className="absolute z-30 mt-1 w-full bg-white rounded-lg shadow-lg border border-gray-200 max-h-[60vh] overflow-y-auto">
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
