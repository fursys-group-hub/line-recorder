// API 허브(ERP 조회) 호출 — 서버 전용. 키는 서버 환경변수 KONG_BASE · DATA_API_KEY 에만 둔다 (브라우저·로그로 내보내지 않음)
// X-Erp-Act-As = 들어온 요청의 X-Auth-User-Id (AI Playground SSO 프록시가 넣어 줌). 없으면 보내지 않음 → 개발 키는 키 주인 권한
export type ErpResult =
  | { ok: true; rows: any[]; requestId?: string }
  | { ok: false; status: number; kind: string; message: string; rule?: string; requestId?: string }

const TIMEOUT_SEC = 60   // 명세의 조회 제한시간

export function erpReady() {
  return !!(process.env.KONG_BASE && process.env.DATA_API_KEY)
}

export async function erpQuery(queryId: string, params: Record<string, unknown>, incoming?: Request): Promise<ErpResult> {
  if (!erpReady()) return { ok: false, status: 0, kind: '설정 없음', message: '서버에 KONG_BASE · DATA_API_KEY 가 설정되지 않았어요' }
  const endUser = incoming?.headers.get('x-auth-user-id')
  let res: Response
  try {
    res = await fetch(`${process.env.KONG_BASE}/erp-query/${queryId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: process.env.DATA_API_KEY!, ...(endUser ? { 'X-Erp-Act-As': endUser } : {}) },
      body: JSON.stringify({ queryId, params }),   // page 없음: 결과 전체가 한 번에 옴
      redirect: 'manual',
      signal: AbortSignal.timeout((TIMEOUT_SEC + 5) * 1000),
      cache: 'no-store',
    })
  } catch (e: any) {
    return { ok: false, status: 0, kind: '서버 오류', message: e?.name === 'TimeoutError' ? '응답이 없어요 (시간 초과)' : '연결하지 못했어요' }
  }
  const text = await res.text()
  let j: any = null
  try { j = JSON.parse(text) } catch {}
  if (res.ok && j && Array.isArray(j.rows)) return { ok: true, rows: j.rows, requestId: j.meta?.requestId }
  if (!j) return { ok: false, status: res.status, kind: '확인 불가', message: `JSON이 아닌 응답이에요 (HTTP ${res.status})` }
  const rule: string | undefined = j.rule, msg: string = j.message ?? ''
  const fail = (kind: string, message: string) => ({ ok: false as const, status: res.status, kind, message, rule, requestId: j.requestId })
  if (res.status === 401) return fail('키 무효', 'API 키가 없거나 무효예요 — AI Hub에서 키를 확인해 주세요')
  if (res.status === 403 && !rule) return fail('이용 권한 없음', 'AI Hub에서 이 API 이용 권한이 없어요 (회수 포함)')
  if (res.status === 403 && rule === 'act-as-required') return fail('사용자 정보 없음', '사용자(EP 아이디) 헤더가 없어요')
  if (res.status === 403 && ['feature-auth', 'feature-button', 'user-not-active'].includes(rule!)) return fail('ERP 화면 권한 없음', msg || 'ERP 화면 권한이 없어요')
  if (res.status === 403 && rule?.startsWith('data-scope')) return fail('조회 범위 밖', msg || '조회 범위 밖이에요')
  if (res.status === 400) return fail('입력 오류', msg || '입력이 잘못됐어요')
  if (res.status === 504) return fail('조회 시간 초과', '조회 제한시간(60초)을 넘었어요 — 조건을 좁혀 주세요')
  if (res.status === 503 && rule === 'result-contract') return fail('선언 불일치', `운영 담당자에게 요청 ID(${j.requestId ?? '-'})와 함께 알려 주세요`)
  if (res.status >= 500) return fail('서버 오류', msg || `서버 오류 (HTTP ${res.status})`)
  return fail('확인 불가', msg || `HTTP ${res.status}`)
}
