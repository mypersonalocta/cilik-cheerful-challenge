-- =====================================================================
-- Migrasi: Perbaikan Auth GoTrue Schema & Sinkronisasi Identities
-- Mencegah error "Database error querying schema" saat login staf/guru/admin
-- 1. Hapus trigger bermasalah pada auth.users
-- 2. Sinkronkan kolom bawaan GoTrue pada auth.users (token kosong, default values)
-- 3. Pastikan auth.identities memiliki id = user_id untuk provider 'email'
-- 4. Update RPC admin_create_user agar selalu menghasilkan row GoTrue yang valid
-- =====================================================================

-- 1. Hapus trigger bermasalah pada auth.users jika masih ada
drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists handle_new_user on auth.users;
drop trigger if exists tr_auth_user_created on auth.users;

-- 2. Sinkronkan kolom-kolom bawaan GoTrue auth.users yang sering NULL dan memicu error schema
update auth.users
set confirmation_token = coalesce(confirmation_token, ''),
    recovery_token = coalesce(recovery_token, ''),
    email_change_token_new = coalesce(email_change_token_new, ''),
    email_change = coalesce(email_change, ''),
    phone_change = coalesce(phone_change, ''),
    phone_change_token = coalesce(phone_change_token, ''),
    email_change_token_current = coalesce(email_change_token_current, ''),
    email_change_confirm_status = coalesce(email_change_confirm_status, 0),
    is_sso_user = coalesce(is_sso_user, false)
where instance_id = '00000000-0000-0000-0000-000000000000';

-- 3. Pastikan auth.identities ada dan valid untuk semua akun auth.users
-- GoTrue Supabase mengharuskan id = user_id pada auth.identities untuk provider 'email'
insert into auth.identities (
  id,
  user_id,
  identity_data,
  provider,
  provider_id,
  last_sign_in_at,
  created_at,
  updated_at
)
select
  u.id,
  u.id,
  jsonb_build_object('sub', u.id::text, 'email', u.email),
  'email',
  u.id::text,
  now(),
  now(),
  now()
from auth.users u
where not exists (
  select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email'
);

-- Pastikan id pada identities sinkron dengan user_id
update auth.identities
set id = user_id
where provider = 'email' and id <> user_id;

-- 4. Perbarui fungsi admin_create_user agar memasukkan field GoTrue lengkap dan identities valid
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
  v_caller_role text;
begin
  -- Verifikasi admin
  select role into v_caller_role from public.profiles where id = auth.uid() and is_active;
  if v_caller_role <> 'admin' and not exists (
    select 1 from auth.users where id = auth.uid() and email = 'admin@sekolah.id'
  ) then
    raise exception 'Hanya administrator yang diizinkan mengelola pengguna.' using errcode = '42501';
  end if;

  if v_role not in ('admin', 'guru', 'pegawai') then
    raise exception 'Role pengguna tidak valid: %', v_role;
  end if;

  if length(p_password) < 6 then
    raise exception 'Kata sandi minimal 6 karakter.';
  end if;

  -- Cek jika sudah terdaftar
  select id into v_user_id from auth.users where email = v_email;
  if v_user_id is not null then
    raise exception 'Pengguna dengan email % sudah terdaftar.', v_email;
  end if;

  v_user_id := gen_random_uuid();

  -- Insert ke auth.users dengan semua kolom bawaan Supabase GoTrue
  insert into auth.users (
    instance_id,
    id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    invited_at,
    confirmation_token,
    confirmation_sent_at,
    recovery_token,
    recovery_sent_at,
    email_change_token_new,
    email_change,
    email_change_sent_at,
    last_sign_in_at,
    raw_app_meta_data,
    raw_user_meta_data,
    is_super_admin,
    created_at,
    updated_at,
    phone,
    phone_confirmed_at,
    phone_change,
    phone_change_token,
    phone_change_sent_at,
    email_change_token_current,
    email_change_confirm_status,
    banned_until,
    reauthentication_token,
    reauthentication_sent_at,
    is_sso_user,
    deleted_at
  ) values (
    '00000000-0000-0000-0000-000000000000',
    v_user_id,
    'authenticated',
    'authenticated',
    v_email,
    extensions.crypt(p_password, extensions.gen_salt('bf')),
    now(),
    null,
    '',
    null,
    '',
    null,
    '',
    '',
    null,
    now(),
    '{"provider": "email", "providers": ["email"]}'::jsonb,
    jsonb_build_object('full_name', p_full_name, 'role', v_role),
    false,
    now(),
    now(),
    null,
    null,
    '',
    '',
    null,
    '',
    0,
    null,
    '',
    null,
    false,
    null
  );

  -- Insert ke auth.identities dengan id = user_id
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
    v_user_id,
    v_user_id,
    jsonb_build_object('sub', v_user_id::text, 'email', v_email),
    'email',
    v_user_id::text,
    now(),
    now(),
    now()
  );

  -- Insert profil staf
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

grant execute on function public.admin_create_user(text, text, text, text) to authenticated;

