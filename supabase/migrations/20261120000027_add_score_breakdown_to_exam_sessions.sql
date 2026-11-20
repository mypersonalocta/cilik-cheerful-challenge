-- 20261120000027_add_score_breakdown_to_exam_sessions.sql
-- Menyimpan rincian nilai per jenis soal (PG, PGK/MC, Kategori, Esai) pada exam_sessions
-- agar transparan bagi siswa, guru, admin, dan tersedia pada ekspor rekap nilai Excel.

alter table public.exam_sessions
  add column if not exists score_breakdown jsonb default null;

notify pgrst, 'reload schema';

