'use client'
import { useEffect, useState } from 'react'
import { api, f1, Setup, Editor } from '../st/ui'
import { FilterBar, Field, SearchSelect, TextBox, optsOf } from '../filters'

// 표준시간 > 묶음 관리: 단품 묶음(조립 ST에 묶인 단품코드) · 재공 묶음(이름이 같은 재공을 공정 ST 하나로)
export default function GroupsPage() {
  const [tab, setTab] = useState<'dan' | 'wip'>('dan')
  const [edit, setEdit] = useState<string | null>(null)
  const [need, setNeed] = useState(false)
  const [ver, setVer] = useState(0)
  if (need) return <Setup onDone={() => setNeed(false)} />
  return (
    <div className="space-y-4 max-w-[1200px]">
      <div className="flex gap-1 text-sm">
        {([['dan', '단품 묶음 (조립 ST)'], ['wip', '재공 묶음 (가공 ST)']] as const).map(([k, l]) =>
          <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-lg ${tab === k ? 'bg-indigo-500 text-white' : 'text-gray-600 hover:bg-gray-200'}`}>{l}</button>)}
      </div>
      {tab === 'dan' ? <DanTab key={ver} onEdit={setEdit} onNeed={() => setNeed(true)} /> : <WipTab key={ver} onEdit={setEdit} onNeed={() => setNeed(true)} />}
      {edit && <Editor code={edit} onClose={() => { setEdit(null); setVer(v => v + 1) }} />}
    </div>
  )
}

function DanTab({ onEdit, onNeed }: { onEdit: (c: string) => void; onNeed: () => void }) {
  const [items, setItems] = useState<any[] | null>(null)
  const [q, setQ] = useState('')
  const [line, setLine] = useState('')
  useEffect(() => { api('/api/st').then(r => r.needsMigration ? onNeed() : setItems((r.items ?? []).filter((i: any) => i.kind !== '공정'))) }, [])
  const Q = q.trim().toUpperCase()
  const list = (items ?? []).filter(i => (!line || i.line === line) && (!Q || i.product_codes.some((c: string) => c.includes(Q)) || (i.name ?? '').toUpperCase().includes(Q) || i.st_code.toUpperCase().includes(Q)))
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-500">같은 조립 작업을 하는 단품코드를 조립 ST 하나로 묶어요. 줄을 누르면 편집 창의 [단품 묶음·설정] 탭에서 추천 단품을 보고 고칠 수 있어요.</p>
      <FilterBar right={items ? `${list.length}개` : ''}>
        <Field label="라인"><SearchSelect value={line} onChange={setLine} options={optsOf((items ?? []).map(i => i.line))} width={200} /></Field>
        <Field label="단품코드 · 조립 ST 이름"><TextBox value={q} onChange={setQ} placeholder="예: CH5201 — 어느 조립 ST에 묶였는지" width={300} /></Field>
      </FilterBar>
      <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
        {!items ? <p className="p-4 text-sm text-gray-400">불러오는 중…</p> : !list.length ? <p className="p-4 text-sm text-gray-400">{Q ? `'${q}'가 묶인 조립 ST가 없어요` : '조립 ST가 없어요'}</p> : (
          <table className="w-full text-sm">
            <thead className="text-xs text-gray-500 bg-gray-50"><tr>{['조립 ST', '라인', '묶은 단품', '수'].map(h => <th key={h} className="px-3 py-2 text-left font-medium">{h}</th>)}</tr></thead>
            <tbody>{list.map(i => (
              <tr key={i.st_code} onClick={() => onEdit(i.st_code)} className="border-t border-gray-100 cursor-pointer hover:bg-blue-50 align-top">
                <td className="px-3 py-2"><b>{i.name ?? i.st_code}</b> <span className="text-xs font-mono text-gray-400">{i.st_code}</span></td>
                <td className="px-3 py-2 text-xs">{i.line}</td>
                <td className="px-3 py-2">{i.product_codes.slice(0, 8).map((c: string) =>
                  <span key={c} className={`inline-block text-xs font-mono rounded px-1.5 py-0.5 mr-1 mb-1 ${Q && c.includes(Q) ? 'bg-amber-200' : 'bg-green-50 text-green-800'}`}>{c}</span>)}
                  {i.product_codes.length > 8 && <span className="text-xs text-gray-500">외 {i.product_codes.length - 8}</span>}
                  {!i.product_codes.length && <span className="text-xs text-red-600">묶은 단품 없음</span>}</td>
                <td className="px-3 py-2 tabular-nums">{i.product_codes.length}</td>
              </tr>))}</tbody>
          </table>)}
      </div>
    </div>
  )
}

function WipTab({ onEdit, onNeed }: { onEdit: (c: string) => void; onNeed: () => void }) {
  const [groups, setGroups] = useState<any[] | null>(null)
  const [q, setQ] = useState('')
  const [cands, setCands] = useState<any[] | null>(null)
  const [msg, setMsg] = useState('')
  const [one, setOne] = useState(false)   // 이름이 달라도 찾은 재공 전체를 한 묶음 후보로
  const loadGroups = () => api('/api/st/wipgroup').then(r => r.needsMigration ? onNeed() : setGroups(r.groups ?? []))
  useEffect(() => { loadGroups() }, [])
  async function search(e?: React.FormEvent) {
    e?.preventDefault(); if (!q.trim()) return setCands(null)
    setMsg(''); const r = await api(`/api/st/wipgroup?q=${encodeURIComponent(q.trim())}`); setCands(r.candidates ?? [])
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-500">층·색상·내수/수출만 다르고 같은 작업을 하는 재공(예: [1층]/[2층]/[3층] TILT 4000G)을 대표 재공 하나의 가공 ST로 묶어요. 이름 앞의 [..]·(..)·n층) 과 끝의 ', 색상', 공백·_·- 는 무시하고 같은 이름끼리 모아 보여 줘요. 이름이 다른 유사 형상(예: TILT 4060G 와 4050G 틸트)은 쉼표로 함께 찾고 '한 묶음으로 보기'를 켜서 묶어요. 대표를 바꾸려면 지금 대표와 새 대표 재공코드를 쉼표로 찾아, 새 대표를 고르고 지금 대표에 체크해 묶어요(지금 대표의 ST는 삭제되고 묶여 있던 재공은 새 대표로 옮겨요).</p>
      <FilterBar>
        <Field label="재공 이름·코드 (쉼표로 여러 개)"><TextBox value={q} onChange={setQ} onEnter={() => search()} placeholder="예: TILT 4060G, 4050G 틸트" width={300} /></Field>
        <button onClick={() => search()} className="bg-indigo-500 text-white rounded-lg px-4 py-1.5 text-sm">명칭 찾기</button>
        <label className="flex items-center gap-1 text-sm text-gray-700"><input type="checkbox" checked={one} onChange={e => setOne(e.target.checked)} />이름이 달라도 한 묶음으로 보기</label>
      </FilterBar>
      <BomSuggest onSaved={(m) => { setMsg(m); loadGroups() }} onEdit={onEdit} />
      {msg && <p className="text-sm text-gray-700">{msg}</p>}
      {cands && (!cands.length ? <p className="text-sm text-gray-400">찾은 재공이 없어요.</p>
        : one ? <Candidate key={'all:' + cands.map(c => c.norm).join('|')} c={{ norm: '찾은 재공 전체', items: cands.flatMap(c => c.items) }} onSaved={(m) => { setMsg(m); search(); loadGroups() }} onEdit={onEdit} />
        : cands.map(c => <Candidate key={c.norm} c={c} onSaved={(m) => { setMsg(m); search(); loadGroups() }} onEdit={onEdit} />))}
      <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
        <h2 className="font-semibold text-sm px-4 pt-4">지금 묶인 재공 {groups?.length ?? ''}묶음</h2>
        {!groups ? <p className="p-4 text-sm text-gray-400">불러오는 중…</p> : !groups.length ? <p className="p-4 text-sm text-gray-400">아직 없어요. 위에서 이름으로 찾아 묶어 보세요.</p> : (
          <table className="w-full text-sm mt-2"><tbody>{groups.map(g => (
            <tr key={g.st_code} onClick={() => onEdit(g.st_code)} className="border-t border-gray-100 cursor-pointer hover:bg-blue-50 align-top">
              <td className="px-4 py-2"><b>{g.name}</b><div className="text-xs font-mono text-gray-400">대표 {g.st_code}</div></td>
              <td className="px-4 py-2 text-xs">{g.line}</td>
              <td className="px-4 py-2">{g.product_codes.map((c: string) => <span key={c} className="inline-block text-xs font-mono bg-gray-100 rounded px-1.5 py-0.5 mr-1 mb-1">{c}</span>)}</td>
              <td className="px-4 py-2 tabular-nums text-xs">{g.product_codes.length + 1}개</td>
            </tr>))}</tbody></table>)}
      </div>
    </div>
  )
}

function Candidate({ c, onSaved, onEdit }: { c: { norm: string; items: any[] }; onSaved: (m: string) => void; onEdit: (code: string) => void }) {
  // 기본 대표: 이미 ST가 있는 재공 → 없으면 첫 번째
  const [rep, setRep] = useState<string>(() => (c.items.find(i => i.st_code === i.code) ?? c.items.find(i => i.st_code) ?? c.items[0]).st_code ?? c.items[0].code)
  const [sel, setSel] = useState<Set<string>>(() => new Set(c.items.filter(i => i.st_code === rep || !i.st_code).map(i => i.code)))
  const [err, setErr] = useState('')
  const prices = Array.from(new Set(c.items.map(i => i.price))).filter(p => p != null)
  const toggle = (code: string) => setSel(s => { const n = new Set(s); n.has(code) ? n.delete(code) : n.add(code); return n })
  async function save() {
    setErr('')
    // 대표가 아닌데 자기 ST가 있는 재공 → 그 ST를 지우고 묶음 (확인 받음)
    const drop = c.items.filter(i => sel.has(i.code) && i.code !== rep && i.st_code === i.code).map(i => i.code)
    if (drop.length && !confirm(`${drop.join(', ')} 의 자기 ST(요소작업·인원별 편성·버전 이력·AI 분석)를 삭제하고 대표 ${rep} 의 ST로 묶어요.\n그 재공이 다른 재공들을 묶고 있던 대표라면, 그 재공들도 모두 ${rep} 묶음으로 옮겨요.\n삭제한 ST는 되돌릴 수 없어요. 계속할까요?`)) return
    // 대표 묶음에 이미 있던 재공 중 화면에서 체크를 푼 것만 뺌 (화면에 안 나온 기존 재공은 그대로)
    const remove = c.items.filter(i => i.st_code === rep && i.code !== rep && !sel.has(i.code)).map(i => i.code)
    const r = await api('/api/st/wipgroup', 'PUT', { rep, codes: Array.from(sel), remove, name: c.items.find(i => i.code === rep)?.name, drop: drop.length > 0 })
    if (!r.ok) return setErr(r.error)
    onSaved(`${rep}${r.created ? ' (가공 ST 새로 만듦)' : ''} 에 ${sel.size - (sel.has(rep) ? 1 : 0)}개를 묶었어요${drop.length ? ` · 자기 ST 삭제: ${drop.join(', ')}` : ''}${r.moved ? ` · 기존 묶음에서 ${r.moved}개 옮김` : ''}${remove.length ? ` · 뺌: ${remove.join(', ')}` : ''}`)
  }
  return (
    <div className="bg-white rounded-xl shadow-sm p-4">
      <div className="flex items-baseline gap-2 flex-wrap mb-2">
        <b className="text-sm">{c.norm}</b><span className="text-xs text-gray-500">재공 {c.items.length}개 · 가공단가 {prices.length === 1 ? `${prices[0]?.toLocaleString()}원 (모두 같음)` : `${prices.length}가지`}</span>
        <button onClick={() => setSel(new Set(c.items.filter(i => !i.st_code || i.st_code === rep).map(i => i.code)))} className="ml-auto text-xs border border-gray-300 rounded px-2 py-0.5">같은 것 모두 넣기</button>
      </div>
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead className="text-xs text-gray-500"><tr>{['', '대표', '재공코드', '재공명', '가공단가', 'ERP 공수', '설비', '지금 묶음'].map(h => <th key={h} className="px-2 py-1 text-left font-medium whitespace-nowrap">{h}</th>)}</tr></thead>
        <tbody>{c.items.map(i => {
          const other = i.st_code && i.st_code !== rep
          return (
            <tr key={i.code} className={`border-t border-gray-100 ${other ? 'text-gray-400' : ''}`}>
              <td className="px-2 py-1"><input type="checkbox" checked={sel.has(i.code) || i.code === rep} disabled={i.code === rep} onChange={() => toggle(i.code)} /></td>
              <td className="px-2 py-1"><input type="radio" name={`rep-${c.norm}`} checked={rep === i.code} onChange={() => { setRep(i.code); setSel(s => new Set(s).add(i.code)) }} /></td>
              <td className="px-2 py-1 font-mono text-xs whitespace-nowrap">{i.code}</td>
              <td className="px-2 py-1">{i.name}{i.bomNote && <div className={`text-[11px] ${i.bomNote.startsWith('BOM 같음') || i.bomNote.startsWith('기준') ? 'text-green-700' : 'text-amber-700'}`}>{i.bomNote}</div>}</td>
              <td className="px-2 py-1 text-right tabular-nums">{i.price != null ? i.price.toLocaleString() : '—'}</td>
              <td className="px-2 py-1 text-right tabular-nums">{i.erp_sec != null ? `${f1(i.erp_sec)}초` : '—'}</td>
              <td className="px-2 py-1 text-xs">{i.equips.join(', ') || <span className="text-gray-400">미지정</span>}</td>
              <td className="px-2 py-1 text-xs">{i.st_code ? <button onClick={() => onEdit(i.st_code)} className="underline">{i.st_code === i.code ? '자기 ST' : `묶음 ${i.st_code}`}</button> : ''}
                {i.st_code === i.code && i.code !== rep && sel.has(i.code) && <div className="text-[11px] text-red-600 whitespace-nowrap">묶으면 이 ST 삭제</div>}</td>
            </tr>)
        })}</tbody>
      </table></div>
      <div className="flex items-center gap-2 mt-2">
        <button onClick={save} className="bg-green-700 text-white rounded-lg px-4 py-1.5 text-sm">대표 {rep}에 {Array.from(sel).filter(x => x !== rep).length}개 묶기</button>
        <span className="text-xs text-gray-500">다른 묶음에 있던 재공은 이 묶음으로 옮겨져요</span>
        {err && <span className="text-sm text-red-600">{err}</span>}
      </div>
    </div>
  )
}

/** BOM이 비슷한 재공 추천: 설비를 고르면 그 설비 재공의 BOM(1레벨 자재)을 ERP 통합BOM(시디즈평택공장)으로 받아 비교 →
 *  자재가 일부만 다르거나 색상만 다른 재공끼리 묶음 후보로 보여 줌 */
type BomItem = { code: string; name: string | null; color: string | null; price: number | null; erp_sec: number | null; equips: string[]; st_code: string | null; mats: { code: string; color: string; name: string | null }[] | null }
function BomSuggest({ onSaved, onEdit }: { onSaved: (m: string) => void; onEdit: (c: string) => void }) {
  const [open, setOpen] = useState(false)
  const [equips, setEquips] = useState<{ equip: string; wips: number }[] | null>(null)
  const [equip, setEquip] = useState('')
  const [items, setItems] = useState<BomItem[] | null>(null)
  const [th, setTh] = useState(70)   // 비슷함 기준 (자재코드 겹침 %)
  const [prog, setProg] = useState(''); const [busy, setBusy] = useState(false)
  useEffect(() => { if (open && !equips) api('/api/st/wipbom').then(r => setEquips(r.equips ?? [])) }, [open])
  const load = (eq = equip) => eq && api(`/api/st/wipbom?equip=${encodeURIComponent(eq)}`).then(r => setItems(r.items ?? []))
  async function fetchAll(force = false) {
    if (!items) return
    const todo = items.filter(i => i.color && (force || !i.mats)); setBusy(true)
    let n = 0, bad = 0
    for (const i of todo) {
      n++; setProg(`BOM 받는 중 ${n}/${todo.length} — ${i.code}`)
      const r = await fetch('/api/st/wipbom', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: i.code, color: i.color }) }).then(x => x.json()).catch(() => ({ ok: false, error: '연결 실패' }))
      if (!r.ok) { bad++; if (['키 무효', '이용 권한 없음', '사용자 정보 없음', 'ERP 화면 권한 없음', '설정 없음', '조회 범위 밖'].includes(r.kind)) { setProg(`멈춤: ${r.kind} — ${r.error}`); setBusy(false); return } }
      else setItems(list => list && list.map(x => x.code === i.code ? { ...x, mats: r.mats } : x))
    }
    setBusy(false); setProg(`${todo.length}개 받음${bad ? ` · 실패 ${bad}개` : ''}`)
  }
  // 비교: 자재 겹침 = 교집합 / 합집합. 기준 이상인 짝을 이어서 묶음
  // 같은 자재 = 이름에서 색상 표기(BK·SG·WH 같은 영문 대문자 2~3자)·괄호·쉼표·공백을 뗀 이름이 같음 (색상별로 자재코드가 달라도 같은 자재로 봄)
  const key = (m: { code: string; name: string | null }) => (m.name ?? '').replace(/(^|[\s,(\[])[A-Z]{2,3}(?=$|[\s,)\]])/g, '$1').replace(/[\s,_()\[\]\-]/g, '').toLowerCase() || m.code
  const withBom = (items ?? []).filter(i => i.mats && i.mats.length)
  const parent = new Map<string, string>(withBom.map(i => [i.code, i.code]))
  const find = (x: string): string => parent.get(x) === x ? x : find(parent.get(x)!)
  const sim = (a: BomItem, b: BomItem) => { const A = new Set(a.mats!.map(key)), B = new Set(b.mats!.map(key)); let n = 0; A.forEach(x => { if (B.has(x)) n++ }); return n / (A.size + B.size - n) }
  for (let i = 0; i < withBom.length; i++) for (let j = i + 1; j < withBom.length; j++)
    if (sim(withBom[i], withBom[j]) * 100 >= th) parent.set(find(withBom[j].code), find(withBom[i].code))
  const clusters = Array.from(withBom.reduce((m, i) => m.set(find(i.code), [...(m.get(find(i.code)) ?? []), i]), new Map<string, BomItem[]>()).values())
    .filter(c => c.length > 1).sort((a, b) => b.length - a.length)
  const describe = (c: BomItem[]) => {
    const base = c.find(i => i.st_code === i.code) ?? c.find(i => i.st_code) ?? c[0]
    const B = new Map(base.mats!.map(m => [key(m), m]))
    return c.map(i => {
      if (i === base) return { ...i, bomNote: `기준 BOM · 자재 ${i.mats!.length}개` }
      const A = new Map(i.mats!.map(m => [key(m), m]))
      const add = Array.from(A.keys()).filter(k => !B.has(k)), del = Array.from(B.keys()).filter(k => !A.has(k))
      const col = Array.from(A.keys()).filter(k => B.has(k) && (A.get(k)!.color !== B.get(k)!.color || A.get(k)!.code !== B.get(k)!.code))
      const nm = (m?: { code: string; name: string | null }) => m ? (m.name ?? m.code) : ''
      const parts = [add.length && `추가 ${add.map(k => nm(A.get(k))).join(', ')}`, del.length && `빠짐 ${del.map(k => nm(B.get(k))).join(', ')}`, col.length && `색상·코드만 다른 자재 ${col.length}개`].filter(Boolean)
      return { ...i, bomNote: parts.length ? `${Math.round(sim(i, base) * 100)}% 같음 — ${parts.join(' · ')}` : 'BOM 같음' }
    })
  }
  const noBom = (items ?? []).filter(i => i.mats && !i.mats.length).length, noColor = (items ?? []).filter(i => !i.color).length, notYet = (items ?? []).filter(i => i.color && !i.mats).length
  return (
    <div className="bg-white rounded-xl shadow-sm p-4">
      <button onClick={() => setOpen(!open)} className="font-semibold text-sm">{open ? '▾' : '▸'} BOM이 비슷한 재공 추천 <span className="font-normal text-xs text-gray-500">— 설비를 고르면 재공 BOM을 풀어 비교해, 자재가 일부만 다른 재공끼리 묶음 후보로 보여 줘요</span></button>
      {open && <div className="mt-3 space-y-3">
        <div className="flex flex-wrap gap-x-3 gap-y-2 items-end">
          <Field label="설비 (BOM: 시디즈평택공장)"><SearchSelect value={equip} onChange={v => { setEquip(v); setItems(null); setProg(''); load(v) }} options={(equips ?? []).map(e => ({ value: e.equip, label: `${e.equip} (재공 ${e.wips})` }))} width={280} /></Field>
          <Field label={`비슷함 기준 ${th}%`}><input type="range" min={40} max={100} step={5} value={th} onChange={e => setTh(Number(e.target.value))} className="w-36" /></Field>
          {items && <button onClick={() => fetchAll()} disabled={busy} className="bg-indigo-500 text-white rounded-lg px-3 py-1.5 text-sm disabled:bg-gray-300">{notYet ? `BOM 받기 (${notYet}개)` : 'BOM 다시 받기'}</button>}
          {items && !notYet && <button onClick={() => fetchAll(true)} disabled={busy} className="text-xs text-gray-500 underline">전체 다시 받기</button>}
        </div>
        {!equip && <p className="text-xs text-gray-500">설비를 고르고 [BOM 받기]를 누르세요. BOM은 한 번 받으면 보관돼서 다음부터는 바로 비교해요.</p>}
        {items && <p className="text-xs text-gray-500">재공 {items.length}개 · BOM 있음 {withBom.length} · BOM 비어 있음 {noBom} · 아직 안 받음 {notYet}{noColor ? ` · 재공 색상 모름 ${noColor} (가공비 다시 올리면 채워져요)` : ''}{prog && <span className="ml-2 text-gray-700">{prog}</span>}</p>}
        {items && withBom.length > 1 && !clusters.length && <p className="text-sm text-gray-400">기준 {th}% 이상 비슷한 재공이 없어요 — 기준을 낮춰 보세요.</p>}
        {clusters.map(c => { const d = describe(c); return <Candidate key={d.map(x => x.code).join('|') + th} c={{ norm: `BOM 비슷한 재공 ${c.length}개 — ${d[0].name ?? d[0].code} 외`, items: d }} onSaved={(m) => { onSaved(m); load() }} onEdit={onEdit} /> })}
      </div>}
    </div>)
}
