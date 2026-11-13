-- =====================================================================
-- Migrasi: Reset & Bersihkan Data Awal
-- 1. Kosongkan semua sesi ujian, pelanggaran, token sesi, dan jadwal ujian
-- 2. Kosongkan semua butir soal dan data siswa
-- 3. Kosongkan penugasan homeroom (wali kelas) & nama homeroom pada tabel classes (hanya struktur kelas dan mapel yang disisakan)
-- 4. Hapus seluruh akun user dummy/non-admin, SISAKAN HANYA akun Administrator Utama (admin@sekolah.id)
-- =====================================================================

-- 1. Kosongkan riwayat sesi ujian & jadwal
truncate table public.violations cascade;
truncate table public.exam_session_secrets cascade;
truncate table public.exam_sessions cascade;
truncate table public.student_login_attempts cascade;
truncate table public.exam_proctors cascade;
truncate table public.exam_schedules cascade;

-- 2. Kosongkan bank soal dan data siswa
truncate table public.questions cascade;
truncate table public.students cascade;

-- 3. Kosongkan wali kelas dari master data classes (sisakan data kelas saja)
update public.classes
set homeroom_teacher_id = null,
    homeroom_name = null;

-- 4. Hapus profil non-admin di public.profiles
delete from public.profiles
where email <> 'admin@sekolah.id';

-- 5. Hapus akun di auth.identities & auth.users selain admin@sekolah.id
delete from auth.identities
where user_id in (
  select id from auth.users where email <> 'admin@sekolah.id'
);

delete from auth.users
where email <> 'admin@sekolah.id';

-- 6. Pastikan akun admin@sekolah.id (password: admin123456) tetap ada dan aktif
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
      v_admin_id,
      v_admin_id,
      jsonb_build_object('sub', v_admin_id::text, 'email', 'admin@sekolah.id'),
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

    -- Pastikan auth.identities memiliki id = user_id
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
      v_admin_id,
      v_admin_id,
      jsonb_build_object('sub', v_admin_id::text, 'email', 'admin@sekolah.id'),
      'email',
      v_admin_id::text,
      now(),
      now(),
      now()
    ) on conflict (provider, provider_id) do update set id = excluded.user_id;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active)
  values (v_admin_id, 'admin@sekolah.id', 'Administrator Utama', 'admin', true)
  on conflict (id) do update set
    role = 'admin',
    is_active = true,
    full_name = 'Administrator Utama';
end $$;

