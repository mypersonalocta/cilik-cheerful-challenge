-- Inisialisasi schema PostgreSQL standalone untuk Ujian Ceria Cilik
-- Jalankan dengan: psql "$DATABASE_URL" -f db/init.sql

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.teachers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grade int NOT NULL CHECK (grade BETWEEN 1 AND 6),
  subject text NOT NULL CHECK (subject IN ('bindo','mtk','ppkn','pai','ipas','binggris','pjok','seni','bjawa')),
  kind text NOT NULL DEFAULT 'pg' CHECK (kind IN ('pg','esai')),
  question text NOT NULL,
  options text[] CHECK (options IS NULL OR array_length(options, 1) BETWEEN 2 AND 6),
  answer int CHECK (answer IS NULL OR (answer >= 0 AND answer < 6)),
  created_by uuid NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT questions_kind_fields CHECK (kind = 'esai' OR (options IS NOT NULL AND answer IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS questions_grade_subject ON public.questions (grade, subject);

CREATE TABLE IF NOT EXISTS public.submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grade int NOT NULL CHECK (grade BETWEEN 1 AND 6),
  subject text NOT NULL,
  student_name text NOT NULL CHECK (char_length(student_name) BETWEEN 1 AND 100),
  student_no text NOT NULL CHECK (char_length(student_no) BETWEEN 1 AND 50),
  mc_correct int NOT NULL DEFAULT 0,
  mc_total int NOT NULL DEFAULT 0,
  essays jsonb NOT NULL DEFAULT '[]'::jsonb,
  final_score int,
  graded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS submissions_created ON public.submissions (created_at DESC);
