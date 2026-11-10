ALTER TABLE public.questions ADD COLUMN answers int[];
ALTER TABLE public.questions DROP CONSTRAINT IF EXISTS questions_kind_check;
ALTER TABLE public.questions ADD CONSTRAINT questions_kind_check CHECK (kind IN ('pg','mcma','esai'));
ALTER TABLE public.questions DROP CONSTRAINT IF EXISTS questions_kind_fields;
ALTER TABLE public.questions ADD CONSTRAINT questions_kind_fields CHECK (
  kind = 'esai'
  OR (kind = 'pg' AND options IS NOT NULL AND answer IS NOT NULL)
  OR (kind = 'mcma' AND options IS NOT NULL AND cardinality(answers) >= 1)
);
ALTER TABLE public.questions ADD CONSTRAINT questions_answers_check CHECK (answers IS NULL OR answers <@ ARRAY[0,1,2,3,4,5]);
COMMENT ON COLUMN public.questions.answers IS 'Correct option indexes for kind = mcma (multiple correct answers).';