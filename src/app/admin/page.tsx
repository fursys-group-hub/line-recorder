import { redirect } from 'next/navigation'

// 예전 관리자 비밀번호 화면 → 바로 대시보드 (비밀번호 없음, 허브 로그인만)
export default function AdminIndex() {
  redirect('/admin/home')
}
