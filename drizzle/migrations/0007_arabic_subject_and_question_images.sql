ALTER TABLE public.questions DROP CONSTRAINT IF EXISTS questions_subject_check;
ALTER TABLE public.questions ADD CONSTRAINT questions_subject_check CHECK (subject IN ('bindo','mtk','ppkn','pai','ipas','binggris','pjok','seni','bjawa','barab'));
ALTER TABLE public.questions ADD COLUMN IF NOT EXISTS image_url text;
ALTER TABLE public.questions ADD COLUMN IF NOT EXISTS option_images text[];
ALTER TABLE public.questions ADD CONSTRAINT questions_option_images_len CHECK (option_images IS NULL OR options IS NULL OR cardinality(option_images) = cardinality(options));