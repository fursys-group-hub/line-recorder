'use client'
import { useEffect, useState } from 'react'
import { api, Setup, Search, ProductView, Manage, Editor } from './ui'

// ───────────────────────── 페이지 ─────────────────────────
export default function StPage() {
  const [state, setState] = useState<'loading' | 'ok' | 'migrate' | 'error'>('loading')
  const [code, setCode] = useState<string | null>(null)
  const [edit, setEdit] = useState<string | null>(null)
  const [ver, setVer] = useState(0)
  const refresh = () => setVer(v => v + 1)

  async function check() {
    const r = await api('/api/st')
    setState(r.ok ? 'ok' : r.needsMigration ? 'migrate' : 'error')
  }
  useEffect(() => {
    check()
    const p = new URLSearchParams(window.location.search)   // 상단 통합 검색에서 들어올 때
    if (p.get('code')) setCode(p.get('code')!.toUpperCase())
    if (p.get('edit')) setEdit(p.get('edit'))
  }, [])

  if (state === 'loading') return <div className="text-sm text-gray-400">불러오는 중…</div>
  if (state === 'migrate') return <Setup onDone={check} />
  if (state === 'error') return <div className="text-sm text-red-500">불러오지 못했어요. <button className="underline" onClick={check}>다시 시도</button></div>

  return (
    <div className="space-y-4 max-w-[1400px]">
      <Search onPick={setCode} />
      {code && <ProductView key={code + ver} code={code} onEdit={setEdit} onChanged={refresh} />}
      <Manage ver={ver} onEdit={setEdit} onChanged={refresh} />
      {edit && <Editor code={edit} onClose={() => { setEdit(null); refresh() }} />}
    </div>
  )
}

