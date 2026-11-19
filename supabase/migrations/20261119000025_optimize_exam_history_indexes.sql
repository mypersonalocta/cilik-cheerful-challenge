-- 20261119000025_optimize_exam_history_indexes.sql
-- Indeks komposit untuk mengoptimalkan query riwayat & rekap ujian di sisi Admin, Guru, dan Murid

create index if not exists exam_sessions_status_finished_idx
  on public.exam_sessions (status, finished_at desc);

create index if not exists exam_sessions_schedule_status_idx
  on public.exam_sessions (schedule_id, status);

create index if not exists exam_sessions_student_schedule_idx
  on public.exam_sessions (student_id, schedule_id);

create index if not exists exam_schedules_class_subject_starts_idx
  on public.exam_schedules (class_id, subject_id, starts_at desc);

create index if not exists questions_created_by_class_subject_idx
  on public.questions (created_by, class_id, subject_id);

create index if not exists questions_class_subject_idx
  on public.questions (class_id, subject_id);

