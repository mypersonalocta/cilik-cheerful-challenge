-- 20261126000033_allow_assigned_teachers_select_students.sql
-- Mengizinkan Guru (Guru Bidang maupun Guru Kelas) yang dipetakan di teacher_assignments / teacher_classes
-- untuk membaca data siswa (public.students) pada kelas yang diampu agar Rekap & Riwayat Nilai tampil lengkap.

drop policy if exists "allow_assigned_teachers_select_students" on public.students;
create policy "allow_assigned_teachers_select_students" on public.students
  for select to authenticated using (
    exists (
      select 1 from public.teacher_assignments ta
      where ta.teacher_id = auth.uid()
        and ta.class_id = public.students.class_id
    )
    or exists (
      select 1 from public.teacher_classes tc
      where tc.teacher_id = auth.uid()
        and tc.class_id = public.students.class_id
    )
  );

notify pgrst, 'reload schema';

