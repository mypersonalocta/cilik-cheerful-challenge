-- =====================================================================
-- Ujian Ceria Cilik — skema awal
-- Jalankan lewat: Supabase Dashboard > SQL Editor, atau `supabase db push`
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 1. Tabel
-- ---------------------------------------------------------------------

-- Akun staf (admin / guru / pegawai). Siswa TIDAK punya akun Auth.
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null unique,
  full_name   text not null check (char_length(full_name) between 1 and 120),
  role        text not null default 'guru' check (role in ('admin', 'guru', 'pegawai')),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.classes (
  id                  uuid primary key default gen_random_uuid(),
  grade               int  not null check (grade between 1 and 6),
  section             text not null check (section ~ '^[A-Z]$'),
  name                text not null unique,                 -- contoh: "IV A"
  homeroom_name       text,                                 -- nama wali kelas (info)
  homeroom_teacher_id uuid references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now(),
  unique (grade, section)
);

create table public.subjects (
  id         text primary key check (id ~ '^[a-z0-9_]+$'),
  name       text not null,
  sort_order int  not null default 0
);

create table public.students (
  id         uuid primary key default gen_random_uuid(),
  nis        text not null unique check (nis ~ '^[0-9A-Za-z.\-]{3,30}$'),
  name       text not null check (char_length(name) between 1 and 120),
  class_id   uuid not null references public.classes (id) on delete restrict,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);
create index students_class on public.students (class_id);

create table public.questions (
  id          uuid primary key default gen_random_uuid(),
  class_id    uuid not null references public.classes (id) on delete cascade,
  subject_id  text not null references public.subjects (id) on delete restrict,
  kind        text not null default 'pg' check (kind in ('pg', 'esai')),
  question    text not null check (char_length(question) between 1 and 5000),
  options     text[],
  answer      int,
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  constraint questions_kind_fields check (
    (kind = 'esai' and options is null and answer is null)
    or (kind = 'pg' and array_length(options, 1) between 2 and 6
        and answer >= 0 and answer < array_length(options, 1))
  )
);
create index questions_class_subject on public.questions (class_id, subject_id, created_at);

-- Satu jadwal = satu sesi ujian untuk satu kelas & mapel. Token akses per sesi.
create table public.exam_schedules (
  id               uuid primary key default gen_random_uuid(),
  class_id         uuid not null references public.classes (id) on delete cascade,
  subject_id       text not null references public.subjects (id) on delete restrict,
  starts_at        timestamptz not null,
  ends_at          timestamptz not null,
  duration_minutes int  not null check (duration_minutes between 5 and 300),
  room             text,
  access_token     text not null default '',
  token_rotated_at timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index exam_schedules_class_time on public.exam_schedules (class_id, starts_at, ends_at);

-- Pengawas boleh siapa saja yang punya akun (guru / pegawai / admin).
create table public.exam_proctors (
  schedule_id uuid not null references public.exam_schedules (id) on delete cascade,
  proctor_id  uuid not null references public.profiles (id) on delete cascade,
  primary key (schedule_id, proctor_id)
);
create index exam_proctors_proctor on public.exam_proctors (proctor_id);

create table public.exam_sessions (
  id              uuid primary key default gen_random_uuid(),
  schedule_id     uuid not null references public.exam_schedules (id) on delete cascade,
  student_id      uuid not null references public.students (id) on delete cascade,
  status          text not null default 'active' check (status in ('active', 'locked', 'finished')),
  question_ids    uuid[] not null default '{}',
  answers         jsonb not null default '{}'::jsonb,   -- { "<question_id>": 2 | "teks esai" }
  unlock_code     text,                                  -- token buka kunci per siswa
  violation_count int  not null default 0,
  started_at      timestamptz not null default now(),
  deadline_at     timestamptz not null,
  last_seen_at    timestamptz not null default now(),
  finished_at     timestamptz,
  mc_correct      int,
  mc_total        int,
  essay_scores    jsonb not null default '{}'::jsonb,   -- { "<question_id>": 0..100 }
  final_score     int,
  graded_at       timestamptz,
  unique (schedule_id, student_id)
);
create index exam_sessions_schedule on public.exam_sessions (schedule_id);

-- Rahasia sesi siswa (cookie). Tidak pernah bisa dibaca dari browser.
create table public.exam_session_secrets (
  session_id  uuid primary key references public.exam_sessions (id) on delete cascade,
  secret_hash text not null
);

create table public.violations (
  id         bigint generated always as identity primary key,
  session_id uuid not null references public.exam_sessions (id) on delete cascade,
  kind       text not null check (char_length(kind) <= 40),
  created_at timestamptz not null default now()
);
create index violations_session on public.violations (session_id);

-- Pembatasan percobaan login siswa (anti tebak token).
create table public.student_login_attempts (
  id         bigint generated always as identity primary key,
  nis        text not null,
  ip         text,
  success    boolean not null,
  created_at timestamptz not null default now()
);
create index student_login_attempts_nis on public.student_login_attempts (nis, created_at desc);

-- ---------------------------------------------------------------------
-- 2. Fungsi bantu (SECURITY DEFINER, search_path kosong)
-- ---------------------------------------------------------------------

create or replace function public.random_token(len int default 6)
returns text language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- tanpa O/0/I/1
  result text := '';
  bytes bytea := extensions.gen_random_bytes(len);
begin
  for i in 0 .. len - 1 loop
    result := result || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
  end loop;
  return result;
end $$;

create or replace function public.my_role()
returns text language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid() and is_active
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.my_role() = 'admin', false)
$$;

create or replace function public.is_homeroom(p_class uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.classes c
    join public.profiles p on p.id = c.homeroom_teacher_id and p.is_active
    where c.id = p_class and c.homeroom_teacher_id = auth.uid()
  )
$$;

create or replace function public.is_proctor(p_schedule uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.exam_proctors ep
    join public.profiles p on p.id = ep.proctor_id and p.is_active
    where ep.schedule_id = p_schedule and ep.proctor_id = auth.uid()
  )
$$;

create or replace function public.can_view_schedule(p_schedule uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_admin()
      or public.is_proctor(p_schedule)
      or exists (select 1 from public.exam_schedules s where s.id = p_schedule and public.is_homeroom(s.class_id))
$$;

-- Token akses awal sesi diisi otomatis
create or replace function public.exam_schedules_set_token()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.access_token is null or new.access_token = '' then
    new.access_token := public.random_token(6);
    new.token_rotated_at := now();
  end if;
  return new;
end $$;
create trigger exam_schedules_set_token before insert on public.exam_schedules
  for each row execute function public.exam_schedules_set_token();

-- Wali kelas otomatis menjadi pengawas default (bisa diganti admin)
create or replace function public.exam_schedules_default_proctor()
returns trigger language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  select homeroom_teacher_id into t from public.classes where id = new.class_id;
  if t is not null then
    insert into public.exam_proctors (schedule_id, proctor_id) values (new.id, t) on conflict do nothing;
  end if;
  return new;
end $$;
create trigger exam_schedules_default_proctor after insert on public.exam_schedules
  for each row execute function public.exam_schedules_default_proctor();

-- ---------------------------------------------------------------------
-- 3. RPC untuk staf
-- ---------------------------------------------------------------------

-- Pengawas/admin: ganti token akses sesi
create or replace function public.rotate_access_token(p_schedule uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  if not (public.is_admin() or public.is_proctor(p_schedule)) then
    raise exception 'Tidak diizinkan' using errcode = '42501';
  end if;
  t := public.random_token(6);
  update public.exam_schedules set access_token = t, token_rotated_at = now() where id = p_schedule;
  return t;
end $$;

-- Pengawas/admin: buka kunci siswa langsung (tanpa siswa mengetik token)
create or replace function public.proctor_unlock(p_session uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s uuid;
begin
  select schedule_id into s from public.exam_sessions where id = p_session;
  if s is null or not (public.is_admin() or public.is_proctor(s)) then
    raise exception 'Tidak diizinkan' using errcode = '42501';
  end if;
  update public.exam_sessions set status = 'active', unlock_code = null
   where id = p_session and status = 'locked';
end $$;

-- Pengawas/admin: buat ulang token buka kunci untuk siswa yang terkunci
create or replace function public.regenerate_unlock_code(p_session uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare s uuid; t text;
begin
  select schedule_id into s from public.exam_sessions where id = p_session;
  if s is null or not (public.is_admin() or public.is_proctor(s)) then
    raise exception 'Tidak diizinkan' using errcode = '42501';
  end if;
  t := public.random_token(6);
  update public.exam_sessions set unlock_code = t where id = p_session and status = 'locked';
  return t;
end $$;

-- Wali kelas/admin: nilai esai -> hitung nilai akhir (rata-rata semua soal)
create or replace function public.grade_session(p_session uuid, p_scores jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare
  sess public.exam_sessions;
  cls uuid;
  essay_total numeric := 0;
  essay_n int := 0;
  k text; v numeric;
  result int;
begin
  select * into sess from public.exam_sessions where id = p_session;
  if sess.id is null then raise exception 'Sesi tidak ditemukan'; end if;
  select class_id into cls from public.exam_schedules where id = sess.schedule_id;
  if not (public.is_admin() or public.is_homeroom(cls)) then
    raise exception 'Tidak diizinkan' using errcode = '42501';
  end if;
  if sess.status <> 'finished' then raise exception 'Ujian belum selesai'; end if;

  for k, v in select key, value::numeric from jsonb_each_text(p_scores) loop
    if v < 0 or v > 100 then raise exception 'Nilai harus 0-100'; end if;
    essay_total := essay_total + v;
    essay_n := essay_n + 1;
  end loop;

  if coalesce(sess.mc_total, 0) + essay_n = 0 then
    result := 0;
  else
    result := round((coalesce(sess.mc_correct, 0) * 100 + essay_total) / (coalesce(sess.mc_total, 0) + essay_n));
  end if;

  update public.exam_sessions
     set essay_scores = p_scores, final_score = result, graded_at = now()
   where id = p_session;
  return result;
end $$;

-- ---------------------------------------------------------------------
-- 4. Row Level Security
-- ---------------------------------------------------------------------

alter table public.profiles               enable row level security;
alter table public.classes                enable row level security;
alter table public.subjects               enable row level security;
alter table public.students               enable row level security;
alter table public.questions              enable row level security;
alter table public.exam_schedules         enable row level security;
alter table public.exam_proctors          enable row level security;
alter table public.exam_sessions          enable row level security;
alter table public.exam_session_secrets   enable row level security;
alter table public.violations             enable row level security;
alter table public.student_login_attempts enable row level security;

-- anon (pengunjung tanpa login) tidak boleh menyentuh tabel apa pun.
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from anon, authenticated, public;

grant select, insert, update, delete on
  public.profiles, public.classes, public.subjects, public.students, public.questions,
  public.exam_schedules, public.exam_proctors
  to authenticated;
grant select, delete on public.exam_sessions to authenticated;
grant select on public.violations to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on function
  public.my_role(), public.is_admin(), public.is_homeroom(uuid), public.is_proctor(uuid),
  public.can_view_schedule(uuid), public.rotate_access_token(uuid), public.proctor_unlock(uuid),
  public.regenerate_unlock_code(uuid), public.grade_session(uuid, jsonb)
  to authenticated;
-- exam_session_secrets & student_login_attempts: hanya service_role (server).

-- profiles
create policy "staf aktif melihat daftar staf" on public.profiles for select to authenticated
  using (public.my_role() is not null);
create policy "admin kelola staf" on public.profiles for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- classes & subjects
create policy "staf melihat kelas" on public.classes for select to authenticated
  using (public.my_role() is not null);
create policy "admin kelola kelas" on public.classes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "staf melihat mapel" on public.subjects for select to authenticated
  using (public.my_role() is not null);
create policy "admin kelola mapel" on public.subjects for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- students
create policy "admin, wali kelas, pengawas melihat siswa" on public.students for select to authenticated
  using (
    public.is_admin() or public.is_homeroom(class_id)
    or exists (select 1 from public.exam_schedules s where s.class_id = students.class_id and public.is_proctor(s.id))
  );
create policy "admin kelola siswa" on public.students for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- questions: wali kelas mengunggah semua mapel untuk kelasnya
create policy "admin & wali kelas melihat soal" on public.questions for select to authenticated
  using (public.is_admin() or public.is_homeroom(class_id));
create policy "admin & wali kelas menambah soal" on public.questions for insert to authenticated
  with check (public.is_admin() or public.is_homeroom(class_id));
create policy "admin & wali kelas mengubah soal" on public.questions for update to authenticated
  using (public.is_admin() or public.is_homeroom(class_id))
  with check (public.is_admin() or public.is_homeroom(class_id));
create policy "admin & wali kelas menghapus soal" on public.questions for delete to authenticated
  using (public.is_admin() or public.is_homeroom(class_id));

-- exam_schedules
create policy "staf terkait melihat jadwal" on public.exam_schedules for select to authenticated
  using (public.can_view_schedule(id));
create policy "admin kelola jadwal" on public.exam_schedules for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- exam_proctors
create policy "staf melihat penugasan pengawas" on public.exam_proctors for select to authenticated
  using (public.is_admin() or proctor_id = auth.uid() or public.can_view_schedule(schedule_id));
create policy "admin kelola pengawas" on public.exam_proctors for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- exam_sessions: hanya baca untuk staf; perubahan lewat RPC / server
create policy "staf terkait melihat sesi" on public.exam_sessions for select to authenticated
  using (public.can_view_schedule(schedule_id));
create policy "admin menghapus sesi (reset ujian)" on public.exam_sessions for delete to authenticated
  using (public.is_admin());

-- violations
create policy "staf terkait melihat pelanggaran" on public.violations for select to authenticated
  using (exists (select 1 from public.exam_sessions es where es.id = session_id and public.can_view_schedule(es.schedule_id)));
