-- =====================================================================
-- RESET TOTAL UJIAN CERIA CILIK (SIAP UJI COBA FULL SISTEM)
-- Hanya menyisakan 1 akun Admin: admin@sekolah.id (password: admin123456)
-- Menghapus semua user non-admin, soal, jadwal, pemetaan, dan sesi ujian.
-- Master Kelas (IV A-D, V A-D, VI A-D) dan 9 Mata Pelajaran tetap utuh!
-- Jalankan di Supabase Dashboard -> SQL Editor
-- =====================================================================

begin;

-- 1. Kosongkan semua data ujian, riwayat sesi, pelanggaran, dan login attempt
truncate table public.violations cascade;
truncate table public.exam_session_secrets cascade;
truncate table public.exam_sessions cascade;
truncate table public.student_login_attempts cascade;
truncate table public.exam_proctors cascade;
truncate table public.exam_schedules cascade;

-- 2. Kosongkan semua bank soal dan data siswa yang dipetakan
truncate table public.questions cascade;
truncate table public.students cascade;

-- Reset penugasan wali kelas pada tabel classes menjadi kosong
update public.classes set homeroom_teacher_id = null, homeroom_name = null;

-- 3. Hapus semua data pengguna di public.profiles KECUALI admin@sekolah.id
delete from public.profiles where email <> 'admin@sekolah.id';

-- 4. Hapus semua akun di auth.users & auth.identities KECUALI admin@sekolah.id
delete from auth.identities
where user_id in (
  select id from auth.users where email <> 'admin@sekolah.id'
);

delete from auth.users where email <> 'admin@sekolah.id';

-- 5. Pastikan akun admin@sekolah.id tersedia, valid, dan berstatus role 'admin'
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
      crypt('admin123456', gen_salt('bf')),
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
    -- Update password jika sudah ada agar pasti admin123456
    update auth.users
    set encrypted_password = crypt('admin123456', gen_salt('bf')),
        email_confirmed_at = coalesce(email_confirmed_at, now()),
        raw_user_meta_data = '{"full_name": "Administrator", "role": "admin"}'::jsonb,
        updated_at = now()
    where id = v_admin_id;
  end if;

  -- Pastikan profil admin terdaftar di public.profiles
  insert into public.profiles (id, email, full_name, role, is_active)
  values (v_admin_id, 'admin@sekolah.id', 'Administrator Utama', 'admin', true)
  on conflict (id) do update set
    role = 'admin',
    is_active = true,
    full_name = 'Administrator Utama';
end $$;

commit;

-- 6. Tampilkan status verifikasi
select 'PROFILES TERSISA' as check_item, count(*) as total, string_agg(email || ' (' || role || ')', ', ') as detail from public.profiles
union all
select 'AUTH USERS TERSISA', count(*), string_agg(email, ', ') from auth.users
union all
select 'TOTAL SISWA', count(*), 'Siswa terdaftar' from public.students
union all
select 'TOTAL SOAL', count(*), 'Soal aktif' from public.questions
union all
select 'TOTAL JADWAL', count(*), 'Jadwal aktif' from public.exam_schedules
union all
select 'TOTAL SESI UJIAN', count(*), 'Sesi aktif' from public.exam_sessions;

