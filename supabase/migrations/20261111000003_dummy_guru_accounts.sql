-- =====================================================================
-- Akun Login Guru & Pengawas untuk Testing Cepat
-- Email: guru@sekolah.id / Sandi: guru123456
-- Email: pengawas@sekolah.id / Sandi: pengawas123456
-- =====================================================================

do $$
declare
  uid_guru uuid := 'a1111111-1111-1111-1111-111111111111';
  uid_pengawas uuid := 'b2222222-2222-2222-2222-222222222222';
  c_iv_a uuid;
  s_active uuid;
begin
  -- 1. Buat user di auth.users (otomatis confirmed, tanpa perlu cek email)
  -- Password hash bcrypt untuk 'guru123456' dan 'pengawas123456'
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  (
    uid_guru,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'guru@sekolah.id',
    extensions.crypt('guru123456', extensions.gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Lusi Dwiyani, S.Pd"}',
    now(),
    now()
  ),
  (
    uid_pengawas,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'pengawas@sekolah.id',
    extensions.crypt('pengawas123456', extensions.gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}',
    '{"full_name":"Petugas Pengawas Ujian"}',
    now(),
    now()
  )
  on conflict (id) do nothing;

  -- 2. Buat profil di public.profiles
  insert into public.profiles (id, email, full_name, role, is_active) values
    (uid_guru, 'guru@sekolah.id', 'Lusi Dwiyani, S.Pd', 'guru', true),
    (uid_pengawas, 'pengawas@sekolah.id', 'Petugas Pengawas Ujian', 'guru', true)
  on conflict (id) do update set full_name = excluded.full_name;

  -- 3. Tautkan akun guru ke Wali Kelas IV A
  select id into c_iv_a from public.classes where name = 'IV A';
  if c_iv_a is not null then
    update public.classes set homeroom_teacher_id = uid_guru where id = c_iv_a;
  end if;

  -- 4. Tautkan pengawas ke jadwal ujian aktif Kelas IV A
  select id into s_active from public.exam_schedules where access_token = 'CERIA1' limit 1;
  if s_active is not null then
    insert into public.exam_proctors (schedule_id, proctor_id) values
      (s_active, uid_pengawas),
      (s_active, uid_guru)
    on conflict do nothing;
  end if;
end $$;
