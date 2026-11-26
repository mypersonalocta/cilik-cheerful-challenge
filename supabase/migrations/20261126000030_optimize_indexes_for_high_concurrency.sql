-- 20261126000030_optimize_indexes_for_high_concurrency.sql
-- Optimasi index database untuk mendukung 500+ pengguna bersamaan saat login serentak & ujian berlangsung.

-- 1. Index case-insensitive pada students.nis agar pencarian NIS dari keyboard HP tetap instan (Index Scan)
create index if not exists students_lower_nis_idx
  on public.students (lower(nis));

-- 2. Partial composite index untuk pengecekan rate-limit login siswa (failed attempts 5 menit terakhir)
create index if not exists student_login_attempts_nis_failed_time_idx
  on public.student_login_attempts (nis, created_at desc)
  where success = false;

create index if not exists student_login_attempts_lower_nis_failed_time_idx
  on public.student_login_attempts (lower(nis), created_at desc)
  where success = false;

-- 3. Index lookup secret_hash untuk validasi cookie sesi siswa di setiap request
create index if not exists exam_session_secrets_secret_hash_idx
  on public.exam_session_secrets (secret_hash);

-- 4. Index composite pada exam_sessions untuk monitoring dashboard pengawas (schedule_id + status)
create index if not exists exam_sessions_schedule_status_idx
  on public.exam_sessions (schedule_id, status);
