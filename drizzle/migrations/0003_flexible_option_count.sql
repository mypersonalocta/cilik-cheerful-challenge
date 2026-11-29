ALTER TABLE public.questions DROP CONSTRAINT IF EXISTS questions_options_check;
ALTER TABLE public.questions ADD CONSTRAINT questions_options_check CHECK (options IS NULL OR array_length(options, 1) BETWEEN 2 AND 6);
ALTER TABLE public.questions DROP CONSTRAINT IF EXISTS questions_answer_check;
ALTER TABLE public.questions ADD CONSTRAINT questions_answer_check CHECK (answer IS NULL OR (answer >= 0 AND answer < 6));