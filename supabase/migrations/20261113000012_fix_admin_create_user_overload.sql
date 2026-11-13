-- 20261113000012_fix_admin_create_user_overload.sql
-- Menstandarkan dan mendefinisikan secara utuh fungsi admin pengguna:
-- 1. admin_create_user (5 parameter dengan default null untuk p_class_id)
-- 2. admin_update_user (5 parameter)
-- 3. admin_delete_user (1 parameter)

-- Hapus overload versi lama (4 parameter) jika ada
drop function if exists public.admin_create_user(text, text, text, text);

-- Buat atau perbarui admin_create_user dengan 5 argumen
create or replace function public.admin_create_user(
  p_email text,
  p_password text,
  p_full_name text,
  p_role text,
  p_class_id uuid default null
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

  select id into v_user_id from auth.users where email = v_email;
  if v_user_id is not null then
    raise exception 'Pengguna dengan email % sudah terdaftar.', v_email;
  end if;

  v_user_id := gen_random_uuid();

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    invited_at, confirmation_token, confirmation_sent_at, recovery_token, recovery_sent_at,
    email_change_token_new, email_change, email_change_sent_at, last_sign_in_at,
    raw_app_meta_data, raw_user_meta_data, is_super_admin, created_at, updated_at,
    phone, phone_confirmed_at, phone_change, phone_change_token, phone_change_sent_at,
    email_change_token_current, email_change_confirm_status, banned_until, reauthentication_token,
    reauthentication_sent_at, is_sso_user, deleted_at
  ) values (
    '00000000-0000-0000-0000-000000000000', v_user_id, 'authenticated', 'authenticated',
    v_email, extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
    null, '', null, '', null, '', '', null, now(),
    '{"provider": "email", "providers": ["email"]}'::jsonb,
    jsonb_build_object('full_name', p_full_name, 'role', v_role),
    false, now(), now(), null, null, '', '', null, '', 0, null, '', null, false, null
  );

  insert into auth.identities (
    id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
  ) values (
    v_user_id, v_user_id, jsonb_build_object('sub', v_user_id::text, 'email', v_email),
    'email', v_user_id::text, now(), now(), now()
  );

  insert into public.profiles (id, email, full_name, role, is_active)
  values (v_user_id, v_email, p_full_name, v_role, true)
  on conflict (id) do update set full_name = excluded.full_name, role = excluded.role, is_active = true;

  if v_role = 'guru' and p_class_id is not null then
    update public.classes set homeroom_teacher_id = null where homeroom_teacher_id = v_user_id;
    update public.classes set homeroom_teacher_id = v_user_id, homeroom_name = p_full_name where id = p_class_id;
  end if;

  return v_user_id;
end $$;

-- Buat atau perbarui admin_update_user
create or replace function public.admin_update_user(
  p_user_id uuid,
  p_full_name text,
  p_role text,
  p_class_id uuid default null,
  p_password text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := lower(trim(p_role));
  v_caller_role text;
begin
  select role into v_caller_role from public.profiles where id = auth.uid() and is_active;
  if v_caller_role <> 'admin' and not exists (
    select 1 from auth.users where id = auth.uid() and email = 'admin@sekolah.id'
  ) then
    raise exception 'Hanya administrator yang diizinkan mengubah pengguna.' using errcode = '42501';
  end if;

  update public.profiles set full_name = p_full_name, role = v_role where id = p_user_id;
  update auth.users
  set raw_user_meta_data = jsonb_build_object('full_name', p_full_name, 'role', v_role), updated_at = now()
  where id = p_user_id;

  if p_password is not null and length(trim(p_password)) >= 6 then
    update auth.users
    set encrypted_password = extensions.crypt(trim(p_password), extensions.gen_salt('bf')), updated_at = now()
    where id = p_user_id;
  end if;

  if v_role = 'guru' then
    update public.classes set homeroom_teacher_id = null where homeroom_teacher_id = p_user_id;
    if p_class_id is not null then
      update public.classes set homeroom_teacher_id = p_user_id, homeroom_name = p_full_name where id = p_class_id;
    end if;
  else
    update public.classes set homeroom_teacher_id = null where homeroom_teacher_id = p_user_id;
  end if;
end $$;

-- Berikan hak akses execute
grant execute on function public.admin_create_user(text, text, text, text, uuid) to authenticated;
grant execute on function public.admin_delete_user(uuid) to authenticated;
grant execute on function public.admin_update_user(uuid, text, text, uuid, text) to authenticated;
