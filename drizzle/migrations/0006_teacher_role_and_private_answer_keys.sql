CREATE TYPE public.app_role AS ENUM ('admin', 'teacher');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Pengguna melihat perannya sendiri" ON public.user_roles FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

-- Existing accounts keep teacher access.
INSERT INTO public.user_roles (user_id, role) SELECT id, 'teacher' FROM auth.users ON CONFLICT DO NOTHING;

-- Results: only teachers can read or grade.
DROP POLICY IF EXISTS "Guru melihat jawaban" ON public.submissions;
DROP POLICY IF EXISTS "Guru menilai jawaban" ON public.submissions;
CREATE POLICY "Guru melihat jawaban" ON public.submissions FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'teacher'));
CREATE POLICY "Guru menilai jawaban" ON public.submissions FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'teacher'))
  WITH CHECK (public.has_role(auth.uid(), 'teacher'));

-- Questions (with answer keys): only teachers read them directly; students get them without keys through the server.
DROP POLICY IF EXISTS "Semua bisa membaca soal" ON public.questions;
REVOKE SELECT ON public.questions FROM anon;
CREATE POLICY "Guru membaca soal" ON public.questions FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'teacher'));