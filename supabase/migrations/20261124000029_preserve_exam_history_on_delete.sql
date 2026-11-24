-- 20261124000029_preserve_exam_history_on_delete.sql
-- Mempertahankan riwayat ujian (exam_sessions) ketika jadwal ujian (exam_schedules) atau akun siswa (students) dihapus,
-- dengan menyimpan snapshot identitas siswa, kelas, dan mata pelajaran langsung di exam_sessions,
-- serta memberikan hak hapus eksplisit (individu / massal) kepada Admin dan Guru pengampu.

-- 1. Tambah kolom snapshot pada public.exam_sessions
alter table public.exam_sessions
  add column if not exists class_id uuid references public.classes(id) on delete set null,
  add column if not exists subject_id text references public.subjects(id) on delete set null,
  add column if not exists student_name_snapshot text,
  add column if not exists student_nis_snapshot text,
  add column if not exists class_name_snapshot text,
  add column if not exists subject_name_snapshot text;

create index if not exists exam_sessions_class_subject_finished_idx
  on public.exam_sessions (class_id, subject_id, finished_at desc);

-- 2. Backfill data snapshot untuk seluruh exam_sessions yang sudah ada (dari students + classes)
update public.exam_sessions es
set
  class_id = coalesce(es.class_id, st.class_id),
  student_name_snapshot = coalesce(es.student_name_snapshot, st.name),
  student_nis_snapshot = coalesce(es.student_nis_snapshot, st.nis),
  class_name_snapshot = coalesce(es.class_name_snapshot, c.name)
from public.students st
left join public.classes c on c.id = st.class_id
where es.student_id = st.id
  and (
    es.class_id is null
    or es.student_name_snapshot is null
    or es.student_nis_snapshot is null
    or es.class_name_snapshot is null
  );

-- Backfill snapshot jadwal & mata pelajaran (dari exam_schedules + classes + subjects)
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
  and (
    es.class_id is null
    or es.subject_id is null
    or es.class_name_snapshot is null
    or es.subject_name_snapshot is null
  );

-- 3. Trigger otomatis mengisi snapshot setiap kali exam_sessions dibuat atau diperbarui
create or replace function public.sync_exam_session_snapshots()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student_name text;
  v_student_nis text;
  v_student_class_id uuid;
  v_sched_class_id uuid;
  v_sched_subject_id text;
  v_class_name text;
  v_subject_name text;
begin
  if new.student_id is not null then
    select name, nis, class_id
      into v_student_name, v_student_nis, v_student_class_id
    from public.students
    where id = new.student_id;

    new.student_name_snapshot := coalesce(v_student_name, new.student_name_snapshot);
    new.student_nis_snapshot := coalesce(v_student_nis, new.student_nis_snapshot);
  end if;

  if new.schedule_id is not null then
    select class_id, subject_id
      into v_sched_class_id, v_sched_subject_id
    from public.exam_schedules
    where id = new.schedule_id;
  end if;

  new.class_id := coalesce(v_student_class_id, v_sched_class_id, new.class_id);
  new.subject_id := coalesce(v_sched_subject_id, new.subject_id);

  if new.class_id is not null and new.class_name_snapshot is null then
    select name into v_class_name from public.classes where id = new.class_id;
    new.class_name_snapshot := coalesce(v_class_name, new.class_name_snapshot);
  end if;

  if new.subject_id is not null and new.subject_name_snapshot is null then
    select name into v_subject_name from public.subjects where id = new.subject_id;
    new.subject_name_snapshot := coalesce(v_subject_name, new.subject_name_snapshot);
  end if;

  return new;
end $$;

drop trigger if exists trg_sync_exam_session_snapshots on public.exam_sessions;
create trigger trg_sync_exam_session_snapshots
  before insert or update on public.exam_sessions
  for each row
  execute function public.sync_exam_session_snapshots();

-- 4. Ubah schedule_id & student_id pada exam_sessions menjadi nullable dengan ON DELETE SET NULL
--    sehingga menghapus jadwal atau akun siswa TIDAK lagi menghapus riwayat ujian.
alter table public.exam_sessions
  alter column schedule_id drop not null,
  alter column student_id drop not null;

do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
    where c.conrelid = 'public.exam_sessions'::regclass
      and c.contype = 'f'
      and a.attname in ('schedule_id', 'student_id')
  loop
    execute format('alter table public.exam_sessions drop constraint if exists %I', v_con.conname);
  end loop;
end $$;

alter table public.exam_sessions
  add constraint exam_sessions_schedule_id_fkey
    foreign key (schedule_id) references public.exam_schedules(id) on delete set null,
  add constraint exam_sessions_student_id_fkey
    foreign key (student_id) references public.students(id) on delete set null;

-- 5. Policy DELETE eksplisit untuk Admin & Guru pengampu (sesuai teacher_assignments)
drop policy if exists "allow_admin_or_assigned_teacher_delete_exam_sessions" on public.exam_sessions;
create policy "allow_admin_or_assigned_teacher_delete_exam_sessions" on public.exam_sessions
  for delete to authenticated using (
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
  );

grant delete on public.exam_sessions to authenticated;

notify pgrst, 'reload schema';
