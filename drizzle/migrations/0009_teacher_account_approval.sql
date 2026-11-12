-- Every new account becomes a teacher request that an admin approves or rejects.
CREATE TABLE public.teacher_requests (
  user_id uuid PRIMARY KEY,
  email text,
  name text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid
);
GRANT SELECT ON public.teacher_requests TO authenticated;
GRANT ALL ON public.teacher_requests TO service_role;
ALTER TABLE public.teacher_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Pengguna melihat pengajuannya sendiri" ON public.teacher_requests FOR SELECT TO authenticated
  USING (user_id = auth.uid());
CREATE POLICY "Admin melihat semua pengajuan" ON public.teacher_requests FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- Admins see the roles of everyone (to show who is admin).
CREATE POLICY "Admin melihat semua peran" ON public.user_roles FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- New sign-ups get a pending request.
CREATE OR REPLACE FUNCTION public.handle_new_teacher_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.teacher_requests (user_id, email, name)
  VALUES (NEW.id, NEW.email, COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name'))
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.handle_new_teacher_request() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER on_auth_user_created_teacher_request
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_teacher_request();

-- Backfill existing accounts: current teachers are approved, others wait.
INSERT INTO public.teacher_requests (user_id, email, name, status, created_at, reviewed_at)
SELECT u.id, u.email,
  COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'),
  CASE WHEN EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = u.id AND r.role = 'teacher') THEN 'approved' ELSE 'pending' END,
  u.created_at,
  CASE WHEN EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = u.id AND r.role = 'teacher') THEN now() END
FROM auth.users u
ON CONFLICT (user_id) DO NOTHING;

-- Only admins can approve/reject; approving grants the teacher role, rejecting removes it.
CREATE OR REPLACE FUNCTION public.review_teacher_request(_user_id uuid, _approve boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Hanya admin yang bisa menyetujui akun guru.' USING ERRCODE = '42501';
  END IF;
  IF _user_id = auth.uid() AND NOT _approve THEN
    RAISE EXCEPTION 'Admin tidak bisa menolak akunnya sendiri.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.teacher_requests
    SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END,
        reviewed_at = now(), reviewed_by = auth.uid()
    WHERE user_id = _user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pengajuan tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;
  IF _approve THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (_user_id, 'teacher') ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.user_roles WHERE user_id = _user_id AND role = 'teacher';
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.review_teacher_request(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_teacher_request(uuid, boolean) TO authenticated;

-- Only approved teachers may add or change questions.
DROP POLICY IF EXISTS "Guru menambah soal" ON public.questions;
DROP POLICY IF EXISTS "Guru mengubah soalnya" ON public.questions;
DROP POLICY IF EXISTS "Guru menghapus soalnya" ON public.questions;
CREATE POLICY "Guru menambah soal" ON public.questions FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid() AND public.has_role(auth.uid(), 'teacher'));
CREATE POLICY "Guru mengubah soalnya" ON public.questions FOR UPDATE TO authenticated
  USING (created_by = auth.uid() AND public.has_role(auth.uid(), 'teacher'))
  WITH CHECK (created_by = auth.uid() AND public.has_role(auth.uid(), 'teacher'));
CREATE POLICY "Guru menghapus soalnya" ON public.questions FOR DELETE TO authenticated
  USING (created_by = auth.uid() AND public.has_role(auth.uid(), 'teacher'));