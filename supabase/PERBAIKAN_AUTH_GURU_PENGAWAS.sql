-- =====================================================================
-- PERBAIKAN TOTAL: RPC ADMIN USER MANAGEMENT
-- Mengatasi "Database error querying schema":
-- 1. Menghapus trigger bermasalah di auth.users jika masih ada
-- 2. Mengisi seluruh field wajib bawaan GoTrue Supabase secara presisi
-- 3. Memastikan user_id = auth.identities.id sesuai standar Supabase
-- =====================================================================

-- 1. Pastikan trigger pada auth.users benar-benar dihapus
drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists handle_new_user on auth.users;
drop trigger if exists tr_auth_user_created on auth.users;

-- 2. Buat fungsi admin_create_user yang lengkap dan valid untuk schema GoTrue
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

  -- Insert ke auth.identities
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

  -- Insert ke public.profiles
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

-- 3. Fungsi Hapus User yang Aman
create or replace function public.admin_delete_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target_email text;
  v_caller_role text;
begin
  select role into v_caller_role from public.profiles where id = auth.uid() and is_active;
  if v_caller_role <> 'admin' and not exists (
    select 1 from auth.users where id = auth.uid() and email = 'admin@sekolah.id'
  ) then
    raise exception 'Hanya administrator yang diizinkan menghapus pengguna.' using errcode = '42501';
  end if;

  select email into v_target_email from auth.users where id = p_user_id;
  if v_target_email = 'admin@sekolah.id' then
    raise exception 'Akun administrator utama tidak boleh dihapus.';
  end if;

  if p_user_id = auth.uid() then
    raise exception 'Anda tidak dapat menghapus akun Anda sendiri saat sedang login.';
  end if;

  delete from public.exam_proctors where proctor_id = p_user_id;
  update public.classes set homeroom_teacher_id = null where homeroom_teacher_id = p_user_id;
  update public.questions set created_by = null where created_by = p_user_id;
  delete from public.profiles where id = p_user_id;
  delete from auth.identities where user_id = p_user_id;
  delete from auth.sessions where user_id = p_user_id;
  delete from auth.users where id = p_user_id;
end $$;

-- 4. Perbaiki User yang Sudah Terlanjur Dibuat (Sinkronkan Kolom Kosong)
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
where email <> 'admin@sekolah.id';

-- Pastikan id pada identities sama dengan user_id untuk provider email
update auth.identities
set id = user_id
where provider = 'email' and id <> user_id;

-- Berikan izin akses execute
grant execute on function public.admin_create_user(text, text, text, text) to authenticated;
grant execute on function public.admin_delete_user(uuid) to authenticated;

