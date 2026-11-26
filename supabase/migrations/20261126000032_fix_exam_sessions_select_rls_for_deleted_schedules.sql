-- 20261126000032_fix_exam_sessions_select_rls_for_deleted_schedules.sql
-- Memperbaiki RLS policy SELECT pada public.exam_sessions agar riwayat pengerjaan tetap tampil
-- bagi Admin dan Guru pengampu meskipun jadwal ujian (schedule_id -> NULL) atau akun siswa (student_id -> NULL) sudah dihapus.

-- 1. Pastikan snapshot class_id & subject_id terisi pada seluruh baris yang masih memiliki relasi
update public.exam_sessions es
set
  class_id = coalesce(es.class_id, st.class_id),
  student_name_snapshot = coalesce(es.student_name_snapshot, st.name),
  student_nis_snapshot = coalesce(es.student_nis_snapshot, st.nis),
  class_name_snapshot = coalesce(es.class_name_snapshot, c.name)
from public.students st
left join public.classes c on c.id = st.class_id
where es.student_id = st.id
  and (es.class_id is null or es.student_name_snapshot is null or es.class_name_snapshot is null);

update public.exam_sessions es
set
  class_id = coalesce(es.class_id, sch.class_id),
  subject_id = coalesce(es.subject_id, sch.subject_id),
  class_name_snapshot = coalesce(es.class_name_snapshot, c.name),
  subject_name_snapshot = coalesce(es.subject_name_snapshot, sub.name)
from public.exam_schedules sch
left join public.classes c on c.id = sch.class_id
left join public.subjects sub on sub.id = sch.subject_id
where es.schedule_id = sch.id
  and (es.class_id is null or es.subject_id is null or es.subject_name_snapshot is null);

-- 2. Tambahkan RLS policy SELECT yang tidak bergantung pada keberadaan schedule_id / student_id
drop policy if exists "allow_admin_and_assigned_teacher_select_exam_history" on public.exam_sessions;
create policy "allow_admin_and_assigned_teacher_select_exam_history" on public.exam_sessions
  for select to authenticated using (
    exists (
      select 1 from public.profiles
      where id = auth.uid() and role = 'admin' and is_active
    )
    or (
      exists (
        select 1 from public.profiles
        where id = auth.uid() and role = 'guru' and is_active
      )
      and exists (
        select 1 from public.teacher_assignments ta
        where ta.teacher_id = auth.uid()
          and ta.class_id = public.exam_sessions.class_id
          and ta.subject_id = public.exam_sessions.subject_id
      )
    )
    or (
      schedule_id is not null
      and public.can_view_schedule(schedule_id)
    )
  );

notify pgrst, 'reload schema';

