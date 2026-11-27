'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'

// 생산 기록 통합 앱 — 왼쪽 메뉴 (2026-11-27). 비밀번호 없음: 허브 로그인으로만 들어옴
const MENU: { group: string; items: { href: string; label: string; ext?: boolean }[] }[] = [
  { group: '대시보드', items: [{ href: '/admin/home', label: '오늘 현황' }] },
  { group: '표준시간', items: [
    { href: '/admin/st', label: '단품별 ST' },
    { href: '/admin/equip', label: '설비별 ST' },
    { href: '/admin/videos', label: '영상 모음' },
  ] },
  { group: '신제품', items: [
    { href: '/admin/plans', label: '시양산 투입 계획' },
    { href: '/', label: '불량 기록 (현장 화면)', ext: true },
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
        <main className="w-full px-4 md:px-6 py-5">{children}</main>
      </div>
    </div>
  )
}
