CREATE TABLE public.questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grade int NOT NULL CHECK (grade BETWEEN 1 AND 6),
  subject text NOT NULL CHECK (subject IN ('bindo','mtk','ppkn')),
  question text NOT NULL,
  options text[] NOT NULL CHECK (array_length(options,1) = 4),
  answer int NOT NULL CHECK (answer BETWEEN 0 AND 3),
  created_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.questions TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.questions TO authenticated;
GRANT ALL ON public.questions TO service_role;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Semua bisa membaca soal" ON public.questions FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Guru menambah soal" ON public.questions FOR INSERT TO authenticated WITH CHECK (created_by = auth.uid());
CREATE POLICY "Guru mengubah soalnya" ON public.questions FOR UPDATE TO authenticated USING (created_by = auth.uid()) WITH CHECK (created_by = auth.uid());
CREATE POLICY "Guru menghapus soalnya" ON public.questions FOR DELETE TO authenticated USING (created_by = auth.uid());
CREATE INDEX questions_grade_subject ON public.questions (grade, subject);