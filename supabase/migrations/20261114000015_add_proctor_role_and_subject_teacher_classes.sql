-- 20261114000015_add_proctor_role_and_subject_teacher_classes.sql
-- 1. Tambah kolom is_proctor pada profiles agar guru/staf bisa merangkap sebagai pengawas
alter table public.profiles add column if not exists is_proctor boolean not null default false;

-- 2. Tambah kolom teacher_type ('kelas' vs 'bidang') pada profiles
alter table public.profiles add column if not exists teacher_type text check (teacher_type in ('kelas', 'bidang'));

-- Defaultkan seluruh guru yang sudah ada ke 'kelas'
update public.profiles set teacher_type = 'kelas' where role = 'guru' and teacher_type is null;

-- 3. Buat tabel guru bidang mengajar kelas mana saja (teacher_classes)
create table if not exists public.teacher_classes (
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  class_id   uuid not null references public.classes(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (teacher_id, class_id)
);

create index if not exists teacher_classes_teacher_idx on public.teacher_classes(teacher_id);
create index if not exists teacher_classes_class_idx on public.teacher_classes(class_id);

alter table public.teacher_classes enable row level security;

-- Policy untuk teacher_classes:
-- Semua pengguna terautentikasi bisa membaca, admin bisa kelola
create policy "allow_select_teacher_classes" on public.teacher_classes
  for select to authenticated
  using (true);

create policy "allow_admin_manage_teacher_classes" on public.teacher_classes
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 4. Update function is_proctor di database agar memeriksa juga kolom profiles.is_proctor
create or replace function public.is_proctor(p_schedule uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active and p.is_proctor = true
  ) or exists (
    select 1 from public.exam_proctors ep
    join public.profiles p on p.id = ep.proctor_id and p.is_active
    where ep.schedule_id = p_schedule and ep.proctor_id = auth.uid()
  )
$$;

-- 5. Perbarui admin_create_user dan admin_update_user
create or replace function public.admin_create_user(
  p_email text,
  p_password text,
  p_full_name text,
  p_role text,
  p_class_id uuid default null,
  p_is_proctor boolean default false,
  p_teacher_type text default null,
  p_assigned_class_ids uuid[] default null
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

  insert into public.profiles (id, email, full_name, role, is_active, is_proctor, teacher_type)
  values (v_user_id, v_email, p_full_name, v_role, true, coalesce(p_is_proctor, false), p_teacher_type)
  on conflict (id) do update set
    full_name = excluded.full_name,
    role = excluded.role,
    is_active = true,
    is_proctor = coalesce(excluded.is_proctor, false),
    teacher_type = excluded.teacher_type;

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

  return v_user_id;
end $$;

-- Update admin_update_user
create or replace function public.admin_update_user(
  p_user_id uuid,
  p_full_name text,
  p_role text,
  p_class_id uuid default null,
  p_password text default null,
  p_is_proctor boolean default false,
  p_teacher_type text default null,
  p_assigned_class_ids uuid[] default null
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
      -- Guru kelas
      delete from public.teacher_classes where teacher_id = p_user_id;
      update public.classes set homeroom_teacher_id = null where homeroom_teacher_id = p_user_id;
      if p_class_id is not null then
        update public.classes set homeroom_teacher_id = p_user_id, homeroom_name = p_full_name where id = p_class_id;
      end if;
    end if;
  else
    delete from public.teacher_classes where teacher_id = p_user_id;
    update public.classes set homeroom_teacher_id = null where homeroom_teacher_id = p_user_id;
  end if;
end $$;

grant execute on function public.admin_create_user(text, text, text, text, uuid, boolean, text, uuid[]) to authenticated;
grant execute on function public.admin_update_user(uuid, text, text, uuid, text, boolean, text, uuid[]) to authenticated;

