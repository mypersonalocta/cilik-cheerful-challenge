ALTER TABLE public.questions ADD COLUMN room text NOT NULL DEFAULT 'A';
ALTER TABLE public.questions ADD CONSTRAINT questions_room_check CHECK (room IN ('A','B','C','D'));
CREATE INDEX IF NOT EXISTS questions_grade_room_subject_idx ON public.questions (grade, room, subject);
ALTER TABLE public.submissions ADD COLUMN room text;
ALTER TABLE public.submissions ADD CONSTRAINT submissions_room_check CHECK (room IS NULL OR room IN ('A','B','C','D'));