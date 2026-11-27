// ST(표준시간) 계산 — 서버·화면 공용

/** 작업 순서를 지키면서 n명에게 나눠 가장 바쁜 사람의 시간을 최소로 하는 분할. [시작,끝) 인덱스 목록 */
export function balance(times: number[], n: number): [number, number][] {
  const m = times.length
  if (!m) return []
  n = Math.max(1, Math.min(Math.floor(n), m))
  const pre = [0]
  for (const t of times) pre.push(pre[pre.length - 1] + t)
  const S = (a: number, b: number) => pre[b] - pre[a]
  const dp = Array.from({ length: n + 1 }, () => Array(m + 1).fill(Infinity))
  const cut = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0))
  dp[0][0] = 0
  for (let k = 1; k <= n; k++)
    for (let i = 1; i <= m; i++)
      for (let j = k - 1; j < i; j++) {
        const v = Math.max(dp[k - 1][j], S(j, i))
        if (v < dp[k][i]) { dp[k][i] = v; cut[k][i] = j }
      }
  const groups: [number, number][] = []
  let i = m
  for (let k = n; k >= 1; k--) { const j = cut[k][i]; groups.unshift([j, i]); i = j }
  return groups
}

export type StElementLite = { sec: number; wp: number | null }

/** 현재 편성(crew: 작업자별 담당 WP)의 C/T. crew 없으면 1인 = 전체 합 */
export function crewCycle(els: StElementLite[], crew: number[][] | null): { ct: number; n: number } {
  const W = els.reduce((s, e) => s + e.sec, 0)
  if (!crew || !crew.length) return { ct: W, n: 1 }
  const sums = crew.map(g => els.filter(e => e.wp != null && g.includes(e.wp)).reduce((s, e) => s + e.sec, 0))
  return { ct: Math.max(...sums), n: crew.length }
}

/**
 * 투입 인원 n명일 때의 정미 C/T.
 * - 현재 편성 인원과 같으면 현재 편성 그대로
 * - 다르면 요소작업을 다시 나눈 최적 편성 기준 (지원생산·인원 변동)
 */
export function expectedCycle(els: StElementLite[], crew: number[][] | null, n: number | null): { ct: number; n: number; basis: string } {
  const cur = crewCycle(els, crew)
  if (!n || n === cur.n) return { ...cur, basis: '현재 편성' }
  const times = els.map(e => e.sec)
  const g = balance(times, n)
  const ct = Math.max(...g.map(([a, b]) => times.slice(a, b).reduce((s, t) => s + t, 0)))
  return { ct, n: g.length, basis: `${g.length}명 재편성` }
}

/** 실적 vs 표준 편차 판정 기준 (±15%) */
export const DEV_LIMIT = 0.15

export function parseVideos(v: string | null | undefined): { url: string; desc: string }[] {
  if (!v) return []
  try {
    const a = JSON.parse(v)
    return Array.isArray(a) ? a.filter((x: any) => x && x.url) : []
  } catch {
    return [{ url: v, desc: '' }]
  }
}

/**
 * 주문품·비규격 단품코드 (코드 생김새로 판별 — 2026-11-18 가공비 3.5만 단품으로 검증)
 *  CHXX·CHNX·CHXZ·CHXY·FHXZ·PAXZ·XXXX… + 날짜/번호, MCI…(26년~ 주문품), FH…(수출 비규격), XCIFF…(전시회), 영문+7자리 일련번호(CHCR1807001)
 *  표준(CH5200, CHJ5200Z, T80HLDA1KK, AT800HLDAU, DHT800HLDA, CH6800RAH …)은 해당 안 됨
 */
export const CUSTOM_CODE_PATTERN = '^(MCI|XCIFF|FH|[A-Z]*X[XYZ][0-9]|[A-Z]{2,4}X[0-9]{6}|[A-Z]{3,5}[0-9]{7}$)'
const CUSTOM_RE = new RegExp(CUSTOM_CODE_PATTERN)
export function isCustomCode(code: string, name?: string | null) {
  return CUSTOM_RE.test(String(code).toUpperCase()) || /^\s*(부품출고|자재출고)/.test(name ?? '')
}
