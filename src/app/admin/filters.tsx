'use client'
import { ReactNode, useEffect, useRef, useState } from 'react'

// 관리 화면 공통 검색 줄 (MES '표준시간 기준' 화면과 같은 모양): 라벨 + 검색되는 드롭다운 / 글자 칸
export type Opt = { value: string; label?: string; group?: string }

/** 검색 줄 카드. right = 오른쪽 끝(건수 등) */
export function FilterBar({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="bg-white rounded-xl p-4 shadow-sm flex flex-wrap gap-x-3 gap-y-2 items-end">
      {children}
      {right && <div className="ml-auto self-center text-sm text-gray-500">{right}</div>}
    </div>)
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div><div className="text-xs text-gray-500 mb-1">{label}</div>{children}</div>
}

/** 누르면 검색창과 함께 목록이 열리는 드롭다운. 맨 위 '전체'(value '') */
export function SearchSelect({ value, onChange, options, all = '전체', width = 200 }:
  { value: string; onChange: (v: string) => void; options: Opt[]; all?: string; width?: number }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  const label = (o: Opt) => o.label ?? o.value
  const cur = options.find(o => o.value === value)
  const Q = q.trim().toUpperCase()
  const shown = options.filter(o => !Q || label(o).toUpperCase().includes(Q) || o.value.toUpperCase().includes(Q))
  const groups = Array.from(new Set(shown.map(o => o.group ?? '')))
  const pick = (v: string) => { onChange(v); setOpen(false); setQ('') }
  return (
    <div ref={box} className="relative" style={{ width }}>
      <button type="button" onClick={() => setOpen(o => !o)}
        className={`w-full flex items-center gap-2 border rounded-lg px-3 py-1.5 text-sm bg-white text-left ${open ? 'border-indigo-500 ring-2 ring-indigo-100' : 'border-gray-300 hover:border-gray-400'}`}>
        <span className={`flex-1 truncate ${cur ? 'text-gray-900' : 'text-gray-500'}`}>{cur ? label(cur) : all}</span>
        {value && <span role="button" onClick={e => { e.stopPropagation(); pick('') }} className="text-gray-400 hover:text-gray-700" title="지우기">✕</span>}
        <span className="text-gray-400 text-xs">▾</span>
      </button>
      {open && (
        <div className="absolute z-30 mt-1 w-full min-w-[260px] bg-white border border-gray-200 rounded-xl shadow-lg p-2">
          <div className="flex items-center gap-2 border-2 border-indigo-400 rounded-lg px-2 py-1.5">
            <span className="text-gray-400 text-sm">⌕</span>
            <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="검색"
              onKeyDown={e => { if (e.key === 'Escape') setOpen(false); if (e.key === 'Enter' && shown.length) pick(shown[0].value) }}
              className="flex-1 text-sm outline-none min-w-0" />
          </div>
          <div className="max-h-72 overflow-y-auto mt-1 text-sm">
            {!Q && <button type="button" onClick={() => pick('')} className={`w-full text-left px-3 py-1.5 rounded-md hover:bg-gray-50 ${!value ? 'bg-indigo-50 text-indigo-700' : ''}`}>{all}</button>}
            {groups.map(g => (
              <div key={g}>
                {g && <div className="px-2 pt-2 pb-1 text-xs text-gray-400">{g}</div>}
                {shown.filter(o => (o.group ?? '') === g).map(o => (
                  <button type="button" key={o.value} onClick={() => pick(o.value)}
                    className={`w-full text-left px-3 py-1.5 rounded-md truncate hover:bg-gray-50 ${o.value === value ? 'bg-indigo-50 text-indigo-700' : ''}`}>{label(o)}</button>))}
              </div>))}
            {!shown.length && <p className="px-3 py-2 text-gray-400">찾는 항목이 없어요</p>}
          </div>
        </div>)}
    </div>)
}

/** 글자 칸 (✕로 지우기). onEnter 가 있으면 Enter로 찾기 */
export function TextBox({ value, onChange, placeholder, width = 180, onEnter }:
  { value: string; onChange: (v: string) => void; placeholder?: string; width?: number; onEnter?: () => void }) {
  return (
    <div className="relative" style={{ width }}>
      <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
        onKeyDown={e => { if (e.key === 'Enter' && onEnter) onEnter() }}
        className="w-full border border-gray-300 rounded-lg pl-3 pr-7 py-1.5 text-sm focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" />
      {value && <button type="button" onClick={() => onChange('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 text-sm" title="지우기">✕</button>}
    </div>)
}

/** 문자열 목록 → 옵션 (중복 제거·정렬) */
export const optsOf = (xs: (string | null | undefined)[], group?: (v: string) => string): Opt[] =>
  Array.from(new Set(xs.filter((x): x is string => !!x))).sort().map(v => ({ value: v, group: group?.(v) }))

/** 라인·설비 이름의 앞머리로 묶음 이름 (라인] / 가공] / 설비]) */
export const lineGroup = (v: string) => v.startsWith('라인]') ? '라인' : v.startsWith('가공]') ? '가공' : v.startsWith('설비]') ? '설비' : '기타'
