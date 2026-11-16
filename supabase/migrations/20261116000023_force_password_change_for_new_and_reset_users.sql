-- 20261116000023_force_password_change_for_new_and_reset_users.sql
-- Memastikan semua pengguna baru yang dibuat atau direset oleh admin wajib mengganti password saat pertama kali login.

-- 1. Set default kolom must_change_password pada tabel public.profiles menjadi true
alter table public.profiles alter column must_change_password set default true;

-- 2. Perbarui admin_create_user agar selalu mengeset must_change_password = true untuk pengguna baru
create or replace function public.admin_create_user(
  p_email text,
  p_password text,
  p_full_name text,
  p_role text,
  p_class_id uuid default null,
  p_is_proctor boolean default false,
  p_teacher_type text default null,
  p_assigned_class_ids uuid[] default null,
  p_proctor_schedule_ids uuid[] default null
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
  v_cid uuid;
  v_sid uuid;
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

  insert into public.profiles (id, email, full_name, role, is_active, is_proctor, teacher_type, must_change_password)
  values (v_user_id, v_email, p_full_name, v_role, true, coalesce(p_is_proctor, false), p_teacher_type, true)
  on conflict (id) do update set
    full_name = excluded.full_name,
    role = excluded.role,
    is_active = true,
    is_proctor = coalesce(excluded.is_proctor, false),
    teacher_type = excluded.teacher_type,
    must_change_password = true;

  if v_role = 'guru' then
    if p_teacher_type = 'bidang' then
      -- Guru bidang
      update public.classes set homeroom_teacher_id = null where homeroom_teacher_id = v_user_id;
      delete from public.teacher_classes where teacher_id = v_user_id;
      if p_assigned_class_ids is not null and array_length(p_assigned_class_ids, 1) > 0 then
        foreach v_cid in array p_assigned_class_ids loop
          insert into public.teacher_classes (teacher_id, class_id) values (v_user_id, v_cid) on conflict do nothing;
        end loop;
      end if;
    else
      -- Guru kelas
      delete from public.teacher_classes where teacher_id = v_user_id;
      update public.classes set homeroom_teacher_id = null where homeroom_teacher_id = v_user_id;
      if p_class_id is not null then
        update public.classes set homeroom_teacher_id = v_user_id, homeroom_name = p_full_name where id = p_class_id;
      end if;
    end if;
  end if;

  -- Pemetaan pengawas ke jadwal ujian ruangan
  delete from public.exam_proctors where proctor_id = v_user_id;
  if coalesce(p_is_proctor, false) and p_proctor_schedule_ids is not null and array_length(p_proctor_schedule_ids, 1) > 0 then
    foreach v_sid in array p_proctor_schedule_ids loop
      insert into public.exam_proctors (schedule_id, proctor_id) values (v_sid, v_user_id) on conflict do nothing;
    end loop;
  end if;

  return v_user_id;
end $$;

-- 3. Perbarui admin_update_user agar jika password diisi/direset oleh admin, must_change_password di-set kembali ke true
create or replace function public.admin_update_user(
  p_user_id uuid,
  p_full_name text,
  p_role text,
  p_class_id uuid default null,
  p_password text default null,
  p_is_proctor boolean default false,
  p_teacher_type text default null,
  p_assigned_class_ids uuid[] default null,
  p_proctor_schedule_ids uuid[] default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := lower(trim(p_role));
  v_caller_role text;
  v_cid uuid;
  v_sid uuid;
begin
  select role into v_caller_role from public.profiles where id = auth.uid() and is_active;
  if v_caller_role <> 'admin' and not exists (
    select 1 from auth.users where id = auth.uid() and email = 'admin@sekolah.id'
  ) then
    raise exception 'Hanya administrator yang diizinkan mengubah pengguna.' using errcode = '42501';
  end if;

  update public.profiles
  set full_name = p_full_name,
      role = v_role,
      is_proctor = coalesce(p_is_proctor, false),
      teacher_type = p_teacher_type
  where id = p_user_id;

  update auth.users
  set raw_user_meta_data = jsonb_build_object('full_name', p_full_name, 'role', v_role),
      updated_at = now()
  where id = p_user_id;

  if p_password is not null and length(trim(p_password)) >= 6 then
    update auth.users
    set encrypted_password = extensions.crypt(trim(p_password), extensions.gen_salt('bf')),
        updated_at = now()
    where id = p_user_id;

    -- Jika admin mereset password pengguna, paksa ganti password pada login berikutnya
    update public.profiles
    set must_change_password = true
    where id = p_user_id;
  end if;

  if v_role = 'guru' then
    if p_teacher_type = 'bidang' then
      update public.classes set homeroom_teacher_id = null where homeroom_teacher_id = p_user_id;
      delete from public.teacher_classes where teacher_id = p_user_id;
      if p_assigned_class_ids is not null and array_length(p_assigned_class_ids, 1) > 0 then
        foreach v_cid in array p_assigned_class_ids loop
          insert into public.teacher_classes (teacher_id, class_id) values (p_user_id, v_cid) on conflict do nothing;
        end loop;
      end if;
    else
      delete from public.teacher_classes where teacher_id = p_user_id;
      update public.classes set homeroom_teacher_id = null where homeroom_teacher_id = p_user_id;
      if p_class_id is not null then
        update public.classes set homeroom_teacher_id = p_user_id, homeroom_name = p_full_name where id = p_class_id;
      end if;
    end if;
  end if;

  delete from public.exam_proctors where proctor_id = p_user_id;
  if coalesce(p_is_proctor, false) and p_proctor_schedule_ids is not null and array_length(p_proctor_schedule_ids, 1) > 0 then
    foreach v_sid in array p_proctor_schedule_ids loop
      insert into public.exam_proctors (schedule_id, proctor_id) values (v_sid, p_user_id) on conflict do nothing;
    end loop;
  end if;
end $$;

grant execute on function public.admin_create_user(text, text, text, text, uuid, boolean, text, uuid[], uuid[]) to authenticated;
grant execute on function public.admin_update_user(uuid, text, text, uuid, text, boolean, text, uuid[], uuid[]) to authenticated;

