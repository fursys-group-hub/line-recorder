import { redirect } from 'next/navigation'

// 앱 주소로 들어오면 관리 화면(오늘 현황)으로. 현장 불량 기록 화면은 /field
// 예전 현장 주소(/?line=…)로 들어오면 현장 화면으로 그대로 보냄
export default function Root({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const line = searchParams.line
  if (typeof line === 'string' && line) redirect(`/field?line=${encodeURIComponent(line)}`)
  redirect('/admin/home')
}
