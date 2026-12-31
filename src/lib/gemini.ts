// Gemini(구글 AI 스튜디오) 영상 분석 — 서버 전용
// 환경변수: GEMINI_API_KEY (AI 스튜디오 > Get API key), GEMINI_MODEL (AI 스튜디오에서 쓰는 모델 이름, 선택)
// 유튜브 링크는 '공개' 영상만 Gemini가 읽을 수 있음 (일부 공개·비공개는 불가)

export type AiRow = {
  cycle: number; wp_no: number; wp_name: string; seq: number; element_name: string
  start_sec: number; end_sec: number; waste: string; value_class: 'VA' | 'BVA' | 'NVA'; prep: string; note: string
  diff?: number[]; diff_note?: string   // 조립 난이도 [Human, 방향, Align, Handling, 치공구] 1~5 (0 = 판단 못 함)
}
type AiDiff = { wp_no: number; seq: number; human: number; direction: number; align: number; handling: number; tool: number; reason?: string }
export type AiResult = { cycles: { cycle: number; complete: boolean; note: string }[]; rows: AiRow[]; summary: string; difficulty?: AiDiff[] }

// 조립 난이도 Index (조립난이도 분석 v3, 재질 제외) — 요소작업마다 항목별 1~5
export const DIFF_KEYS = ['Human', '방향', 'Align', 'Handling', '치공구'] as const
const DIFF_GUIDE = `[조립 난이도 Index — 요소작업마다 항목별 1~5단계, 영상으로 판단이 안 되면 0]
Human: 1 손가락/손목 · 2 팔꿈치 · 3 어깨/허리 사용 · 4 Turn 동작 · 5 보행(2보 이상)
방향: 1 위에서 · 2 앞에서 · 3 옆에서 · 4 이중방향 or 시야 가림 · 5 밑에서 or 접근 방해
Align: 1 자동 or 개략 Align · 2 코너부 or Hole Align · 3 평면, 한변 Guide Line · 4 평면, 양변 Guide Line · 5 외관물 Guide Line 없음
Handling: 1 한손 · 2 두손 · 3 허리 사용 · 4 중량물(Hoist) · 5 2인작업
치공구: 1 사용 안 함 · 2 전용 Jig 사용 · 3 치공구 사용 · 4 치공구(숙련도 필요) · 5 복수 치공구 사용`

export const DEFAULT_MODEL = 'gemini-2.5-pro'

export function youtubeWatchUrl(u: string): string | null {
  const m = String(u).match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/)
  return m ? `https://www.youtube.com/watch?v=${m[1]}` : null
}

export function prompt(o: { product: string; context: string; known: { wp_no: number | null; wp_name: string | null; element_name: string }[] }) {
  const known = o.known.length
    ? `\n[기존 요소작업 목록 — 이름과 WP 구분을 되도록 그대로 사용]\n${o.known.map(e => `WP${e.wp_no ?? '-'} ${e.wp_name ?? ''} | ${e.element_name}`).join('\n')}\n`
    : ''
  return `당신은 의자 조립 공장의 IE(산업공학) 담당자입니다. 영상은 "${o.product}" 작업을 촬영한 것입니다.
영상 전체(00:00~끝)를 끊김 없이 연속으로 요소작업 단위로 분해해 표준시간(ST) 산출용 초안을 만드세요.

[촬영 메모] ${o.context || '(없음)'}
${known}
[규칙]
1. 같은 작업이 반복되면 회차(cycle 1,2,3…)로 나누고, 회차 사이 빈 구간도 빠짐없이 어느 행에든 포함하세요.
   WP(작업자) 번호: 같은 작업자가 하는 요소작업은 같은 WP입니다. 제품·작업이 다른 작업자에게 넘어가면 다음 WP(1→2→3…)로 바꾸고, WP이름에는 그 작업자가 맡은 범위를 짧게 쓰세요 (예: 좌판 조립). 혼자 처음부터 끝까지 하면 모두 WP1입니다.
2. 모든 회차에서 같은 요소작업은 같은 이름·같은 WP·같은 순번(seq)을 쓰세요. 회차 간 비교와 평균을 내야 합니다. 한 회차에서 일부만 촬영됐으면 있는 요소작업만 쓰고 순번은 유지하세요.
3. start_sec·end_sec는 영상 시작부터의 초(정수)이고, 행끼리 겹치거나 비지 않게 이어 붙이세요.
4. 요소작업은 3~30초 정도로 나누고, 볼트 체결은 개수를 이름에 적으세요 (예: "등판-좌판 연결부 볼트 4개 체결").
5. value_class: VA(가치 작업) / BVA(필수 부수: 검사·라벨·배출) / NVA(운반·비닐 제거·대기·찾기·닦기). waste: Transportation / Unnecessary/Excess Motion / Waiting / Defects / Over Production / - 중 하나.
6. prep: 내준비 / 외준비 / 조정시간 중 하나.
7. note: 화면이 가려진 구간, 확인이 필요한 부분, 섞여 있는 동작 등을 짧게.
8. cycles: 회차마다 처음부터 끝까지 다 찍혔는지(complete)와 메모.
9. summary: 회차별 WP 합계 비교와 개선 포인트를 5줄 이내 한국어로.
10. difficulty: 요소작업(WP·순번)마다 한 번씩, 아래 기준으로 조립 난이도를 매기고 reason에 근거와 개선 Point를 짧게 쓰세요. 여러 회차에서 보이면 가장 잘 보이는 회차로 판단하세요.

${DIFF_GUIDE}`
}

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    cycles: { type: 'ARRAY', items: { type: 'OBJECT', properties: { cycle: { type: 'INTEGER' }, complete: { type: 'BOOLEAN' }, note: { type: 'STRING' } }, required: ['cycle', 'complete'] } },
    rows: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          cycle: { type: 'INTEGER' }, wp_no: { type: 'INTEGER' }, wp_name: { type: 'STRING' }, seq: { type: 'INTEGER' },
          element_name: { type: 'STRING' }, start_sec: { type: 'NUMBER' }, end_sec: { type: 'NUMBER' },
          waste: { type: 'STRING' }, value_class: { type: 'STRING', enum: ['VA', 'BVA', 'NVA'] }, prep: { type: 'STRING' }, note: { type: 'STRING' },
        },
        required: ['cycle', 'wp_no', 'wp_name', 'seq', 'element_name', 'start_sec', 'end_sec', 'value_class'],
      },
    },
    summary: { type: 'STRING' },
    difficulty: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          wp_no: { type: 'INTEGER' }, seq: { type: 'INTEGER' }, human: { type: 'INTEGER' }, direction: { type: 'INTEGER' },
          align: { type: 'INTEGER' }, handling: { type: 'INTEGER' }, tool: { type: 'INTEGER' }, reason: { type: 'STRING' },
        },
        required: ['wp_no', 'seq', 'human', 'direction', 'align', 'handling', 'tool'],
      },
    },
  },
  required: ['cycles', 'rows'],
}

/** 유튜브 공개 영상을 Gemini로 분석해 요소작업 초안(JSON)을 받는다. 긴 영상은 수 분 걸림 */
export async function analyzeVideo(o: { videoUrl: string; product: string; context: string; known: { wp_no: number | null; wp_name: string | null; element_name: string }[]; model?: string }): Promise<{ model: string; result: AiResult }> {
  const key = process.env.GEMINI_API_KEY
  if (!key) throw new Error('GEMINI_API_KEY가 서버에 설정되지 않았어요 (관리자에게 문의)')
  const url = youtubeWatchUrl(o.videoUrl)
  if (!url) throw new Error('유튜브 링크가 아니에요')
  const model = (o.model || process.env.GEMINI_MODEL || DEFAULT_MODEL).trim()
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ file_data: { file_uri: url } }, { text: prompt(o) }] }],
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: SCHEMA },
    }),
    signal: AbortSignal.timeout(15 * 60 * 1000),
  })
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    const msg = body?.error?.message ?? `HTTP ${res.status}`
    if (res.status === 429) throw new Error(`사용 한도 초과 — 잠시 후 다시 (${msg})`)
    if (res.status === 403 || res.status === 401) throw new Error(`API 키 권한 문제 (${msg})`)
    throw new Error(`Gemini 오류: ${msg} — 영상이 '공개'인지, 모델 이름(${model})이 맞는지 확인`)
  }
  const text = (body?.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? '').join('')
  let result: AiResult
  try { result = JSON.parse(text) } catch { throw new Error('Gemini 응답을 읽지 못했어요 (JSON 아님)') }
  return { model, result: tidy(result) }
}

function tidy(result: AiResult): AiResult {
  if (!Array.isArray(result?.rows) || !result.rows.length) throw new Error('요소작업이 비어 있어요')
  result.rows = result.rows
    .map(r => ({ ...r, start_sec: Number(r.start_sec), end_sec: Number(r.end_sec), waste: r.waste ?? '', prep: r.prep ?? '', note: r.note ?? '' }))
    .filter(r => Number.isFinite(r.start_sec) && Number.isFinite(r.end_sec) && r.end_sec >= r.start_sec)
    .sort((a, b) => a.start_sec - b.start_sec)
  if (!Array.isArray(result.cycles) || !result.cycles.length)
    result.cycles = Array.from(new Set(result.rows.map(r => r.cycle))).sort((a, b) => a - b).map(c => ({ cycle: c, complete: true, note: '' }))
  result.summary = result.summary ?? ''
  // 난이도는 요소작업(WP·순번)마다 한 번 → 모든 회차의 같은 요소작업 줄에 붙임
  const lv = (v: unknown) => { const n = Math.round(Number(v)); return n >= 1 && n <= 5 ? n : 0 }
  for (const d of Array.isArray(result.difficulty) ? result.difficulty : []) {
    const diff = [d.human, d.direction, d.align, d.handling, d.tool].map(lv)
    for (const r of result.rows) if (r.wp_no === Number(d.wp_no) && r.seq === Number(d.seq)) { r.diff = diff; r.diff_note = String(d.reason ?? '').slice(0, 300) }
  }
  return result
}

// ── API 키 없이: AI 스튜디오(웹)에서 직접 분석하고 결과를 붙여넣는 방식 ──
/** AI 스튜디오에 붙여넣을 프롬프트. 결과는 아래 표 형식(| 구분)으로 받는다 */
export function manualPrompt(o: { videoUrl: string; product: string; context: string; known: { wp_no: number | null; wp_name: string | null; element_name: string }[] }) {
  return `영상: ${o.videoUrl}

${prompt(o)}

[출력 형식 — 반드시 이 형식만, 다른 설명 없이]
결과 전체를 코드 블록(\`\`\`) 하나 안에만 쓰세요 (화면에서 취소선·표로 바뀌지 않고 복사 버튼으로 그대로 복사되게).
첫 줄에 머리글, 그 아래 요소작업 한 줄씩. 칸은 | 로 구분하고 시작초·완료초는 영상 시작부터의 초(정수). 회차·WP·순번 칸은 숫자만.
회차|WP|WP이름|순번|요소작업|시작초|완료초|낭비요소|가치|준비|메모
칸 안에는 | 와 ~ 를 쓰지 마세요 (범위는 "8-10초"처럼).
요소작업 줄 다음에, 요소작업(WP·순번)마다 한 줄씩 조립 난이도를 같은 코드 블록에 쓰세요 (회차마다 반복하지 말고 한 번만, 각 칸은 1~5 숫자, 판단 못 하면 0).
난이도|WP|순번|Human|방향|Align|Handling|치공구|근거·개선Point
코드 블록 마지막 줄에 "요약:" 으로 시작하는 summary를 쓰세요.`
}

const toSec = (v: string) => { const t = v.trim(); if (/^\d+:\d{1,2}(:\d{1,2})?$/.test(t)) return t.split(':').reduce((a, x) => a * 60 + Number(x), 0); return Number(t) }

/** 붙여넣은 결과 읽기: JSON(분석 API와 같은 형식) 또는 | 구분 표
 *  표 칸: 회차|WP|WP이름|순번|요소작업|시작|완료|낭비|가치|준비|메모  (WP이름 없는 10칸 표도 읽음). 시각은 초 또는 mm:ss */
export function parseManual(text: string): AiResult {
  const t = text.trim().replace(/^```(json)?/i, '').replace(/```$/, '').trim()
  if (t.startsWith('{')) {
    let j: AiResult
    try { j = JSON.parse(t) } catch { throw new Error('JSON을 읽지 못했어요 — 결과 전체를 그대로 붙여넣어 주세요') }
    return tidy(j)
  }
  const rows: AiRow[] = []; let summary = ''; const difficulty: AiDiff[] = []
  let inDiff = false   // '난이도|WP|순번|Human…' 머리글 다음 줄부터는 난이도 줄 (AI가 첫 칸에 '난이도' 대신 1 같은 숫자를 쓰는 경우가 있음)
  for (const raw of t.split(/\r?\n/)) {
    const tr = raw.trim()
    const line = tr.startsWith('|') ? tr.slice(1).replace(/\|$/, '') : tr   // 마크다운 표(| … |)만 양끝 | 를 뗌 — 메모가 빈 줄 끝의 | 는 칸 구분이라 그대로
    if (/^요약\s*[:：]/.test(line)) { summary = line.replace(/^요약\s*[:：]\s*/, ''); continue }
    if (!line || line.startsWith('#') || /^[-|:\s]+$/.test(line)) continue
    const c = line.split('|').map(x => x.trim())
    const num = (v: string) => Number((v.match(/\d+/) ?? [''])[0])          // 'WP2' · '1회차' 처럼 글자가 붙어도 숫자만
    if (c[0] === '난이도' && !num(c[1])) { inDiff = true; continue }   // 난이도 머리글
    if (c[0] === '난이도' || (inDiff && c.length >= 8 && c.length < 11)) {   // 난이도|WP|순번|Human|방향|Align|Handling|치공구|근거
      if (num(c[1]) && num(c[2])) difficulty.push({ wp_no: num(c[1]), seq: num(c[2]), human: num(c[3]), direction: num(c[4]), align: num(c[5]), handling: num(c[6]), tool: num(c[7]), reason: c.slice(8).join(' | ') })
      continue
    }
    if (c.length < 10 || !num(c[0])) continue                          // 머리글·설명 줄 건너뜀
    const w = c.length >= 11 ? c : [c[0], c[1], `WP${num(c[1])}`, ...c.slice(2)]
    const vc = (w[8] || '').toUpperCase()
    rows.push({ cycle: num(w[0]), wp_no: num(w[1]) || 1, wp_name: w[2] || `WP${w[1]}`, seq: Number(w[3]) || rows.length + 1, element_name: w[4],
      start_sec: toSec(w[5]), end_sec: toSec(w[6]), waste: w[7] || '', value_class: (vc === 'VA' || vc === 'BVA' || vc === 'NVA' ? vc : 'VA') as AiRow['value_class'],
      prep: w[9] || '', note: w.slice(10).join(' | ') })
  }
  if (!rows.length) throw new Error('요소작업 줄을 찾지 못했어요 — "회차|WP|WP이름|순번|요소작업|시작초|완료초|…" 형식인지 확인해 주세요')
  return tidy({ cycles: [], rows, summary, difficulty })
}
