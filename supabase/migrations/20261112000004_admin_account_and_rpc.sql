-- =====================================================================
-- Migration: Admin Account & RPC Management
-- 1. Buat akun Administrator Utama (admin@sekolah.id / admin123456)
-- 2. Fungsi RPC admin_create_user dan admin_delete_user
-- =====================================================================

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
      '{"full_name": "Administrator Utama", "role": "admin"}'::jsonb,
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
        raw_user_meta_data = '{"full_name": "Administrator Utama", "role": "admin"}'::jsonb,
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

-- Fungsi pembuatan akun user oleh Admin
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

-- Fungsi penghapusan akun user oleh Admin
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

