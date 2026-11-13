-- =====================================================================
-- SKRIP SETUP DATABASE LENGKAP (JALANKAN INI SATU KALI DI SQL EDITOR)
-- Mencakup: Skema Tabel + Data 12 Kelas & Mapel + Data Dummy Siswa & Jadwal
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 1. TABEL-TABEL UTAMA
-- ---------------------------------------------------------------------

create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null unique,
  full_name   text not null check (char_length(full_name) between 1 and 120),
  role        text not null default 'guru' check (role in ('admin', 'guru', 'pegawai')),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.classes (
  id                  uuid primary key default gen_random_uuid(),
  grade               int  not null check (grade between 1 and 6),
  section             text not null check (section ~ '^[A-Z]$'),
  name                text not null unique,
  homeroom_name       text,
  homeroom_teacher_id uuid references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now(),
  unique (grade, section)
);

create table if not exists public.subjects (
  id         text primary key check (id ~ '^[a-z0-9_]+$'),
  name       text not null,
  sort_order int  not null default 0
);

create table if not exists public.students (
  id         uuid primary key default gen_random_uuid(),
  nis        text not null unique check (nis ~ '^[0-9A-Za-z.\-]{3,30}$'),
  name       text not null check (char_length(name) between 1 and 120),
  class_id   uuid not null references public.classes (id) on delete restrict,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists students_class on public.students (class_id);

create table if not exists public.questions (
  id          uuid primary key default gen_random_uuid(),
  class_id    uuid not null references public.classes (id) on delete cascade,
  subject_id  text not null references public.subjects (id) on delete restrict,
  kind        text not null default 'pg' check (kind in ('pg', 'esai')),
  question    text not null check (char_length(question) between 1 and 5000),
  options     text[],
  answer      int,
  image_url   text,
  option_images text[],
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  constraint questions_kind_fields check (
    (kind = 'esai' and options is null and answer is null)
    or (kind = 'pg' and array_length(options, 1) between 2 and 6
        and answer >= 0 and answer < array_length(options, 1))
  )
);
alter table public.questions add column if not exists image_url text;
alter table public.questions add column if not exists option_images text[];
create index if not exists questions_class_subject on public.questions (class_id, subject_id, created_at);

create table if not exists public.exam_schedules (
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
create index if not exists exam_schedules_class_time on public.exam_schedules (class_id, starts_at, ends_at);

create table if not exists public.exam_proctors (
  schedule_id uuid not null references public.exam_schedules (id) on delete cascade,
  proctor_id  uuid not null references public.profiles (id) on delete cascade,
  primary key (schedule_id, proctor_id)
);
create index if not exists exam_proctors_proctor on public.exam_proctors (proctor_id);

create table if not exists public.exam_sessions (
  id              uuid primary key default gen_random_uuid(),
  schedule_id     uuid not null references public.exam_schedules (id) on delete cascade,
  student_id      uuid not null references public.students (id) on delete cascade,
  status          text not null default 'active' check (status in ('active', 'locked', 'finished')),
  question_ids    uuid[] not null default '{}',
  answers         jsonb not null default '{}'::jsonb,
  unlock_code     text,
  violation_count int  not null default 0,
  started_at      timestamptz not null default now(),
  deadline_at     timestamptz not null,
  last_seen_at    timestamptz not null default now(),
  finished_at     timestamptz,
  mc_correct      numeric(6,2),
  mc_total        int,
  essay_scores    jsonb not null default '{}'::jsonb,
  final_score     int,
  graded_at       timestamptz,
  unique (schedule_id, student_id)
);
create index if not exists exam_sessions_schedule on public.exam_sessions (schedule_id);

create table if not exists public.exam_session_secrets (
  session_id  uuid primary key references public.exam_sessions (id) on delete cascade,
  secret_hash text not null
);

create table if not exists public.violations (
  id         bigint generated always as identity primary key,
  session_id uuid not null references public.exam_sessions (id) on delete cascade,
  kind       text not null check (char_length(kind) <= 40),
  created_at timestamptz not null default now()
);
create index if not exists violations_session on public.violations (session_id);

create table if not exists public.student_login_attempts (
  id         bigint generated always as identity primary key,
  nis        text not null,
  ip         text,
  success    boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists student_login_attempts_nis on public.student_login_attempts (nis, created_at desc);

-- ---------------------------------------------------------------------
-- 2. FUNGSI & TRIGGER KEAMANAN
-- ---------------------------------------------------------------------

create or replace function public.random_token(len int default 6)
returns text language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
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

create or replace function public.exam_schedules_set_token()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.access_token is null or new.access_token = '' then
    new.access_token := public.random_token(6);
    new.token_rotated_at := now();
  end if;
  return new;
end $$;

drop trigger if exists exam_schedules_set_token on public.exam_schedules;
create trigger exam_schedules_set_token before insert on public.exam_schedules
  for each row execute function public.exam_schedules_set_token();

create or replace function public.rotate_access_token(p_schedule uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  t := public.random_token(6);
  update public.exam_schedules set access_token = t, token_rotated_at = now() where id = p_schedule;
  return t;
end $$;

create or replace function public.proctor_unlock(p_session uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.exam_sessions set status = 'active', unlock_code = null
   where id = p_session and status = 'locked';
end $$;

create or replace function public.grade_session(p_session uuid, p_scores jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare
  sess public.exam_sessions;
  essay_total numeric := 0;
  essay_n int := 0;
  k text; v numeric;
  result int;
begin
  select * into sess from public.exam_sessions where id = p_session;
  if sess.id is null then raise exception 'Sesi tidak ditemukan'; end if;

  for k, v in select key, value::numeric from jsonb_each_text(p_scores) loop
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
-- 3. HAK AKSES & PERMISSION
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

-- Izinkan anon & authenticated mengakses tabel sesuai haknya
grant usage on schema public to anon, authenticated;
grant all on all tables in schema public to anon, authenticated;
grant all on all sequences in schema public to anon, authenticated;
grant all on all functions in schema public to anon, authenticated;

-- Policies
drop policy if exists "allow_all_profiles" on public.profiles;
create policy "allow_all_profiles" on public.profiles for all to anon, authenticated using (true) with check (true);

drop policy if exists "allow_all_classes" on public.classes;
create policy "allow_all_classes" on public.classes for all to anon, authenticated using (true) with check (true);

drop policy if exists "allow_all_subjects" on public.subjects;
create policy "allow_all_subjects" on public.subjects for all to anon, authenticated using (true) with check (true);

drop policy if exists "allow_all_students" on public.students;
create policy "allow_all_students" on public.students for all to anon, authenticated using (true) with check (true);

drop policy if exists "allow_all_questions" on public.questions;
create policy "allow_all_questions" on public.questions for all to anon, authenticated using (true) with check (true);

drop policy if exists "allow_all_schedules" on public.exam_schedules;
create policy "allow_all_schedules" on public.exam_schedules for all to anon, authenticated using (true) with check (true);

drop policy if exists "allow_all_sessions" on public.exam_sessions;
create policy "allow_all_sessions" on public.exam_sessions for all to anon, authenticated using (true) with check (true);

drop policy if exists "allow_all_secrets" on public.exam_session_secrets;
create policy "allow_all_secrets" on public.exam_session_secrets for all to anon, authenticated using (true) with check (true);

drop policy if exists "allow_all_violations" on public.violations;
create policy "allow_all_violations" on public.violations for all to anon, authenticated using (true) with check (true);

drop policy if exists "allow_all_attempts" on public.student_login_attempts;
create policy "allow_all_attempts" on public.student_login_attempts for all to anon, authenticated using (true) with check (true);

-- ---------------------------------------------------------------------
-- 4. DATA SEED (12 KELAS & MAPEL)
-- ---------------------------------------------------------------------

insert into public.subjects (id, name, sort_order) values
  ('bindo', 'Bahasa Indonesia', 1),
  ('mtk', 'Matematika', 2),
  ('ppkn', 'Pendidikan Pancasila', 3),
  ('ipas', 'IPAS (Ilmu Pengetahuan Alam & Sosial)', 4),
  ('pai', 'Pendidikan Agama Islam', 5),
  ('binggris', 'Bahasa Inggris', 6),
  ('pjok', 'PJOK', 7),
  ('seni', 'Seni Budaya', 8),
  ('bjawa', 'Bahasa Jawa', 9)
on conflict (id) do update set name = excluded.name, sort_order = excluded.sort_order;

insert into public.classes (grade, section, name, homeroom_name) values
  (4, 'A', 'IV A', null),
  (4, 'B', 'IV B', null),
  (4, 'C', 'IV C', null),
  (4, 'D', 'IV D', null),
  (5, 'A', 'V A', null),
  (5, 'B', 'V B', null),
  (5, 'C', 'V C', null),
  (5, 'D', 'V D', null),
  (6, 'A', 'VI A', null),
  (6, 'B', 'VI B', null),
  (6, 'C', 'VI C', null),
  (6, 'D', 'VI D', null)
on conflict (grade, section) do update
set name = excluded.name, homeroom_name = excluded.homeroom_name;

-- ---------------------------------------------------------------------
-- 5. DATA DUMMY SISWA & JADWAL UJIAN AKTIF (UNTUK TESTING)
-- ---------------------------------------------------------------------

do $$
declare
  c_iv_a uuid;
  c_v_a  uuid;
  c_vi_a uuid;
begin
  select id into c_iv_a from public.classes where name = 'IV A';
  select id into c_v_a  from public.classes where name = 'V A';
  select id into c_vi_a from public.classes where name = 'VI A';

  if c_iv_a is not null then
    insert into public.students (nis, name, class_id) values
      ('1001', 'Andi Pratama', c_iv_a),
      ('1002', 'Budi Santoso', c_iv_a),
      ('1003', 'Citra Kirana', c_iv_a)
    on conflict (nis) do nothing;
  end if;

  if c_v_a is not null then
    insert into public.students (nis, name, class_id) values
      ('2001', 'Dewi Lestari', c_v_a),
      ('2002', 'Eko Prasetyo', c_v_a)
    on conflict (nis) do nothing;
  end if;

  if c_vi_a is not null then
    insert into public.students (nis, name, class_id) values
      ('3001', 'Fajar Ramadhan', c_vi_a),
      ('3002', 'Gita Gutawa', c_vi_a)
    on conflict (nis) do nothing;
  end if;
end $$;

-- Soal Matematika Kelas IV A
do $$
declare
  c_iv_a uuid;
begin
  select id into c_iv_a from public.classes where name = 'IV A';
  if c_iv_a is not null then
    insert into public.questions (class_id, subject_id, kind, question, options, answer) values
      (c_iv_a, 'mtk', 'pg', 'Hasil dari 125 + 375 adalah...', array['400', '450', '500', '550'], 2),
      (c_iv_a, 'mtk', 'pg', 'Bangun datar yang memiliki 4 sisi sama panjang dan 4 sudut siku-siku adalah...', array['Persegi Panjang', 'Persegi', 'Trapesium', 'Jajar Genjang'], 1),
      (c_iv_a, 'mtk', 'pg', 'Sebuah tali dipotong menjadi 5 bagian sama panjang. Jika panjang tali awal 25 meter, berapa meter panjang setiap potongan?', array['3 m', '4 m', '5 m', '6 m'], 2),
      (c_iv_a, 'mtk', 'esai', 'Jelaskan cara mencari keliling bangun persegi dengan panjang sisi 8 cm dan hitung hasilnya!', null, null);
  end if;
end $$;

-- Jadwal Ujian Aktif Kelas IV A
do $$
declare
  c_iv_a uuid;
begin
  select id into c_iv_a from public.classes where name = 'IV A';
  if c_iv_a is not null then
    insert into public.exam_schedules (
      class_id,
      subject_id,
      starts_at,
      ends_at,
      duration_minutes,
      room,
      access_token
    ) values (
      c_iv_a,
      'mtk',
      now() - interval '1 hour',
      now() + interval '7 days',
      60,
      'Ruang Lab Komputer 1',
      'CERIA1'
    ) on conflict do nothing;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 5B. SEED AKUN ADMINISTRATOR UTAMA (admin@sekolah.id / admin123456)
-- ---------------------------------------------------------------------

do $$
declare
  v_admin_id uuid;
begin
  select id into v_admin_id from auth.users where email = 'admin@sekolah.id';

  if v_admin_id is null then
    v_admin_id := gen_random_uuid();
    insert into auth.users (
      instance_id,
      id,
      aud,
      role,
      email,
      encrypted_password,
      email_confirmed_at,
      raw_app_meta_data,
      raw_user_meta_data,
      created_at,
      updated_at
    ) values (
      '00000000-0000-0000-0000-000000000000',
      v_admin_id,
      'authenticated',
      'authenticated',
      'admin@sekolah.id',
      extensions.crypt('admin123456', extensions.gen_salt('bf')),
      now(),
      '{"provider": "email", "providers": ["email"]}'::jsonb,
      '{"full_name": "Administrator", "role": "admin"}'::jsonb,
      now(),
      now()
    );

    insert into auth.identities (
      id,
      user_id,
      identity_data,
      provider,
      provider_id,
      last_sign_in_at,
      created_at,
      updated_at
    ) values (
      gen_random_uuid(),
      v_admin_id,
      format('{"sub":"%s","email":"%s"}', v_admin_id, 'admin@sekolah.id')::jsonb,
      'email',
      v_admin_id::text,
      now(),
      now(),
      now()
    );
  else
    update auth.users
    set encrypted_password = extensions.crypt('admin123456', extensions.gen_salt('bf')),
        email_confirmed_at = coalesce(email_confirmed_at, now()),
        raw_user_meta_data = '{"full_name": "Administrator", "role": "admin"}'::jsonb,
        updated_at = now()
    where id = v_admin_id;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active)
  values (v_admin_id, 'admin@sekolah.id', 'Administrator Utama', 'admin', true)
  on conflict (id) do update set
    role = 'admin',
    is_active = true,
    full_name = 'Administrator Utama';
end $$;

-- ---------------------------------------------------------------------
-- 6. RPC PENGELOLAAN PENGGUNA OLEH ADMIN (GURU & PENGAWAS)
-- ---------------------------------------------------------------------

create or replace function public.admin_create_user(
  p_email text,
  p_password text,
  p_full_name text,
  p_role text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_role text := lower(trim(p_role));
  v_email text := lower(trim(p_email));
begin
  if not public.is_admin() then
    raise exception 'Hanya administrator yang diizinkan mengelola pengguna.' using errcode = '42501';
  end if;

  if v_role not in ('admin', 'guru', 'pegawai') then
    raise exception 'Role pengguna tidak valid: %', v_role;
  end if;

  if length(p_password) < 6 then
    raise exception 'Kata sandi minimal 6 karakter.';
  end if;

  select id into v_user_id from auth.users where email = v_email;
  if v_user_id is not null then
    raise exception 'Pengguna dengan email % sudah terdaftar.', v_email;
  end if;

  v_user_id := gen_random_uuid();

  insert into auth.users (
    instance_id,
    id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at
  ) values (
    '00000000-0000-0000-0000-000000000000',
    v_user_id,
    'authenticated',
    'authenticated',
    v_email,
    extensions.crypt(p_password, extensions.gen_salt('bf')),
    now(),
    '{"provider": "email", "providers": ["email"]}'::jsonb,
    jsonb_build_object('full_name', p_full_name, 'role', v_role),
    now(),
    now()
  );

  insert into auth.identities (
    id,
    user_id,
    identity_data,
    provider,
    provider_id,
    last_sign_in_at,
    created_at,
    updated_at
  ) values (
    gen_random_uuid(),
    v_user_id,
    jsonb_build_object('sub', v_user_id::text, 'email', v_email),
    'email',
    v_user_id::text,
    now(),
    now(),
    now()
  );

  insert into public.profiles (
    id,
    email,
    full_name,
    role,
    is_active
  ) values (
    v_user_id,
    v_email,
    p_full_name,
    v_role,
    true
  ) on conflict (id) do update set
    full_name = excluded.full_name,
    role = excluded.role,
    is_active = true;

  return v_user_id;
end $$;

create or replace function public.admin_delete_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target_email text;
begin
  if not public.is_admin() then
    raise exception 'Hanya administrator yang diizinkan menghapus pengguna.' using errcode = '42501';
  end if;

  select email into v_target_email from auth.users where id = p_user_id;

  if v_target_email = 'admin@sekolah.id' then
    raise exception 'Akun administrator utama tidak boleh dihapus.';
  end if;

  if p_user_id = auth.uid() then
    raise exception 'Anda tidak dapat menghapus akun Anda sendiri saat sedang login.';
  end if;

  delete from public.profiles where id = p_user_id;
  delete from auth.identities where user_id = p_user_id;
  delete from auth.users where id = p_user_id;
end $$;

grant execute on function public.admin_create_user(text, text, text, text) to authenticated;
grant execute on function public.admin_delete_user(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 10. TRIGGER PENCEGAH BENTROK JADWAL RUANGAN & KELAS
-- ---------------------------------------------------------------------

create or replace function public.check_exam_schedule_conflict()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  conflict_item record;
begin
  if new.ends_at <= new.starts_at then
    raise exception 'Waktu berakhir ujian harus lebih besar dari waktu mulai.';
  end if;

  if new.room is not null and trim(new.room) <> '' then
    select s.id, s.room, sub.name as subject_name, c.name as class_name
      into conflict_item
      from public.exam_schedules s
      left join public.subjects sub on sub.id = s.subject_id
      left join public.classes c on c.id = s.class_id
     where s.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
       and lower(trim(s.room)) = lower(trim(new.room))
       and (new.starts_at < s.ends_at and new.ends_at > s.starts_at)
     limit 1;

    if conflict_item.id is not null then
      raise exception 'Bentrok Ruangan: Ruangan "%" sudah digunakan untuk ujian % (Kelas %) pada jam tersebut.',
        new.room, coalesce(conflict_item.subject_name, 'Mapel Lain'), coalesce(conflict_item.class_name, '');
    end if;
  end if;

  select s.id, sub.name as subject_name, c.name as class_name
    into conflict_item
    from public.exam_schedules s
    left join public.subjects sub on sub.id = s.subject_id
    left join public.classes c on c.id = s.class_id
   where s.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
     and s.class_id = new.class_id
     and (new.starts_at < s.ends_at and new.ends_at > s.starts_at)
   limit 1;

  if conflict_item.id is not null then
    raise exception 'Bentrok Jadwal Kelas: Kelas % sudah memiliki jadwal ujian % pada rentang jam tersebut.',
      coalesce(conflict_item.class_name, ''), coalesce(conflict_item.subject_name, 'Mapel Lain');
  end if;

  return new;
end;
$$;

drop trigger if exists trg_check_exam_schedule_conflict on public.exam_schedules;
create trigger trg_check_exam_schedule_conflict
before insert or update on public.exam_schedules
for each row execute function public.check_exam_schedule_conflict();

