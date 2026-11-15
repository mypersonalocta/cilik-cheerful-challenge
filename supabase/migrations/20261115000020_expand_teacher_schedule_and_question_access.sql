-- 20261115000020_expand_teacher_schedule_and_question_access.sql
-- Izinkan guru (baik guru kelas maupun guru bidang) untuk:
-- 1. Melihat jadwal ujian (exam_schedules) untuk kelas yang diampunya
-- 2. Mengunggah dan mengelola soal ujian (questions) untuk kelas yang diampunya

-- Fungsi pengecekan apakah user adalah pengajar kelas ini (wali kelas ATAU guru bidang yang ditugaskan ke kelas ini)
create or replace function public.is_teacher_of_class(p_class uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.classes c
    join public.profiles p on p.id = c.homeroom_teacher_id and p.is_active
    where c.id = p_class and c.homeroom_teacher_id = auth.uid()
  ) or exists (
    select 1 from public.teacher_classes tc
    join public.profiles p on p.id = tc.teacher_id and p.is_active
    where tc.class_id = p_class and tc.teacher_id = auth.uid()
  ) or exists (
    -- Jika guru belum memiliki penugasan spesifik di kelas/teacher_classes (misal baru dibuat), izinkan guru yang aktif
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active and p.role = 'guru'
      and not exists (select 1 from public.classes where homeroom_teacher_id = auth.uid())
      and not exists (select 1 from public.teacher_classes where teacher_id = auth.uid())
  );
$$;

-- Perbarui can_view_schedule agar mengizinkan pengajar kelas terkait
create or replace function public.can_view_schedule(p_schedule uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_admin()
      or public.is_proctor(p_schedule)
      or exists (
        select 1 from public.exam_schedules s
        where s.id = p_schedule and (public.is_homeroom(s.class_id) or public.is_teacher_of_class(s.class_id))
      );
$$;

-- Perbarui policy pada tabel questions agar guru bidang juga dapat membuat/melihat soal
drop policy if exists "admin & wali kelas melihat soal" on public.questions;
create policy "admin & guru melihat soal" on public.questions for select to authenticated
  using (public.is_admin() or public.is_teacher_of_class(class_id));

drop policy if exists "admin & wali kelas menambah soal" on public.questions;
create policy "admin & guru menambah soal" on public.questions for insert to authenticated
  with check (public.is_admin() or public.is_teacher_of_class(class_id));

drop policy if exists "admin & wali kelas mengubah soal" on public.questions;
create policy "admin & guru mengubah soal" on public.questions for update to authenticated
  using (public.is_admin() or public.is_teacher_of_class(class_id))
  with check (public.is_admin() or public.is_teacher_of_class(class_id));

drop policy if exists "admin & wali kelas menghapus soal" on public.questions;
create policy "admin & guru menghapus soal" on public.questions for delete to authenticated
  using (public.is_admin() or public.is_teacher_of_class(class_id));

