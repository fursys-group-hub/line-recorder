-- 불량 기록 처리 추적. 원본: src/lib/st-schema.ts 16). 여러 번 실행해도 안전.
-- 16) 불량 기록 처리 추적 (제품기술팀 검토): 상태(진행/종결/보류)·개선 일정·조치 내용·종결 시각
alter table line_records add column if not exists review_status text;
alter table line_records add column if not exists improve_due date;
alter table line_records add column if not exists review_comment text;
alter table line_records add column if not exists review_closed_at timestamptz;
