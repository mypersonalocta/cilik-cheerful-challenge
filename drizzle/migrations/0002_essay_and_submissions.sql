ALTER TABLE public.questions ADD COLUMN kind text NOT NULL DEFAULT 'pg' CHECK (kind IN ('pg','esai'));
ALTER TABLE public.questions ALTER COLUMN options DROP NOT NULL;
ALTER TABLE public.questions ALTER COLUMN answer DROP NOT NULL;
ALTER TABLE public.questions ADD CONSTRAINT questions_kind_fields CHECK (kind = 'esai' OR (options IS NOT NULL AND answer IS NOT NULL));

CREATE TABLE public.submissions (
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
GRANT INSERT ON public.submissions TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.submissions TO authenticated;
GRANT ALL ON public.submissions TO service_role;
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Murid mengirim jawaban" ON public.submissions FOR INSERT TO anon, authenticated WITH CHECK (graded_at IS NULL);
CREATE POLICY "Guru melihat jawaban" ON public.submissions FOR SELECT TO authenticated USING (true);
CREATE POLICY "Guru menilai jawaban" ON public.submissions FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE INDEX submissions_created ON public.submissions (created_at DESC);