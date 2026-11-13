-- =====================================================================
-- Migrasi: Seed Seluruh Akun Guru & Admin Sesuai Daftar Akun Belajar.id
-- Email @admin.sd.belajar.id => Role Admin
-- Email @guru.sd.belajar.id  => Role Guru
-- Password default: isbalms (wajib ganti password saat login pertama)
-- Akun admin@sekolah.id tetap aktif (password: admin123456)
-- =====================================================================

alter table public.profiles add column if not exists must_change_password boolean not null default false;

do $$
declare
  v_uid uuid;
  v_pw_guru text := extensions.crypt('isbalms', extensions.gen_salt('bf'));
  v_pw_admin text := extensions.crypt('admin123456', extensions.gen_salt('bf'));
  v_hash text;
  c_id uuid;
begin
  -- Reset akun non-admin sebelumnya agar bersih
  delete from public.profiles where email <> 'admin@sekolah.id';
  delete from auth.identities where user_id in (select id from auth.users where email <> 'admin@sekolah.id');
  delete from auth.users where email <> 'admin@sekolah.id';

  -- [ADMIN] Administrator Utama (admin@sekolah.id)
  select id into v_uid from auth.users where email = 'admin@sekolah.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'admin@sekolah.id', v_pw_admin, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'Administrator Utama', 'role', 'admin'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'admin@sekolah.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_admin, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'admin@sekolah.id', 'Administrator Utama', 'admin', true, false)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = false;

  -- [GURU] ABD. SAIFUDIN (abdsaifudin23@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'abdsaifudin23@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'abdsaifudin23@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'ABD. SAIFUDIN', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'abdsaifudin23@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'abdsaifudin23@guru.sd.belajar.id', 'ABD. SAIFUDIN', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] ABDUL RAHMAN (abdulrahmanspd83@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'abdulrahmanspd83@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'abdulrahmanspd83@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'ABDUL RAHMAN', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'abdulrahmanspd83@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'abdulrahmanspd83@guru.sd.belajar.id', 'ABDUL RAHMAN', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] AHMAD ADIB (ahmadadib74@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'ahmadadib74@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'ahmadadib74@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'AHMAD ADIB', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'ahmadadib74@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'ahmadadib74@guru.sd.belajar.id', 'AHMAD ADIB', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] AHMAD MIFTAHUL HUDA (ahmadhuda69@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'ahmadhuda69@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'ahmadhuda69@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'AHMAD MIFTAHUL HUDA', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'ahmadhuda69@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'ahmadhuda69@guru.sd.belajar.id', 'AHMAD MIFTAHUL HUDA', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] AINI MUSTAQFIROH (ainimustaqfiroh75@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'ainimustaqfiroh75@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'ainimustaqfiroh75@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'AINI MUSTAQFIROH', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'ainimustaqfiroh75@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'ainimustaqfiroh75@guru.sd.belajar.id', 'AINI MUSTAQFIROH', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [ADMIN] AINUL IZZA (ainulizza31@admin.sd.belajar.id)
  select id into v_uid from auth.users where email = 'ainulizza31@admin.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'ainulizza31@admin.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'AINUL IZZA', 'role', 'admin'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'ainulizza31@admin.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'ainulizza31@admin.sd.belajar.id', 'AINUL IZZA', 'admin', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] ANSORI S.AG (ansori84@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'ansori84@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'ansori84@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'ANSORI S.AG', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'ansori84@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'ansori84@guru.sd.belajar.id', 'ANSORI S.AG', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;
  -- Wali kelas IV C
  select id into c_id from public.classes where name = 'IV C';
  if c_id is not null then
    update public.classes
    set homeroom_teacher_id = v_uid, homeroom_name = 'ANSORI S.AG'
    where id = c_id;
  end if;

  -- [GURU] DESI PURWANDARI (desipurwandari81@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'desipurwandari81@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'desipurwandari81@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'DESI PURWANDARI', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'desipurwandari81@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'desipurwandari81@guru.sd.belajar.id', 'DESI PURWANDARI', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;
  -- Wali kelas VI D
  select id into c_id from public.classes where name = 'VI D';
  if c_id is not null then
    update public.classes
    set homeroom_teacher_id = v_uid, homeroom_name = 'DESI PURWANDARI'
    where id = c_id;
  end if;

  -- [ADMIN] DEWI SETYA ROSANTI (dewirosanti64@admin.sd.belajar.id)
  select id into v_uid from auth.users where email = 'dewirosanti64@admin.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'dewirosanti64@admin.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'DEWI SETYA ROSANTI', 'role', 'admin'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'dewirosanti64@admin.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'dewirosanti64@admin.sd.belajar.id', 'DEWI SETYA ROSANTI', 'admin', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] DJIROSO WULAN (djiroso.wulan12@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'djiroso.wulan12@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'djiroso.wulan12@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'DJIROSO WULAN', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'djiroso.wulan12@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'djiroso.wulan12@guru.sd.belajar.id', 'DJIROSO WULAN', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] EMI RAHAYUNINGSIH (emirahayuningsih51@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'emirahayuningsih51@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'emirahayuningsih51@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'EMI RAHAYUNINGSIH', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'emirahayuningsih51@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'emirahayuningsih51@guru.sd.belajar.id', 'EMI RAHAYUNINGSIH', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;
  -- Wali kelas V D
  select id into c_id from public.classes where name = 'V D';
  if c_id is not null then
    update public.classes
    set homeroom_teacher_id = v_uid, homeroom_name = 'EMI RAHAYUNINGSIH'
    where id = c_id;
  end if;

  -- [GURU] FATIMAH (fatimah1312@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'fatimah1312@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'fatimah1312@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'FATIMAH', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'fatimah1312@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'fatimah1312@guru.sd.belajar.id', 'FATIMAH', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [ADMIN] FATMAWATI (fatmawati7514@admin.sd.belajar.id)
  select id into v_uid from auth.users where email = 'fatmawati7514@admin.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'fatmawati7514@admin.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'FATMAWATI', 'role', 'admin'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'fatmawati7514@admin.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'fatmawati7514@admin.sd.belajar.id', 'FATMAWATI', 'admin', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [ADMIN] HABIBATUL ULYA (habibatul811@admin.sd.belajar.id)
  select id into v_uid from auth.users where email = 'habibatul811@admin.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'habibatul811@admin.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'HABIBATUL ULYA', 'role', 'admin'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'habibatul811@admin.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'habibatul811@admin.sd.belajar.id', 'HABIBATUL ULYA', 'admin', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] HARJENDRO PRAMUTIYAS UTOMO (harjendroutomo85@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'harjendroutomo85@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'harjendroutomo85@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'HARJENDRO PRAMUTIYAS UTOMO', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'harjendroutomo85@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'harjendroutomo85@guru.sd.belajar.id', 'HARJENDRO PRAMUTIYAS UTOMO', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [ADMIN] HARTANTO (hartanto62@admin.sd.belajar.id)
  select id into v_uid from auth.users where email = 'hartanto62@admin.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'hartanto62@admin.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'HARTANTO', 'role', 'admin'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'hartanto62@admin.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'hartanto62@admin.sd.belajar.id', 'HARTANTO', 'admin', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] IFA LUTHFIA (ifaluthfia05@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'ifaluthfia05@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'ifaluthfia05@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'IFA LUTHFIA', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'ifaluthfia05@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'ifaluthfia05@guru.sd.belajar.id', 'IFA LUTHFIA', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] IMAM MUTAKIN (imammutakin14@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'imammutakin14@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'imammutakin14@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'IMAM MUTAKIN', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'imammutakin14@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'imammutakin14@guru.sd.belajar.id', 'IMAM MUTAKIN', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [ADMIN] INDAH HARYANTI NUR PURNAMA (indah.haryanti82@admin.sd.belajar.id)
  select id into v_uid from auth.users where email = 'indah.haryanti82@admin.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'indah.haryanti82@admin.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'INDAH HARYANTI NUR PURNAMA', 'role', 'admin'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'indah.haryanti82@admin.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'indah.haryanti82@admin.sd.belajar.id', 'INDAH HARYANTI NUR PURNAMA', 'admin', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] KODLIYAKA (kodliyaka16@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'kodliyaka16@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'kodliyaka16@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'KODLIYAKA', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'kodliyaka16@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'kodliyaka16@guru.sd.belajar.id', 'KODLIYAKA', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] LULUIL MAKNUN (luluilmaknun24@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'luluilmaknun24@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'luluilmaknun24@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'LULUIL MAKNUN', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'luluilmaknun24@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'luluilmaknun24@guru.sd.belajar.id', 'LULUIL MAKNUN', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;
  -- Wali kelas V B
  select id into c_id from public.classes where name = 'V B';
  if c_id is not null then
    update public.classes
    set homeroom_teacher_id = v_uid, homeroom_name = 'LULUIL MAKNUN'
    where id = c_id;
  end if;

  -- [GURU] LUSI DWIYANI (lusidwiyani77@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'lusidwiyani77@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'lusidwiyani77@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'LUSI DWIYANI', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'lusidwiyani77@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'lusidwiyani77@guru.sd.belajar.id', 'LUSI DWIYANI', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;
  -- Wali kelas IV A
  select id into c_id from public.classes where name = 'IV A';
  if c_id is not null then
    update public.classes
    set homeroom_teacher_id = v_uid, homeroom_name = 'LUSI DWIYANI'
    where id = c_id;
  end if;

  -- [GURU] MASRIFAH (masrifah76@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'masrifah76@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'masrifah76@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'MASRIFAH', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'masrifah76@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'masrifah76@guru.sd.belajar.id', 'MASRIFAH', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] MIFTAHUDIN (miftahudin94@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'miftahudin94@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'miftahudin94@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'MIFTAHUDIN', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'miftahudin94@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'miftahudin94@guru.sd.belajar.id', 'MIFTAHUDIN', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] MOH. JA'FAR SHODIQ (mohshodiq71@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'mohshodiq71@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'mohshodiq71@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'MOH. JA''FAR SHODIQ', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'mohshodiq71@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'mohshodiq71@guru.sd.belajar.id', 'MOH. JA''FAR SHODIQ', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;
  -- Wali kelas VI B
  select id into c_id from public.classes where name = 'VI B';
  if c_id is not null then
    update public.classes
    set homeroom_teacher_id = v_uid, homeroom_name = 'MOH. JA''FAR SHODIQ'
    where id = c_id;
  end if;

  -- [GURU] MUCHAMAT FATIH (muchamatfatih69@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'muchamatfatih69@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'muchamatfatih69@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'MUCHAMAT FATIH', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'muchamatfatih69@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'muchamatfatih69@guru.sd.belajar.id', 'MUCHAMAT FATIH', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] MUHAMMAD  MAHFUDZ (muhammadmahfudz09@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'muhammadmahfudz09@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'muhammadmahfudz09@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'MUHAMMAD  MAHFUDZ', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'muhammadmahfudz09@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'muhammadmahfudz09@guru.sd.belajar.id', 'MUHAMMAD  MAHFUDZ', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] MUSTAGHFIRIN (mustaghfirin51@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'mustaghfirin51@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'mustaghfirin51@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'MUSTAGHFIRIN', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'mustaghfirin51@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'mustaghfirin51@guru.sd.belajar.id', 'MUSTAGHFIRIN', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;
  -- Wali kelas V A
  select id into c_id from public.classes where name = 'V A';
  if c_id is not null then
    update public.classes
    set homeroom_teacher_id = v_uid, homeroom_name = 'MUSTAGHFIRIN'
    where id = c_id;
  end if;

  -- [GURU] NUR HASANAH (nurhasanah34@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'nurhasanah34@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'nurhasanah34@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'NUR HASANAH', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'nurhasanah34@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'nurhasanah34@guru.sd.belajar.id', 'NUR HASANAH', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] NUR ROKHMAN (nurrokhman88@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'nurrokhman88@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'nurrokhman88@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'NUR ROKHMAN', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'nurrokhman88@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'nurrokhman88@guru.sd.belajar.id', 'NUR ROKHMAN', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] NURUL KHASANAH (nurulkhasanah62@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'nurulkhasanah62@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'nurulkhasanah62@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'NURUL KHASANAH', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'nurulkhasanah62@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'nurulkhasanah62@guru.sd.belajar.id', 'NURUL KHASANAH', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;
  -- Wali kelas IV B
  select id into c_id from public.classes where name = 'IV B';
  if c_id is not null then
    update public.classes
    set homeroom_teacher_id = v_uid, homeroom_name = 'NURUL KHASANAH'
    where id = c_id;
  end if;

  -- [ADMIN] PONIMIN (ponimin48@admin.sd.belajar.id)
  select id into v_uid from auth.users where email = 'ponimin48@admin.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'ponimin48@admin.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'PONIMIN', 'role', 'admin'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'ponimin48@admin.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'ponimin48@admin.sd.belajar.id', 'PONIMIN', 'admin', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] PRIHANTO (prihanto92@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'prihanto92@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'prihanto92@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'PRIHANTO', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'prihanto92@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'prihanto92@guru.sd.belajar.id', 'PRIHANTO', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] RETNO ARIYANI (retno0215@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'retno0215@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'retno0215@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'RETNO ARIYANI', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'retno0215@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'retno0215@guru.sd.belajar.id', 'RETNO ARIYANI', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] RETNO MULA HASTUTI (retnohastuti95@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'retnohastuti95@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'retnohastuti95@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'RETNO MULA HASTUTI', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'retnohastuti95@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'retnohastuti95@guru.sd.belajar.id', 'RETNO MULA HASTUTI', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] RISA SOFIATI (risasofiati41@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'risasofiati41@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'risasofiati41@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'RISA SOFIATI', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'risasofiati41@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'risasofiati41@guru.sd.belajar.id', 'RISA SOFIATI', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] SITI MARWATI (sitimarwati37@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'sitimarwati37@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'sitimarwati37@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'SITI MARWATI', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'sitimarwati37@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'sitimarwati37@guru.sd.belajar.id', 'SITI MARWATI', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] SITI MUFTIKATUL KARIMAH (smuftikatulkarimah17@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'smuftikatulkarimah17@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'smuftikatulkarimah17@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'SITI MUFTIKATUL KARIMAH', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'smuftikatulkarimah17@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'smuftikatulkarimah17@guru.sd.belajar.id', 'SITI MUFTIKATUL KARIMAH', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] SLAMET RIYADI (slametriyadi32@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'slametriyadi32@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'slametriyadi32@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'SLAMET RIYADI', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'slametriyadi32@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'slametriyadi32@guru.sd.belajar.id', 'SLAMET RIYADI', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] SRI MARYATI (srimaryati98@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'srimaryati98@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'srimaryati98@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'SRI MARYATI', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'srimaryati98@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'srimaryati98@guru.sd.belajar.id', 'SRI MARYATI', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] SUDARMANTO (sudarmanto07@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'sudarmanto07@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'sudarmanto07@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'SUDARMANTO', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'sudarmanto07@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'sudarmanto07@guru.sd.belajar.id', 'SUDARMANTO', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [ADMIN] SUKINI (sukini21@admin.sd.belajar.id)
  select id into v_uid from auth.users where email = 'sukini21@admin.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'sukini21@admin.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'SUKINI', 'role', 'admin'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'sukini21@admin.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'sukini21@admin.sd.belajar.id', 'SUKINI', 'admin', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] SULISTIANI (sulistiani74@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'sulistiani74@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'sulistiani74@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'SULISTIANI', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'sulistiani74@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'sulistiani74@guru.sd.belajar.id', 'SULISTIANI', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;
  -- Wali kelas IV D
  select id into c_id from public.classes where name = 'IV D';
  if c_id is not null then
    update public.classes
    set homeroom_teacher_id = v_uid, homeroom_name = 'SULISTIANI'
    where id = c_id;
  end if;

  -- [GURU] SUNARTO (sunarto23@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'sunarto23@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'sunarto23@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'SUNARTO', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'sunarto23@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'sunarto23@guru.sd.belajar.id', 'SUNARTO', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;
  -- Wali kelas VI C
  select id into c_id from public.classes where name = 'VI C';
  if c_id is not null then
    update public.classes
    set homeroom_teacher_id = v_uid, homeroom_name = 'SUNARTO'
    where id = c_id;
  end if;

  -- [ADMIN] SUPARJI (supardji03@admin.sd.belajar.id)
  select id into v_uid from auth.users where email = 'supardji03@admin.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'supardji03@admin.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'SUPARJI', 'role', 'admin'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'supardji03@admin.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'supardji03@admin.sd.belajar.id', 'SUPARJI', 'admin', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] SYARIFATUSNAIN MAULIDA WAHYU RABBANI (syarifatusnainrabbani50@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'syarifatusnainrabbani50@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'syarifatusnainrabbani50@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'SYARIFATUSNAIN MAULIDA WAHYU RABBANI', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'syarifatusnainrabbani50@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'syarifatusnainrabbani50@guru.sd.belajar.id', 'SYARIFATUSNAIN MAULIDA WAHYU RABBANI', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [GURU] TOHA (toha77@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'toha77@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'toha77@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'TOHA', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'toha77@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'toha77@guru.sd.belajar.id', 'TOHA', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;
  -- Wali kelas V C
  select id into c_id from public.classes where name = 'V C';
  if c_id is not null then
    update public.classes
    set homeroom_teacher_id = v_uid, homeroom_name = 'TOHA'
    where id = c_id;
  end if;

  -- [GURU] TRI MURTONO (trimurtono59@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'trimurtono59@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'trimurtono59@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'TRI MURTONO', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'trimurtono59@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'trimurtono59@guru.sd.belajar.id', 'TRI MURTONO', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;
  -- Wali kelas VI A
  select id into c_id from public.classes where name = 'VI A';
  if c_id is not null then
    update public.classes
    set homeroom_teacher_id = v_uid, homeroom_name = 'TRI MURTONO'
    where id = c_id;
  end if;

  -- [GURU] ULFA SHOLIHAH (ulfasholihah33@guru.sd.belajar.id)
  select id into v_uid from auth.users where email = 'ulfasholihah33@guru.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'ulfasholihah33@guru.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'ULFA SHOLIHAH', 'role', 'guru'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'ulfasholihah33@guru.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'ulfasholihah33@guru.sd.belajar.id', 'ULFA SHOLIHAH', 'guru', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

  -- [ADMIN] ZAENUL ARIFIN (jaenalarifin61@admin.sd.belajar.id)
  select id into v_uid from auth.users where email = 'jaenalarifin61@admin.sd.belajar.id';
  if v_uid is null then
    v_uid := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      phone_change, phone_change_token, email_change_token_current,
      email_change_confirm_status, is_sso_user
    ) values (
      '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated',
      'jaenalarifin61@admin.sd.belajar.id', v_pw_guru, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', 'ZAENUL ARIFIN', 'role', 'admin'),
      now(), now(), '', '', '', '', '', '', '', 0, false
    );

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      v_uid, v_uid, jsonb_build_object('sub', v_uid::text, 'email', 'jaenalarifin61@admin.sd.belajar.id'),
      'email', v_uid::text, now(), now(), now()
    );
  else
    update auth.users
    set encrypted_password = v_pw_guru, updated_at = now()
    where id = v_uid;
  end if;

  insert into public.profiles (id, email, full_name, role, is_active, must_change_password)
  values (v_uid, 'jaenalarifin61@admin.sd.belajar.id', 'ZAENUL ARIFIN', 'admin', true, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    role = excluded.role,
    is_active = true,
    must_change_password = true;

end $$;
