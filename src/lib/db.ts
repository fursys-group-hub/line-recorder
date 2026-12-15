import { Pool, types } from 'pg'

// date 컬럼(계획일·개선 기한)은 'YYYY-MM-DD' 문자열 그대로 받는다.
// 기본값은 서버 시간대 자정의 Date → JSON(UTC)으로 바뀌며 하루 전 날짜로 보였음 (예: 2026-12-20 → 2026-12-19T15:00:00.000Z)
types.setTypeParser(1082, (v: string) => v)

// TLS 는 DATABASE_URL 의 sslmode 로 지정한다 (예: ?sslmode=require).
// 인증서 검증을 끄는 rejectUnauthorized:false 는 쓰지 않는다.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 3,
})

export default pool
