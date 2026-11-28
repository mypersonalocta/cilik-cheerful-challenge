-- 20261128000038_optimize_rls_initplan_and_fk_indexes.sql
-- Optimasi menyeluruh performa query dashboard staf (Admin, Guru, Pengawas) & RLS PostgreSQL:
-- 1. Tambahkan seluruh index Foreign Key yang belum ada agar JOIN, DELETE, dan filter RLS bebas Seq Scan.
-- 2. Optimalkan fungsi helper RLS menggunakan pola (select auth.uid()) agar dievaluasi sebagai InitPlan (1x per query).
-- 3. Gabungkan policy RLS yang duplikat/tumpang tindih pada exam_sessions, students, app_settings, dll.
--    serta bungkus pemanggilan fungsi peran dalam (select ...) agar tidak dievaluasi berulang ratusan kali per baris.

-- =====================================================================
-- 1. Index Foreign Key & Kolom Filter RLS yang Belum Terindeks
-- =====================================================================
create index if not exists classes_homeroom_teacher_id_idx
  on public.classes (homeroom_teacher_id);

create index if not exists questions_subject_id_idx
  on public.questions (subject_id);

create index if not exists exam_schedules_subject_id_idx
  on public.exam_schedules (subject_id);

create index if not exists exam_sessions_subject_id_idx
  on public.exam_sessions (subject_id);

create index if not exists teacher_assignments_class_subject_idx
  on public.teacher_assignments (class_id, subject_id);

create index if not exists teacher_assignments_subject_id_idx
  on public.teacher_assignments (subject_id);

create index if not exists teacher_classes_class_id_idx
  on public.teacher_classes (class_id);

-- =====================================================================
-- 2. Optimasi Fungsi Helper RLS dengan InitPlan (select auth.uid())
-- =====================================================================
create or replace function public.my_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role
  from public.profiles
  where id = (select auth.uid())
    and is_active
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select public.my_role()) = 'admin', false)
$$;

create or replace function public.is_homeroom(p_class uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.classes c
    join public.profiles p on p.id = c.homeroom_teacher_id and p.is_active
    where c.id = p_class
      and c.homeroom_teacher_id = (select auth.uid())
  )
$$;

create or replace function public.is_proctor(p_schedule uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.is_active
      and p.is_proctor = true
  )
  or exists (
    select 1
    from public.exam_proctors ep
    join public.profiles p on p.id = ep.proctor_id and p.is_active
    where ep.schedule_id = p_schedule
      and ep.proctor_id = (select auth.uid())
  )
$$;

create or replace function public.is_teacher_of_class(p_class uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.classes c
    join public.profiles p on p.id = c.homeroom_teacher_id and p.is_active
    where c.id = p_class
      and c.homeroom_teacher_id = (select auth.uid())
  )
  or exists (
    select 1
    from public.teacher_assignments ta
    join public.profiles p on p.id = ta.teacher_id and p.is_active
    where ta.class_id = p_class
      and ta.teacher_id = (select auth.uid())
  )
  or exists (
    select 1
    from public.teacher_classes tc
    join public.profiles p on p.id = tc.teacher_id and p.is_active
    where tc.class_id = p_class
      and tc.teacher_id = (select auth.uid())
  )
  or exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.is_active
      and p.role = 'guru'
      and not exists (select 1 from public.classes where homeroom_teacher_id = (select auth.uid()))
      and not exists (select 1 from public.teacher_classes where teacher_id = (select auth.uid()))
      and not exists (select 1 from public.teacher_assignments where teacher_id = (select auth.uid()))
  )
$$;

create or replace function public.can_view_schedule(p_schedule uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select public.is_admin())
      or public.is_proctor(p_schedule)
      or exists (
        select 1
        from public.exam_schedules s
        where s.id = p_schedule
          and (public.is_homeroom(s.class_id) or public.is_teacher_of_class(s.class_id))
      )
$$;

-- =====================================================================
-- 3. Rapikan & Gabungkan Policy RLS dengan Pola InitPlan (select ...)
-- =====================================================================

-- A. app_settings (sebelumnya ada 5 policy tumpang tindih)
drop policy if exists "Allow write app_settings for admin only" on public.app_settings;
drop policy if exists "allow_admin_manage_app_settings" on public.app_settings;
drop policy if exists "Allow read app_settings for all authenticated users" on public.app_settings;
drop policy if exists "Allow read app_settings for anon users" on public.app_settings;
drop policy if exists "allow_select_app_settings" on public.app_settings;
drop policy if exists "allow_admin_insert_app_settings" on public.app_settings;
drop policy if exists "allow_admin_update_app_settings" on public.app_settings;
drop policy if exists "allow_admin_delete_app_settings" on public.app_settings;

create policy "allow_select_app_settings" on public.app_settings
  for select to anon, authenticated using (true);

create policy "allow_admin_insert_app_settings" on public.app_settings
  for insert to authenticated with check ((select public.is_admin()));

create policy "allow_admin_update_app_settings" on public.app_settings
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "allow_admin_delete_app_settings" on public.app_settings
  for delete to authenticated using ((select public.is_admin()));

-- B. profiles
drop policy if exists "admin kelola staf" on public.profiles;
drop policy if exists "staf aktif melihat daftar staf" on public.profiles;
drop policy if exists "user mengupdate profil sendiri" on public.profiles;

create policy "staf aktif melihat daftar staf" on public.profiles
  for select to authenticated
  using ((select public.my_role()) is not null);

create policy "user mengupdate profil sendiri" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "admin kelola staf" on public.profiles
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- C. classes & subjects
drop policy if exists "admin kelola kelas" on public.classes;
drop policy if exists "staf melihat kelas" on public.classes;

create policy "staf melihat kelas" on public.classes
  for select to authenticated
  using ((select public.my_role()) is not null);

create policy "admin kelola kelas" on public.classes
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "admin kelola mapel" on public.subjects;
drop policy if exists "staf melihat mapel" on public.subjects;

create policy "staf melihat mapel" on public.subjects
  for select to authenticated
  using ((select public.my_role()) is not null);

create policy "admin kelola mapel" on public.subjects
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- D. teacher_assignments, teacher_classes, teacher_subjects
drop policy if exists "allow_admin_manage_teacher_assignments" on public.teacher_assignments;
create policy "allow_admin_manage_teacher_assignments" on public.teacher_assignments
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "admin kelola guru mapel" on public.teacher_classes;
drop policy if exists "allow_admin_manage_teacher_classes" on public.teacher_classes;
create policy "allow_admin_manage_teacher_classes" on public.teacher_classes
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "allow_admin_manage_teacher_subjects" on public.teacher_subjects;
create policy "allow_admin_manage_teacher_subjects" on public.teacher_subjects
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- E. exam_schedules & exam_proctors
drop policy if exists "admin kelola jadwal" on public.exam_schedules;
drop policy if exists "staf terkait melihat jadwal" on public.exam_schedules;

create policy "staf terkait melihat jadwal" on public.exam_schedules
  for select to authenticated
  using (
    (select public.is_admin())
    or public.can_view_schedule(id)
  );

create policy "admin kelola jadwal" on public.exam_schedules
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "admin kelola pengawas" on public.exam_proctors;
drop policy if exists "staf melihat penugasan pengawas" on public.exam_proctors;

create policy "staf melihat penugasan pengawas" on public.exam_proctors
  for select to authenticated
  using (
    (select public.is_admin())
    or proctor_id = (select auth.uid())
    or public.can_view_schedule(schedule_id)
  );

create policy "admin kelola pengawas" on public.exam_proctors
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- F. questions
drop policy if exists "admin & guru melihat soal" on public.questions;
drop policy if exists "admin & guru menambah soal" on public.questions;
drop policy if exists "admin & guru mengubah soal" on public.questions;
drop policy if exists "admin & guru menghapus soal" on public.questions;

create policy "admin & guru melihat soal" on public.questions
  for select to authenticated
  using ((select public.is_admin()) or public.is_teacher_of_class(class_id));

create policy "admin & guru menambah soal" on public.questions
  for insert to authenticated
  with check ((select public.is_admin()) or public.is_teacher_of_class(class_id));

create policy "admin & guru mengubah soal" on public.questions
  for update to authenticated
  using ((select public.is_admin()) or public.is_teacher_of_class(class_id))
  with check ((select public.is_admin()) or public.is_teacher_of_class(class_id));

create policy "admin & guru menghapus soal" on public.questions
  for delete to authenticated
  using ((select public.is_admin()) or public.is_teacher_of_class(class_id));

-- G. students (gabungkan 2 policy SELECT menjadi 1 policy Semi-Join InitPlan super cepat)
drop policy if exists "admin kelola siswa" on public.students;
drop policy if exists "admin, wali kelas, pengawas melihat siswa" on public.students;
drop policy if exists "allow_assigned_teachers_select_students" on public.students;
drop policy if exists "allow_staff_select_students" on public.students;

create policy "allow_staff_select_students" on public.students
  for select to authenticated
  using (
    (select public.is_admin())
    or exists (
      select 1 from public.classes c
      where c.id = public.students.class_id
        and c.homeroom_teacher_id = (select auth.uid())
    )
    or exists (
      select 1 from public.teacher_assignments ta
      where ta.teacher_id = (select auth.uid())
        and ta.class_id = public.students.class_id
    )
    or exists (
      select 1 from public.teacher_classes tc
      where tc.teacher_id = (select auth.uid())
        and tc.class_id = public.students.class_id
    )
    or (
      exists (
        select 1 from public.profiles p
        where p.id = (select auth.uid())
          and p.is_active
          and p.is_proctor = true
      )
      and exists (
        select 1 from public.exam_schedules s
        where s.class_id = public.students.class_id
      )
    )
    or exists (
      select 1
      from public.exam_schedules s
      join public.exam_proctors ep on ep.schedule_id = s.id
      where s.class_id = public.students.class_id
        and ep.proctor_id = (select auth.uid())
    )
  );

create policy "admin kelola siswa" on public.students
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- H. exam_sessions (gabungkan policy SELECT ganda & DELETE ganda menjadi masing-masing 1 policy InitPlan)
drop policy if exists "staf terkait melihat sesi" on public.exam_sessions;
drop policy if exists "allow_admin_and_assigned_teacher_select_exam_history" on public.exam_sessions;
drop policy if exists "allow_staff_select_exam_sessions" on public.exam_sessions;

create policy "allow_staff_select_exam_sessions" on public.exam_sessions
  for select to authenticated
  using (
    (select public.is_admin())
    or (
      (select public.my_role()) = 'guru'
      and exists (
        select 1
        from public.teacher_assignments ta
        where ta.teacher_id = (select auth.uid())
          and ta.class_id = public.exam_sessions.class_id
          and ta.subject_id = public.exam_sessions.subject_id
      )
    )
    or (
      public.exam_sessions.schedule_id is not null
      and public.can_view_schedule(public.exam_sessions.schedule_id)
    )
  );

drop policy if exists "admin menghapus sesi (reset ujian)" on public.exam_sessions;
drop policy if exists "allow_admin_or_assigned_teacher_delete_exam_sessions" on public.exam_sessions;

create policy "allow_admin_or_assigned_teacher_delete_exam_sessions" on public.exam_sessions
  for delete to authenticated
  using (
    (select public.is_admin())
    or (
      (select public.my_role()) = 'guru'
      and exists (
        select 1
        from public.teacher_assignments ta
        where ta.teacher_id = (select auth.uid())
          and ta.class_id = public.exam_sessions.class_id
          and ta.subject_id = public.exam_sessions.subject_id
      )
    )
  );

-- I. violations
drop policy if exists "staf terkait melihat pelanggaran" on public.violations;
create policy "staf terkait melihat pelanggaran" on public.violations
  for select to authenticated
  using (
    (select public.is_admin())
    or exists (
      select 1
      from public.exam_sessions es
      where es.id = public.violations.session_id
        and es.schedule_id is not null
        and public.can_view_schedule(es.schedule_id)
    )
  );

-- Segarkan statistik planner PostgreSQL agar query planner langsung memilih Index Scan baru
analyze;

notify pgrst, 'reload schema';

