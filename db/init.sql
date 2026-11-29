-- Full 17-Table PostgreSQL Schema untuk Ujian Ceria Cilik (Self-Hosted)
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
DECLARE
  v_ext_schema text;
BEGIN
  SELECT n.nspname INTO v_ext_schema
  FROM pg_extension e
  JOIN pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'pgcrypto';

  IF v_ext_schema IS NOT NULL AND v_ext_schema <> 'extensions' THEN
    EXECUTE format(
      'CREATE OR REPLACE FUNCTION extensions.crypt(text, text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $f$ SELECT %I.crypt($1, $2) $f$',
      v_ext_schema
    );
    EXECUTE format(
      'CREATE OR REPLACE FUNCTION extensions.gen_salt(text) RETURNS text LANGUAGE sql VOLATILE STRICT AS $f$ SELECT %I.gen_salt($1) $f$',
      v_ext_schema
    );
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS auth;

CREATE TABLE IF NOT EXISTS auth.users (
  instance_id uuid DEFAULT '00000000-0000-0000-0000-000000000000'::uuid,
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aud varchar(255) DEFAULT 'authenticated',
  role varchar(255) DEFAULT 'authenticated',
  email varchar(255) UNIQUE,
  encrypted_password varchar(255),
  email_confirmed_at timestamptz DEFAULT now(),
  invited_at timestamptz,
  confirmation_token varchar(255) DEFAULT '',
  confirmation_sent_at timestamptz,
  recovery_token varchar(255) DEFAULT '',
  recovery_sent_at timestamptz,
  email_change_token_new varchar(255) DEFAULT '',
  email_change varchar(255) DEFAULT '',
  email_change_sent_at timestamptz,
  last_sign_in_at timestamptz,
  raw_app_meta_data jsonb DEFAULT '{"provider":"email","providers":["email"]}'::jsonb,
  raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
  is_super_admin boolean DEFAULT false,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  phone text,
  phone_confirmed_at timestamptz,
  phone_change text DEFAULT '',
  phone_change_token varchar(255) DEFAULT '',
  phone_change_sent_at timestamptz,
  email_change_token_current varchar(255) DEFAULT '',
  email_change_confirm_status smallint DEFAULT 0,
  banned_until timestamptz,
  reauthentication_token varchar(255) DEFAULT '',
  reauthentication_sent_at timestamptz,
  is_sso_user boolean DEFAULT false,
  deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS auth.identities (
  id uuid DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  identity_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  provider text NOT NULL DEFAULT 'email',
  provider_id text NOT NULL DEFAULT '',
  last_sign_in_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  PRIMARY KEY (provider, id)
);

CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'authenticated');
$$;

CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT '{}'::jsonb;
$$;

-- Drop old 3-table schema if it lacks class_id on questions
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'questions'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'questions' AND column_name = 'class_id'
  ) THEN
    DROP TABLE IF EXISTS public.submissions CASCADE;
    DROP TABLE IF EXISTS public.questions CASCADE;
    DROP TABLE IF EXISTS public.teachers CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public."_schema_migrations" (
  "version" text NOT NULL,
  "applied_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("version")
);

CREATE TABLE IF NOT EXISTS public."app_settings" (
  "key" text NOT NULL,
  "value" jsonb NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now(),
  PRIMARY KEY ("key")
);

CREATE TABLE IF NOT EXISTS public."profiles" (
  "id" uuid NOT NULL,
  "email" text NOT NULL,
  "full_name" text NOT NULL,
  "role" text DEFAULT 'guru'::text NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "must_change_password" boolean DEFAULT true NOT NULL,
  "is_proctor" boolean DEFAULT false NOT NULL,
  "teacher_type" text,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."classes" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "grade" integer NOT NULL,
  "section" text NOT NULL,
  "name" text NOT NULL,
  "homeroom_name" text,
  "homeroom_teacher_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."subjects" (
  "id" text NOT NULL,
  "name" text NOT NULL,
  "sort_order" integer DEFAULT 0 NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."students" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "nis" text NOT NULL,
  "name" text NOT NULL,
  "class_id" uuid NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."teacher_classes" (
  "teacher_id" uuid NOT NULL,
  "class_id" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("teacher_id", "class_id")
);

CREATE TABLE IF NOT EXISTS public."teacher_subjects" (
  "teacher_id" uuid NOT NULL,
  "subject_id" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("teacher_id", "subject_id")
);

CREATE TABLE IF NOT EXISTS public."teacher_assignments" (
  "teacher_id" uuid NOT NULL,
  "class_id" uuid NOT NULL,
  "subject_id" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("teacher_id", "class_id", "subject_id")
);

CREATE TABLE IF NOT EXISTS public."questions" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "class_id" uuid NOT NULL,
  "subject_id" text NOT NULL,
  "kind" text DEFAULT 'pg'::text NOT NULL,
  "question" text NOT NULL,
  "options" text[],
  "answer" integer,
  "created_by" uuid DEFAULT auth.uid(),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "image_url" text,
  "option_images" text[],
  "answers" int4[],
  "categories" text[] DEFAULT ARRAY['Benar'::text, 'Salah'::text],
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."archived_questions" (
  "id" uuid NOT NULL,
  "class_id" uuid,
  "subject_id" text,
  "kind" text NOT NULL,
  "question" text NOT NULL,
  "options" text[],
  "categories" text[],
  "answer" integer,
  "answers" int4[],
  "image_url" text,
  "option_images" text[],
  "created_by" uuid,
  "archived_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."exam_schedules" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "class_id" uuid NOT NULL,
  "subject_id" text NOT NULL,
  "starts_at" timestamp with time zone NOT NULL,
  "ends_at" timestamp with time zone NOT NULL,
  "duration_minutes" integer NOT NULL,
  "room" text,
  "access_token" text DEFAULT ''::text NOT NULL,
  "token_rotated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."exam_proctors" (
  "schedule_id" uuid NOT NULL,
  "proctor_id" uuid NOT NULL,
  PRIMARY KEY ("schedule_id", "proctor_id")
);

CREATE TABLE IF NOT EXISTS public."exam_sessions" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "schedule_id" uuid,
  "student_id" uuid,
  "status" text DEFAULT 'active'::text NOT NULL,
  "question_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
  "answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "unlock_code" text,
  "violation_count" integer DEFAULT 0 NOT NULL,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "deadline_at" timestamp with time zone NOT NULL,
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "finished_at" timestamp with time zone,
  "mc_correct" numeric,
  "mc_total" integer,
  "essay_scores" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "final_score" integer,
  "graded_at" timestamp with time zone,
  "score_breakdown" jsonb,
  "class_id" uuid,
  "subject_id" text,
  "student_name_snapshot" text,
  "student_nis_snapshot" text,
  "class_name_snapshot" text,
  "subject_name_snapshot" text,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."exam_session_secrets" (
  "session_id" uuid NOT NULL,
  "secret_hash" text NOT NULL,
  PRIMARY KEY ("session_id")
);

CREATE TABLE IF NOT EXISTS public."violations" (
  "id" bigint NOT NULL,
  "session_id" uuid NOT NULL,
  "kind" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS public."student_login_attempts" (
  "id" bigint NOT NULL,
  "nis" text NOT NULL,
  "ip" text,
  "success" boolean NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS profiles_email_key ON public."profiles" ("email");
CREATE UNIQUE INDEX IF NOT EXISTS classes_grade_section_key ON public."classes" ("grade", "section");
CREATE UNIQUE INDEX IF NOT EXISTS students_nis_key ON public."students" ("nis");
CREATE UNIQUE INDEX IF NOT EXISTS exam_sessions_schedule_student_key ON public."exam_sessions" ("schedule_id", "student_id");
CREATE INDEX IF NOT EXISTS questions_class_subject_idx ON public."questions" ("class_id", "subject_id");
CREATE INDEX IF NOT EXISTS exam_sessions_schedule_idx ON public."exam_sessions" ("schedule_id");
CREATE INDEX IF NOT EXISTS exam_sessions_student_idx ON public."exam_sessions" ("student_id");

CREATE OR REPLACE FUNCTION public.admin_create_user(p_email text, p_password text, p_full_name text, p_role text, p_class_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.admin_create_user(p_email text, p_password text, p_full_name text, p_role text, p_class_id uuid DEFAULT NULL::uuid, p_is_proctor boolean DEFAULT false, p_teacher_type text DEFAULT NULL::text, p_assigned_class_ids uuid[] DEFAULT NULL::uuid[], p_proctor_schedule_ids uuid[] DEFAULT NULL::uuid[], p_assigned_subject_ids text[] DEFAULT NULL::text[], p_assignments jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid;
  v_role text := lower(trim(p_role));
  v_email text := lower(trim(p_email));
  v_caller_role text;
  v_cid uuid;
  v_sid uuid;
  v_sub_id text;
  v_item jsonb;
  v_primary_class_id uuid;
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

  delete from public.teacher_assignments where teacher_id = v_user_id;
  delete from public.teacher_classes where teacher_id = v_user_id;
  delete from public.teacher_subjects where teacher_id = v_user_id;
  update public.classes set homeroom_teacher_id = null where homeroom_teacher_id = v_user_id;

  if v_role = 'guru' then
    if p_assignments is not null and jsonb_typeof(p_assignments) = 'array' and jsonb_array_length(p_assignments) > 0 then
      for v_item in select * from jsonb_array_elements(p_assignments) loop
        v_cid := nullif(v_item->>'class_id', '')::uuid;
        v_sub_id := nullif(v_item->>'subject_id', '');
        if v_cid is not null and v_sub_id is not null then
          insert into public.teacher_assignments (teacher_id, class_id, subject_id)
          values (v_user_id, v_cid, v_sub_id) on conflict do nothing;
          insert into public.teacher_classes (teacher_id, class_id)
          values (v_user_id, v_cid) on conflict do nothing;
          insert into public.teacher_subjects (teacher_id, subject_id)
          values (v_user_id, v_sub_id) on conflict do nothing;
          if v_primary_class_id is null then
            v_primary_class_id := v_cid;
          end if;
        end if;
      end loop;
    else
      if p_assigned_class_ids is not null and array_length(p_assigned_class_ids, 1) > 0 then
        foreach v_cid in array p_assigned_class_ids loop
          insert into public.teacher_classes (teacher_id, class_id) values (v_user_id, v_cid) on conflict do nothing;
          if v_primary_class_id is null then v_primary_class_id := v_cid; end if;
        end loop;
      end if;
      if p_assigned_subject_ids is not null and array_length(p_assigned_subject_ids, 1) > 0 then
        foreach v_sub_id in array p_assigned_subject_ids loop
          insert into public.teacher_subjects (teacher_id, subject_id) values (v_user_id, v_sub_id) on conflict do nothing;
        end loop;
      end if;
      insert into public.teacher_assignments (teacher_id, class_id, subject_id)
      select tc.teacher_id, tc.class_id, ts.subject_id
      from public.teacher_classes tc
      join public.teacher_subjects ts on ts.teacher_id = tc.teacher_id
      where tc.teacher_id = v_user_id
      on conflict do nothing;
    end if;

    if p_teacher_type = 'kelas' then
      v_primary_class_id := coalesce(p_class_id, v_primary_class_id);
      if v_primary_class_id is not null then
        update public.classes set homeroom_teacher_id = v_user_id, homeroom_name = p_full_name where id = v_primary_class_id;
      end if;
    end if;
  end if;

  delete from public.exam_proctors where proctor_id = v_user_id;
  if coalesce(p_is_proctor, false) and p_proctor_schedule_ids is not null and array_length(p_proctor_schedule_ids, 1) > 0 then
    foreach v_sid in array p_proctor_schedule_ids loop
      insert into public.exam_proctors (schedule_id, proctor_id) values (v_sid, v_user_id) on conflict do nothing;
    end loop;
  end if;

  return v_user_id;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_create_user(p_email text, p_password text, p_full_name text, p_role text, p_class_id uuid DEFAULT NULL::uuid, p_is_proctor boolean DEFAULT false, p_teacher_type text DEFAULT NULL::text, p_assigned_class_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.admin_delete_user(p_user_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.admin_update_user(p_user_id uuid, p_full_name text, p_role text, p_class_id uuid DEFAULT NULL::uuid, p_password text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.admin_update_user(p_user_id uuid, p_full_name text, p_role text, p_class_id uuid DEFAULT NULL::uuid, p_password text DEFAULT NULL::text, p_is_proctor boolean DEFAULT false, p_teacher_type text DEFAULT NULL::text, p_assigned_class_ids uuid[] DEFAULT NULL::uuid[], p_proctor_schedule_ids uuid[] DEFAULT NULL::uuid[], p_assigned_subject_ids text[] DEFAULT NULL::text[], p_assignments jsonb DEFAULT NULL::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role text := lower(trim(p_role));
  v_caller_role text;
  v_cid uuid;
  v_sid uuid;
  v_sub_id text;
  v_item jsonb;
  v_primary_class_id uuid;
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

    update public.profiles
    set must_change_password = true
    where id = p_user_id;
  end if;

  delete from public.teacher_assignments where teacher_id = p_user_id;
  delete from public.teacher_classes where teacher_id = p_user_id;
  delete from public.teacher_subjects where teacher_id = p_user_id;
  update public.classes set homeroom_teacher_id = null where homeroom_teacher_id = p_user_id;

  if v_role = 'guru' then
    if p_assignments is not null and jsonb_typeof(p_assignments) = 'array' and jsonb_array_length(p_assignments) > 0 then
      for v_item in select * from jsonb_array_elements(p_assignments) loop
        v_cid := nullif(v_item->>'class_id', '')::uuid;
        v_sub_id := nullif(v_item->>'subject_id', '');
        if v_cid is not null and v_sub_id is not null then
          insert into public.teacher_assignments (teacher_id, class_id, subject_id)
          values (p_user_id, v_cid, v_sub_id) on conflict do nothing;
          insert into public.teacher_classes (teacher_id, class_id)
          values (p_user_id, v_cid) on conflict do nothing;
          insert into public.teacher_subjects (teacher_id, subject_id)
          values (p_user_id, v_sub_id) on conflict do nothing;
          if v_primary_class_id is null then
            v_primary_class_id := v_cid;
          end if;
        end if;
      end loop;
    else
      if p_assigned_class_ids is not null and array_length(p_assigned_class_ids, 1) > 0 then
        foreach v_cid in array p_assigned_class_ids loop
          insert into public.teacher_classes (teacher_id, class_id) values (p_user_id, v_cid) on conflict do nothing;
          if v_primary_class_id is null then v_primary_class_id := v_cid; end if;
        end loop;
      end if;
      if p_assigned_subject_ids is not null and array_length(p_assigned_subject_ids, 1) > 0 then
        foreach v_sub_id in array p_assigned_subject_ids loop
          insert into public.teacher_subjects (teacher_id, subject_id) values (p_user_id, v_sub_id) on conflict do nothing;
        end loop;
      end if;
      insert into public.teacher_assignments (teacher_id, class_id, subject_id)
      select tc.teacher_id, tc.class_id, ts.subject_id
      from public.teacher_classes tc
      join public.teacher_subjects ts on ts.teacher_id = tc.teacher_id
      where tc.teacher_id = p_user_id
      on conflict do nothing;
    end if;

    if p_teacher_type = 'kelas' then
      v_primary_class_id := coalesce(p_class_id, v_primary_class_id);
      if v_primary_class_id is not null then
        update public.classes set homeroom_teacher_id = p_user_id, homeroom_name = p_full_name where id = v_primary_class_id;
      end if;
    end if;
  end if;

  delete from public.exam_proctors where proctor_id = p_user_id;
  if coalesce(p_is_proctor, false) and p_proctor_schedule_ids is not null and array_length(p_proctor_schedule_ids, 1) > 0 then
    foreach v_sid in array p_proctor_schedule_ids loop
      insert into public.exam_proctors (schedule_id, proctor_id) values (v_sid, p_user_id) on conflict do nothing;
    end loop;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_update_user(p_user_id uuid, p_full_name text, p_role text, p_class_id uuid DEFAULT NULL::uuid, p_password text DEFAULT NULL::text, p_is_proctor boolean DEFAULT false, p_teacher_type text DEFAULT NULL::text, p_assigned_class_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.archive_question_before_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (
    select 1
    from public.exam_sessions es
    where es.status = 'finished'
      and (
        (es.class_id = old.class_id and es.subject_id = old.subject_id)
        or old.id = any(es.question_ids)
      )
  ) then
    insert into public.archived_questions (
      id,
      class_id,
      subject_id,
      kind,
      question,
      options,
      categories,
      answer,
      answers,
      image_url,
      option_images,
      created_by,
      archived_at
    )
    values (
      old.id,
      old.class_id,
      old.subject_id,
      old.kind,
      old.question,
      old.options,
      old.categories,
      old.answer,
      old.answers,
      old.image_url,
      old.option_images,
      old.created_by,
      now()
    )
    on conflict (id) do update set
      class_id = excluded.class_id,
      subject_id = excluded.subject_id,
      kind = excluded.kind,
      question = excluded.question,
      options = excluded.options,
      categories = excluded.categories,
      answer = excluded.answer,
      answers = excluded.answers,
      image_url = excluded.image_url,
      option_images = excluded.option_images,
      archived_at = now();
  end if;

  return old;
end $function$;

CREATE OR REPLACE FUNCTION public.can_view_schedule(p_schedule uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (select public.is_admin())
      or public.is_proctor(p_schedule)
      or exists (
        select 1
        from public.exam_schedules s
        where s.id = p_schedule
          and (public.is_homeroom(s.class_id) or public.is_teacher_of_class(s.class_id))
      )
$function$;

CREATE OR REPLACE FUNCTION public.check_exam_proctor_conflict()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_new_starts_at timestamptz;
  v_new_ends_at timestamptz;
  conflict_item record;
begin
  -- Ambil waktu mulai dan selesai jadwal ujian yang baru akan ditugaskan
  select starts_at, ends_at
    into v_new_starts_at, v_new_ends_at
    from public.exam_schedules
   where id = NEW.schedule_id;

  if v_new_starts_at is null or v_new_ends_at is null then
    return NEW;
  end if;

  -- Periksa apakah pengawas ini sudah memiliki tugas di jadwal ujian lain yang bertabrakan waktunya
  select ep.schedule_id, c.name as class_name, sub.name as subject_name, s.room, s.starts_at, s.ends_at
    into conflict_item
    from public.exam_proctors ep
    join public.exam_schedules s on s.id = ep.schedule_id
    left join public.classes c on c.id = s.class_id
    left join public.subjects sub on sub.id = s.subject_id
   where ep.proctor_id = NEW.proctor_id
     and ep.schedule_id <> NEW.schedule_id
     and (v_new_starts_at < s.ends_at and v_new_ends_at > s.starts_at)
   limit 1;

  if conflict_item.schedule_id is not null then
    raise exception 'Bentrok Jadwal Pengawas: Pengawas ini sudah dijadwalkan mengawasi Kelas % (%) pada jam yang sama (1 pengawas hanya bisa mengawasi 1 kelas dalam satu waktu).',
      coalesce(conflict_item.class_name, '-'), coalesce(conflict_item.subject_name, 'Ujian');
  end if;

  return NEW;
end;
$function$;

CREATE OR REPLACE FUNCTION public.check_exam_schedule_conflict()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  conflict_item record;
begin
  if new.ends_at <= new.starts_at then
    raise exception 'Waktu berakhir ujian harus lebih besar dari waktu mulai.';
  end if;

  -- 1. Cek bentrok ruangan yang sama pada rentang jam yang bersinggungan
  if new.room is not null and trim(new.room) <> '' then
    select s.id, s.room, sub.name as subject_name, c.name as class_name
      into conflict_item
      from public.exam_schedules s
      left join public.subjects sub on sub.id = s.subject_id
      left join public.classes c on c.id = s.class_id
     where s.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
       and lower(trim(s.room)) = lower(trim(new.room))
       and (new.starts_at < s.ends_at and new.ends_at > s.starts_at)
     limit 1;

    if conflict_item.id is not null then
      raise exception 'Bentrok Ruangan: Ruangan "%" sudah digunakan untuk ujian % (Kelas %) pada jam tersebut.',
        new.room, coalesce(conflict_item.subject_name, 'Mapel Lain'), coalesce(conflict_item.class_name, '');
    end if;
  end if;

  -- 2. Cek bentrok kelas yang sama pada rentang jam yang bersinggungan
  select s.id, sub.name as subject_name, c.name as class_name
    into conflict_item
    from public.exam_schedules s
    left join public.subjects sub on sub.id = s.subject_id
    left join public.classes c on c.id = s.class_id
   where s.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
     and s.class_id = new.class_id
     and (new.starts_at < s.ends_at and new.ends_at > s.starts_at)
   limit 1;

  if conflict_item.id is not null then
    raise exception 'Bentrok Jadwal Kelas: Kelas % sudah memiliki jadwal ujian % pada rentang jam tersebut.',
      coalesce(conflict_item.class_name, ''), coalesce(conflict_item.subject_name, 'Mapel Lain');
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.cleanup_orphan_archived_questions_on_session_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if old.status = 'finished' and old.question_ids is not null and cardinality(old.question_ids) > 0 then
    delete from public.archived_questions aq
    where aq.id = any(old.question_ids)
      and not exists (
        select 1
        from public.exam_sessions es2
        where es2.status = 'finished'
          and aq.id = any(es2.question_ids)
      );
  end if;
  return old;
end $function$;

CREATE OR REPLACE FUNCTION public.cleanup_unfinished_sessions_on_schedule_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  delete from public.exam_sessions
  where schedule_id = old.id
    and status <> 'finished';
  return old;
end $function$;

CREATE OR REPLACE FUNCTION public.cleanup_unfinished_sessions_on_student_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  delete from public.exam_sessions
  where student_id = old.id
    and status <> 'finished';
  return old;
end $function$;

CREATE OR REPLACE FUNCTION public.complete_forced_password_change()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Tidak terautentikasi.' using errcode = '42501';
  end if;

  update public.profiles
  set must_change_password = false
  where id = v_uid;

  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.exam_schedules_default_proctor()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t uuid;
begin
  select homeroom_teacher_id into t from public.classes where id = new.class_id;
  if t is not null then
    insert into public.exam_proctors (schedule_id, proctor_id) values (new.id, t) on conflict do nothing;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.exam_schedules_set_token()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.access_token is null or new.access_token = '' then
    new.access_token := public.random_token(6);
    new.token_rotated_at := now();
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.finish_student_exam_fast(p_secret_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sess record;
  v_q record;
  v_ans jsonb;
  v_ans_text text;
  v_pg_correct numeric := 0;
  v_pg_total numeric := 0;
  v_pg_count int := 0;
  v_mc_k_correct numeric := 0;
  v_mc_k_total numeric := 0;
  v_mc_k_count int := 0;
  v_kat_correct numeric := 0;
  v_kat_total numeric := 0;
  v_kat_count int := 0;
  v_esai_count int := 0;
  v_esai_sum numeric := 0;
  v_esai_graded_count int := 0;
  v_initial_essay_scores jsonb := '{}'::jsonb;
  v_existing_essay_val jsonb;
  v_key_arr int[];
  v_total_keys int;
  v_correct_picks int;
  v_wrong_picks int;
  v_total_stmts int;
  v_stmt_correct int;
  v_stmt_val jsonb;
  v_stmt_text text;
  v_i int;
  v_breakdown jsonb := '{}'::jsonb;
  v_mc_correct numeric;
  v_mc_total numeric;
  v_has_essay boolean;
  v_final_score int;
  v_now timestamptz := now();
begin
  select
    es.id,
    es.status,
    es.question_ids,
    es.answers,
    es.essay_scores,
    es.mc_correct,
    es.mc_total,
    es.final_score,
    es.score_breakdown
  into v_sess
  from public.exam_session_secrets sec
  join public.exam_sessions es on es.id = sec.session_id
  where sec.secret_hash = p_secret_hash
  limit 1;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Sesi tidak valid.');
  end if;

  if v_sess.status = 'finished' then
    return jsonb_build_object(
      'success', true,
      'mcCorrect', v_sess.mc_correct,
      'mcTotal', v_sess.mc_total,
      'score', v_sess.final_score,
      'scoreBreakdown', v_sess.score_breakdown
    );
  end if;

  -- Hitung nilai seluruh jenis soal (pg, mc, kategori, esai)
  if v_sess.question_ids is not null and cardinality(v_sess.question_ids) > 0 then
    for v_q in
      select q.id, q.kind, q.answer, q.answers
      from public.questions q
      where q.id = any(v_sess.question_ids)
    loop
      v_ans := coalesce(v_sess.answers, '{}'::jsonb) -> (v_q.id::text);

      if v_q.kind = 'pg' then
        v_pg_count := v_pg_count + 1;
        v_pg_total := v_pg_total + 1;
        if v_ans is not null and jsonb_typeof(v_ans) <> 'null' then
          v_ans_text := trim(v_ans #>> '{}');
          if v_ans_text ~ '^-?[0-9]+(\.[0-9]+)?$' and v_q.answer is not null and v_ans_text::numeric = v_q.answer then
            v_pg_correct := v_pg_correct + 1;
          end if;
        end if;

      elsif v_q.kind = 'mc' then
        v_mc_k_count := v_mc_k_count + 1;
        select coalesce(array_agg(distinct x), '{}'::int[])
        into v_key_arr
        from unnest(coalesce(v_q.answers, '{}'::int[])) as x;

        v_total_keys := coalesce(cardinality(v_key_arr), 0);
        v_mc_k_total := v_mc_k_total + (case when v_total_keys > 0 then v_total_keys else 1 end);

        if v_ans is not null and jsonb_typeof(v_ans) = 'array' and v_total_keys > 0 then
          select
            count(*) filter (where val = any(v_key_arr)),
            count(*) filter (where not (val = any(v_key_arr)))
          into v_correct_picks, v_wrong_picks
          from (
            select distinct (elem)::int as val
            from jsonb_array_elements_text(v_ans) as elem
            where elem ~ '^-?[0-9]+$'
          ) s;
          v_mc_k_correct := v_mc_k_correct + greatest(0, coalesce(v_correct_picks, 0) - coalesce(v_wrong_picks, 0));
        end if;

      elsif v_q.kind = 'kategori' then
        v_kat_count := v_kat_count + 1;
        v_total_stmts := coalesce(array_length(v_q.answers, 1), 0);
        v_kat_total := v_kat_total + (case when v_total_stmts > 0 then v_total_stmts else 1 end);

        if v_total_stmts > 0 and v_ans is not null and jsonb_typeof(v_ans) in ('array', 'object') then
          v_stmt_correct := 0;
          for v_i in 0..(v_total_stmts - 1) loop
            if jsonb_typeof(v_ans) = 'array' then
              v_stmt_val := v_ans -> v_i;
            else
              v_stmt_val := v_ans -> (v_i::text);
            end if;
            if v_stmt_val is not null and jsonb_typeof(v_stmt_val) <> 'null' then
              v_stmt_text := trim(v_stmt_val #>> '{}');
              if v_stmt_text ~ '^-?[0-9]+$' and v_stmt_text::int = v_q.answers[v_i + 1] then
                v_stmt_correct := v_stmt_correct + 1;
              end if;
            end if;
          end loop;
          v_kat_correct := v_kat_correct + v_stmt_correct;
        end if;

      elsif v_q.kind = 'esai' then
        v_esai_count := v_esai_count + 1;
        v_existing_essay_val := coalesce(v_sess.essay_scores, '{}'::jsonb) -> (v_q.id::text);
        if v_existing_essay_val is not null and jsonb_typeof(v_existing_essay_val) <> 'null' then
          v_initial_essay_scores := v_initial_essay_scores || jsonb_build_object(v_q.id::text, v_existing_essay_val);
          if trim(v_existing_essay_val #>> '{}') ~ '^-?[0-9]+(\.[0-9]+)?$' then
            v_esai_graded_count := v_esai_graded_count + 1;
            v_esai_sum := v_esai_sum + (v_existing_essay_val #>> '{}')::numeric;
          end if;
        else
          v_initial_essay_scores := v_initial_essay_scores || jsonb_build_object(v_q.id::text, null);
        end if;
      end if;
    end loop;
  end if;

  if v_pg_count > 0 then
    v_breakdown := v_breakdown || jsonb_build_object(
      'pg', jsonb_build_object(
        'correct', round(v_pg_correct * 100) / 100,
        'total', v_pg_total,
        'count', v_pg_count,
        'score', case when v_pg_total > 0 then round((v_pg_correct / v_pg_total) * 100)::int else 0 end
      )
    );
  end if;

  if v_mc_k_count > 0 then
    v_breakdown := v_breakdown || jsonb_build_object(
      'mc', jsonb_build_object(
        'correct', round(v_mc_k_correct * 100) / 100,
        'total', v_mc_k_total,
        'count', v_mc_k_count,
        'score', case when v_mc_k_total > 0 then round((v_mc_k_correct / v_mc_k_total) * 100)::int else 0 end
      )
    );
  end if;

  if v_kat_count > 0 then
    v_breakdown := v_breakdown || jsonb_build_object(
      'kategori', jsonb_build_object(
        'correct', round(v_kat_correct * 100) / 100,
        'total', v_kat_total,
        'count', v_kat_count,
        'score', case when v_kat_total > 0 then round((v_kat_correct / v_kat_total) * 100)::int else 0 end
      )
    );
  end if;

  if v_esai_count > 0 then
    v_breakdown := v_breakdown || jsonb_build_object(
      'esai', jsonb_build_object(
        'correct', round(v_esai_sum * 100) / 100,
        'total', v_esai_count * 100,
        'count', v_esai_count,
        'score', case when v_esai_graded_count = v_esai_count then round(v_esai_sum / v_esai_count)::int else null end
      )
    );
  end if;

  v_mc_correct := round((v_pg_correct + v_mc_k_correct + v_kat_correct) * 100) / 100;
  v_mc_total := v_pg_total + v_mc_k_total + v_kat_total;
  v_has_essay := v_esai_count > 0;
  v_final_score := case
    when v_has_essay then null
    when v_mc_total > 0 then round((v_mc_correct / v_mc_total) * 100)::int
    else 0
  end;

  update public.exam_sessions
  set
    status = 'finished',
    mc_correct = v_mc_correct,
    mc_total = v_mc_total,
    essay_scores = v_initial_essay_scores,
    final_score = v_final_score,
    score_breakdown = v_breakdown,
    finished_at = v_now
  where id = v_sess.id;

  return jsonb_build_object(
    'success', true,
    'mcCorrect', v_mc_correct,
    'mcTotal', v_mc_total,
    'score', v_final_score,
    'scoreBreakdown', v_breakdown
  );
end $function$;

CREATE OR REPLACE FUNCTION public.fn_sync_exam_proctor_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists (select 1 from public.exam_proctors where proctor_id = OLD.proctor_id) then
    update public.profiles
    set is_proctor = false
    where id = OLD.proctor_id and is_proctor is true;
  end if;
  return OLD;
end;
$function$;

CREATE OR REPLACE FUNCTION public.fn_sync_exam_proctor_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.profiles
  set is_proctor = true
  where id = NEW.proctor_id and (is_proctor is false or is_proctor is null);
  return NEW;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_student_session_status_fast(p_secret_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rec record;
  v_effective_deadline timestamptz;
  v_q_fp text;
begin
  select
    es.id,
    es.status,
    es.schedule_id,
    es.student_id,
    es.deadline_at,
    es.last_seen_at,
    st.class_id as student_class_id,
    st.is_active as student_is_active,
    sch.ends_at as schedule_ends_at,
    sch.duration_minutes as schedule_duration_minutes,
    sch.subject_id as schedule_subject_id
  into v_rec
  from public.exam_session_secrets sec
  join public.exam_sessions es on es.id = sec.session_id
  left join public.students st on st.id = es.student_id
  left join public.exam_schedules sch on sch.id = es.schedule_id
  where sec.secret_hash = p_secret_hash
  limit 1;

  if not found then
    return jsonb_build_object(
      'valid', false,
      'sessionInvalidated', true,
      'error', 'Sesi telah berakhir atau tidak sah. Silakan login kembali.'
    );
  end if;

  -- Jika sesi belum selesai namun jadwal/akun telah dihapus atau dinonaktifkan, bersihkan segera
  if v_rec.status <> 'finished' and (
    v_rec.schedule_id is null
    or v_rec.student_id is null
    or v_rec.schedule_ends_at is null
    or coalesce(v_rec.student_is_active, false) = false
  ) then
    delete from public.exam_sessions
    where id = v_rec.id
      and status <> 'finished';
    return jsonb_build_object(
      'valid', false,
      'sessionInvalidated', true,
      'error', 'Sesi ujian telah dihentikan karena jadwal ujian atau akun siswa sudah dihapus.'
    );
  end if;

  v_effective_deadline := coalesce(v_rec.schedule_ends_at, v_rec.deadline_at);

  -- Update last_seen_at maksimal 1x per 60 detik (atau sinkronkan deadline bila berubah)
  if v_rec.status <> 'finished' and (
    v_rec.last_seen_at is null
    or v_rec.last_seen_at < now() - interval '60 seconds'
    or (
      v_effective_deadline is not null
      and (v_rec.deadline_at is null or abs(extract(epoch from (v_effective_deadline - v_rec.deadline_at))) > 1)
    )
  ) then
    update public.exam_sessions
    set
      last_seen_at = case
        when last_seen_at is null or last_seen_at < now() - interval '60 seconds' then now()
        else last_seen_at
      end,
      deadline_at = coalesce(v_effective_deadline, deadline_at)
    where id = v_rec.id
      and status <> 'finished';
  end if;

  -- Hitung fingerprint daftar soal secara ringan (hanya saat sesi belum selesai)
  if v_rec.status <> 'finished' and v_rec.student_class_id is not null and v_rec.schedule_subject_id is not null then
    select
      count(*)::text
      || ':'
      || coalesce(extract(epoch from max(coalesce(updated_at, created_at)))::text, '0')
      || ':'
      || coalesce(extract(epoch from max(created_at))::text, '0')
    into v_q_fp
    from public.questions
    where class_id = v_rec.student_class_id
      and subject_id = v_rec.schedule_subject_id;
  end if;

  return jsonb_build_object(
    'valid', true,
    'status', v_rec.status,
    'deadlineAt', v_effective_deadline,
    'durationMinutes', coalesce(v_rec.schedule_duration_minutes, 60),
    'serverNow', now(),
    'questionsFingerprint', v_q_fp
  );
end $function$;

CREATE OR REPLACE FUNCTION public.grade_session(p_session uuid, p_scores jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  sess public.exam_sessions;
  cls uuid;
  essay_total numeric := 0;
  essay_n int := 0;
  k text; v numeric;
  result int;
begin
  select * into sess from public.exam_sessions where id = p_session;
  if sess.id is null then raise exception 'Sesi tidak ditemukan'; end if;
  select class_id into cls from public.exam_schedules where id = sess.schedule_id;
  if not (public.is_admin() or public.is_homeroom(cls)) then
    raise exception 'Tidak diizinkan' using errcode = '42501';
  end if;
  if sess.status <> 'finished' then raise exception 'Ujian belum selesai'; end if;

  for k, v in select key, value::numeric from jsonb_each_text(p_scores) loop
    if v < 0 or v > 100 then raise exception 'Nilai harus 0-100'; end if;
    essay_total := essay_total + v;
    essay_n := essay_n + 1;
  end loop;

  if coalesce(sess.mc_total, 0) + essay_n = 0 then
    result := 0;
  else
    result := round((coalesce(sess.mc_correct, 0) * 100 + essay_total) / (coalesce(sess.mc_total, 0) + essay_n));
  end if;

  update public.exam_sessions
     set essay_scores = p_scores, final_score = result, graded_at = now()
   where id = p_session;
  return result;
end $function$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  raw_role text;
  user_full_name text;
begin
  user_full_name := coalesce(
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'name',
    split_part(new.email, '@', 1)
  );
  
  -- Jika email admin tertentu atau ada metadata role
  raw_role := coalesce(new.raw_user_meta_data->>'role', 'guru');
  if raw_role not in ('admin', 'guru', 'pegawai') then
    raw_role := 'guru';
  end if;

  insert into public.profiles (id, email, full_name, role, is_active)
  values (new.id, new.email, user_full_name, raw_role, true)
  on conflict (id) do update
  set email = excluded.email,
      full_name = coalesce(public.profiles.full_name, excluded.full_name);

  -- Pasangkan otomatis ke wali kelas jika namanya cocok di tabel classes
  update public.classes
  set homeroom_teacher_id = new.id
  where homeroom_teacher_id is null
    and lower(trim(homeroom_name)) = lower(trim(user_full_name));

  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select public.my_role()) = 'admin', false)
$function$;

CREATE OR REPLACE FUNCTION public.is_homeroom(p_class uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.classes c
    join public.profiles p on p.id = c.homeroom_teacher_id and p.is_active
    where c.id = p_class
      and c.homeroom_teacher_id = (select auth.uid())
  )
$function$;

CREATE OR REPLACE FUNCTION public.is_proctor(p_schedule uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.is_active
      and p.is_proctor = true
  )
  or exists (
    select 1
    from public.exam_proctors ep
    join public.profiles p on p.id = ep.proctor_id and p.is_active
    where ep.schedule_id = p_schedule
      and ep.proctor_id = (select auth.uid())
  )
$function$;

CREATE OR REPLACE FUNCTION public.is_teacher_of_class(p_class uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.classes c
    join public.profiles p on p.id = c.homeroom_teacher_id and p.is_active
    where c.id = p_class
      and c.homeroom_teacher_id = (select auth.uid())
  )
  or exists (
    select 1
    from public.teacher_assignments ta
    join public.profiles p on p.id = ta.teacher_id and p.is_active
    where ta.class_id = p_class
      and ta.teacher_id = (select auth.uid())
  )
  or exists (
    select 1
    from public.teacher_classes tc
    join public.profiles p on p.id = tc.teacher_id and p.is_active
    where tc.class_id = p_class
      and tc.teacher_id = (select auth.uid())
  )
  or exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.is_active
      and p.role = 'guru'
      and not exists (select 1 from public.classes where homeroom_teacher_id = (select auth.uid()))
      and not exists (select 1 from public.teacher_classes where teacher_id = (select auth.uid()))
      and not exists (select 1 from public.teacher_assignments where teacher_id = (select auth.uid()))
  )
$function$;

CREATE OR REPLACE FUNCTION public.login_student_fast(p_nis text, p_token text, p_secret_hash text, p_client_ip text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_failed_count int;
  v_student record;
  v_sched record;
  v_has_any_sched boolean := false;
  v_sess record;
  v_effective_deadline timestamptz;
  v_q_ids uuid[];
  v_synced_ids uuid[];
  v_questions jsonb := '[]'::jsonb;
  v_q_fp text;
  v_now timestamptz := now();
begin
  select count(*)
  into v_failed_count
  from public.student_login_attempts
  where nis = p_nis
    and success = false
    and created_at >= v_now - interval '5 minutes';

  if coalesce(v_failed_count, 0) >= 10 then
    return jsonb_build_object(
      'success', false,
      'error', 'Terlalu banyak percobaan login gagal untuk NIS ini. Harap tunggu beberapa menit sebelum mencoba lagi.'
    );
  end if;

  select
    st.id, st.nis, st.name, st.class_id, st.is_active,
    c.name as class_name, c.grade as class_grade
  into v_student
  from public.students st
  left join public.classes c on c.id = st.class_id
  where st.nis = p_nis
  limit 1;

  if not found then
    select
      st.id, st.nis, st.name, st.class_id, st.is_active,
      c.name as class_name, c.grade as class_grade
    into v_student
    from public.students st
    left join public.classes c on c.id = st.class_id
    where lower(st.nis) = lower(p_nis)
    limit 1;
  end if;

  if not found then
    return jsonb_build_object(
      'success', false,
      'error', 'NIS tidak ditemukan. Periksa kembali NIS Anda.'
    );
  end if;

  if not coalesce(v_student.is_active, false) then
    return jsonb_build_object(
      'success', false,
      'inactiveStudent', true,
      'error', 'kamu tidak bisa mengikuti ujian, silahkan hubungi pengawas'
    );
  end if;

  select exists (
    select 1
    from public.exam_schedules
    where class_id = v_student.class_id
      and starts_at <= v_now
      and ends_at >= v_now
  )
  into v_has_any_sched;

  if not v_has_any_sched then
    return jsonb_build_object(
      'success', false,
      'error', 'Tidak ada jadwal ujian yang sedang aktif untuk kelas Anda saat ini.'
    );
  end if;

  select
    sch.id, sch.access_token, sch.starts_at, sch.ends_at, sch.duration_minutes, sch.subject_id, sch.room,
    sub.name as subject_name
  into v_sched
  from public.exam_schedules sch
  left join public.subjects sub on sub.id = sch.subject_id
  where sch.class_id = v_student.class_id
    and sch.starts_at <= v_now
    and sch.ends_at >= v_now
    and upper(sch.access_token) = upper(p_token)
  limit 1;

  if not found then
    insert into public.student_login_attempts (nis, ip, success)
    values (p_nis, p_client_ip, false);

    return jsonb_build_object(
      'success', false,
      'error', 'Token akses ujian salah atau sudah berganti. Minta token ke pengawas.'
    );
  end if;

  v_effective_deadline := coalesce(
    v_sched.ends_at,
    v_now + make_interval(mins => coalesce(v_sched.duration_minutes, 60))
  );

  select
    id, student_id, schedule_id, status, question_ids, answers, essay_scores,
    violation_count, deadline_at, last_seen_at, mc_correct, mc_total, final_score, score_breakdown
  into v_sess
  from public.exam_sessions
  where schedule_id = v_sched.id
    and student_id = v_student.id
  limit 1;

  if not found then
    if v_effective_deadline <= v_now then
      return jsonb_build_object(
        'success', false,
        'error', 'Waktu ujian untuk jadwal ini telah berakhir.'
      );
    end if;

    select coalesce(array_agg(q.id), '{}'::uuid[])
    into v_q_ids
    from (
      select id
      from public.questions
      where class_id = v_student.class_id
        and subject_id = v_sched.subject_id
      order by
        case kind
          when 'pg' then 1
          when 'mc' then 2
          when 'kategori' then 3
          when 'esai' then 4
          else 99
        end,
        random()
    ) q;

    insert into public.exam_sessions (
      schedule_id, student_id, status, question_ids, answers, violation_count, deadline_at, last_seen_at
    )
    values (
      v_sched.id, v_student.id, 'active', v_q_ids, '{}'::jsonb, 0, v_effective_deadline, v_now
    )
    on conflict (schedule_id, student_id) do nothing;

    select
      id, student_id, schedule_id, status, question_ids, answers, essay_scores,
      violation_count, deadline_at, last_seen_at, mc_correct, mc_total, final_score, score_breakdown
    into v_sess
    from public.exam_sessions
    where schedule_id = v_sched.id
      and student_id = v_student.id
    limit 1;

    if not found then
      return jsonb_build_object(
        'success', false,
        'error', 'Gagal membuat sesi ujian. Silakan coba lagi.'
      );
    end if;
  end if;

  v_q_ids := coalesce(v_sess.question_ids, '{}'::uuid[]);

  if v_sess.status <> 'finished' then
    with bank as (
      select id, created_at
      from public.questions
      where class_id = v_student.class_id
        and subject_id = v_sched.subject_id
    ),
    kept as (
      select u.qid, u.ord
      from unnest(v_q_ids) with ordinality as u(qid, ord)
      join bank b on b.id = u.qid
    ),
    added as (
      select b.id as qid,
             (select coalesce(max(ord), 0) from kept) + row_number() over (order by b.created_at asc, b.id asc) as ord
      from bank b
      where not exists (select 1 from kept k where k.qid = b.id)
    ),
    merged as (
      select qid, ord from kept
      union all
      select qid, ord from added
    )
    select coalesce(array_agg(qid order by ord), '{}'::uuid[])
    into v_synced_ids
    from merged;

    if v_synced_ids is distinct from v_q_ids
       or v_sess.deadline_at is null
       or abs(extract(epoch from (v_effective_deadline - v_sess.deadline_at))) > 1
       or v_sess.last_seen_at is null
       or v_sess.last_seen_at < v_now - interval '60 seconds'
    then
      v_q_ids := v_synced_ids;
      update public.exam_sessions
      set
        question_ids = v_q_ids,
        deadline_at = v_effective_deadline,
        last_seen_at = case
          when last_seen_at is null or last_seen_at < v_now - interval '60 seconds' then v_now
          else last_seen_at
        end
      where id = v_sess.id;
    end if;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', q.id,
          'kind', q.kind,
          'question', q.question,
          'options', q.options,
          'categories', q.categories,
          'image_url', q.image_url,
          'option_images', q.option_images
        )
        order by u.ord
      ),
      '[]'::jsonb
    )
    into v_questions
    from unnest(v_q_ids) with ordinality as u(qid, ord)
    join public.questions q on q.id = u.qid;

    select
      count(*)::text
      || ':'
      || coalesce(extract(epoch from max(coalesce(updated_at, created_at)))::text, '0')
      || ':'
      || coalesce(extract(epoch from max(created_at))::text, '0')
    into v_q_fp
    from public.questions
    where class_id = v_student.class_id
      and subject_id = v_sched.subject_id;
  else
    -- Sesi SUDAH selesai: baca dari questions aktif, fallback ke archived_questions jika soal sudah dihapus
    with combined_q as (
      select id, kind, question, options, categories, answer, answers, image_url, option_images
      from public.questions
      where id = any(v_q_ids)
      union all
      select aq.id, aq.kind, aq.question, aq.options, aq.categories, aq.answer, aq.answers, aq.image_url, aq.option_images
      from public.archived_questions aq
      where aq.id = any(v_q_ids)
        and not exists (select 1 from public.questions q2 where q2.id = aq.id)
    )
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', cq.id,
          'kind', cq.kind,
          'question', cq.question,
          'options', cq.options,
          'categories', cq.categories,
          'answer', cq.answer,
          'answers', cq.answers,
          'image_url', cq.image_url,
          'option_images', cq.option_images
        )
        order by u.ord
      ),
      '[]'::jsonb
    )
    into v_questions
    from unnest(v_q_ids) with ordinality as u(qid, ord)
    join combined_q cq on cq.id = u.qid;
  end if;

  insert into public.exam_session_secrets (session_id, secret_hash)
  values (v_sess.id, p_secret_hash)
  on conflict (session_id)
  do update set secret_hash = excluded.secret_hash;

  insert into public.student_login_attempts (nis, ip, success)
  values (p_nis, p_client_ip, true);

  return jsonb_build_object(
    'success', true,
    'questionsFingerprint', v_q_fp,
    'sessionInfo', jsonb_build_object(
      'sessionId', v_sess.id,
      'studentId', v_student.id,
      'studentName', coalesce(v_student.name, ''),
      'nis', coalesce(v_student.nis, ''),
      'classId', coalesce(v_student.class_id::text, ''),
      'className', coalesce(v_student.class_name, ''),
      'grade', coalesce(v_student.class_grade, 1),
      'scheduleId', v_sched.id,
      'subjectId', coalesce(v_sched.subject_id, ''),
      'subjectName', coalesce(v_sched.subject_name, v_sched.subject_id, ''),
      'room', v_sched.room,
      'durationMinutes', coalesce(v_sched.duration_minutes, 60),
      'deadlineAt', v_effective_deadline,
      'serverNow', v_now,
      'status', v_sess.status,
      'answers', coalesce(v_sess.answers, '{}'::jsonb),
      'essayScores', v_sess.essay_scores,
      'violationCount', coalesce(v_sess.violation_count, 0),
      'mcCorrect', v_sess.mc_correct,
      'mcTotal', v_sess.mc_total,
      'finalScore', v_sess.final_score,
      'scoreBreakdown', v_sess.score_breakdown,
      'questions', v_questions
    )
  );
end $function$;

CREATE OR REPLACE FUNCTION public.merge_student_answer(p_session_id uuid, p_question_id text, p_answer jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_updated int;
begin
  update public.exam_sessions
  set
    answers = coalesce(answers, '{}'::jsonb) || jsonb_build_object(p_question_id, p_answer),
    last_seen_at = case
      when last_seen_at is null or last_seen_at < now() - interval '60 seconds' then now()
      else last_seen_at
    end
  where id = p_session_id
    and status = 'active';

  get diagnostics v_updated = row_count;
  return v_updated > 0;
end $function$;

CREATE OR REPLACE FUNCTION public.my_role()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select role
  from public.profiles
  where id = (select auth.uid())
    and is_active
$function$;

CREATE OR REPLACE FUNCTION public.proctor_unlock(p_session uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s uuid;
begin
  select schedule_id into s from public.exam_sessions where id = p_session;
  if s is null or not (public.is_admin() or public.is_proctor(s)) then
    raise exception 'Tidak diizinkan' using errcode = '42501';
  end if;
  update public.exam_sessions set status = 'active', unlock_code = null
   where id = p_session and status = 'locked';
end $function$;

CREATE OR REPLACE FUNCTION public.random_token(len integer DEFAULT 6)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- tanpa O/0/I/1
  result text := '';
  bytes bytea := extensions.gen_random_bytes(len);
begin
  for i in 0 .. len - 1 loop
    result := result || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
  end loop;
  return result;
end $function$;

CREATE OR REPLACE FUNCTION public.regenerate_unlock_code(p_session uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s uuid; t text;
begin
  select schedule_id into s from public.exam_sessions where id = p_session;
  if s is null or not (public.is_admin() or public.is_proctor(s)) then
    raise exception 'Tidak diizinkan' using errcode = '42501';
  end if;
  t := public.random_token(6);
  update public.exam_sessions set unlock_code = t where id = p_session and status = 'locked';
  return t;
end $function$;

CREATE OR REPLACE FUNCTION public.rotate_access_token(p_schedule uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t text;
begin
  if not (public.is_admin() or public.is_proctor(p_schedule)) then
    raise exception 'Tidak diizinkan' using errcode = '42501';
  end if;
  t := public.random_token(6);
  update public.exam_schedules set access_token = t, token_rotated_at = now() where id = p_schedule;
  return t;
end $function$;

CREATE OR REPLACE FUNCTION public.save_student_answer_fast(p_secret_hash text, p_question_id text, p_answer jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rec record;
  v_effective_deadline timestamptz;
  v_updated int;
begin
  select
    es.id,
    es.status,
    es.schedule_id,
    es.student_id,
    es.question_ids,
    es.deadline_at,
    sch.ends_at as schedule_ends_at
  into v_rec
  from public.exam_session_secrets sec
  join public.exam_sessions es on es.id = sec.session_id
  left join public.exam_schedules sch on sch.id = es.schedule_id
  where sec.secret_hash = p_secret_hash
  limit 1;

  if not found then
    return jsonb_build_object('success', false, 'sessionInvalidated', true, 'error', 'Sesi tidak valid.');
  end if;

  if v_rec.status <> 'finished' and (v_rec.schedule_id is null or v_rec.student_id is null or v_rec.schedule_ends_at is null) then
    delete from public.exam_sessions where id = v_rec.id and status <> 'finished';
    return jsonb_build_object('success', false, 'sessionInvalidated', true, 'error', 'Jadwal ujian atau akun siswa telah dihapus.');
  end if;

  if v_rec.status <> 'active' then
    return jsonb_build_object('success', false, 'error', 'Sesi ujian sedang terkunci atau sudah selesai.');
  end if;

  v_effective_deadline := coalesce(v_rec.schedule_ends_at, v_rec.deadline_at);

  -- Toleransi clock drift & flush akhir 15 detik
  if v_effective_deadline is not null and now() > v_effective_deadline + interval '15 seconds' then
    return jsonb_build_object('success', false, 'error', 'Waktu ujian telah berakhir.');
  end if;

  if v_rec.question_ids is not null and not (p_question_id = any(v_rec.question_ids::text[])) then
    return jsonb_build_object('success', false, 'error', 'Soal tidak terdaftar pada sesi ujian ini.');
  end if;

  update public.exam_sessions
  set
    answers = coalesce(answers, '{}'::jsonb) || jsonb_build_object(p_question_id, p_answer),
    last_seen_at = case
      when last_seen_at is null or last_seen_at < now() - interval '60 seconds' then now()
      else last_seen_at
    end
  where id = v_rec.id
    and status = 'active';

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    return jsonb_build_object('success', false, 'error', 'Sesi ujian sedang terkunci atau sudah selesai.');
  end if;

  return jsonb_build_object('success', true);
end $function$;

CREATE OR REPLACE FUNCTION public.sync_exam_session_snapshots()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_student_name text;
  v_student_nis text;
  v_student_class_id uuid;
  v_sched_class_id uuid;
  v_sched_subject_id text;
  v_class_name text;
  v_subject_name text;
begin
  if new.student_id is not null then
    select name, nis, class_id
      into v_student_name, v_student_nis, v_student_class_id
    from public.students
    where id = new.student_id;

    new.student_name_snapshot := coalesce(v_student_name, new.student_name_snapshot);
    new.student_nis_snapshot := coalesce(v_student_nis, new.student_nis_snapshot);
  end if;

  if new.schedule_id is not null then
    select class_id, subject_id
      into v_sched_class_id, v_sched_subject_id
    from public.exam_schedules
    where id = new.schedule_id;
  end if;

  new.class_id := coalesce(v_student_class_id, v_sched_class_id, new.class_id);
  new.subject_id := coalesce(v_sched_subject_id, new.subject_id);

  if new.class_id is not null and new.class_name_snapshot is null then
    select name into v_class_name from public.classes where id = new.class_id;
    new.class_name_snapshot := coalesce(v_class_name, new.class_name_snapshot);
  end if;

  if new.subject_id is not null and new.subject_name_snapshot is null then
    select name into v_subject_name from public.subjects where id = new.subject_id;
    new.subject_name_snapshot := coalesce(v_subject_name, new.subject_name_snapshot);
  end if;

  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.touch_questions_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.updated_at := now();
  return new;
end $function$;

DROP TRIGGER IF EXISTS "trg_check_exam_proctor_conflict" ON public."exam_proctors";
CREATE TRIGGER trg_check_exam_proctor_conflict BEFORE INSERT OR UPDATE ON public.exam_proctors FOR EACH ROW EXECUTE FUNCTION check_exam_proctor_conflict();

DROP TRIGGER IF EXISTS "trg_sync_exam_proctor_delete" ON public."exam_proctors";
CREATE TRIGGER trg_sync_exam_proctor_delete AFTER DELETE ON public.exam_proctors FOR EACH ROW EXECUTE FUNCTION fn_sync_exam_proctor_delete();

DROP TRIGGER IF EXISTS "trg_sync_exam_proctor_insert" ON public."exam_proctors";
CREATE TRIGGER trg_sync_exam_proctor_insert AFTER INSERT OR UPDATE ON public.exam_proctors FOR EACH ROW EXECUTE FUNCTION fn_sync_exam_proctor_insert();

DROP TRIGGER IF EXISTS "exam_schedules_default_proctor" ON public."exam_schedules";
CREATE TRIGGER exam_schedules_default_proctor AFTER INSERT ON public.exam_schedules FOR EACH ROW EXECUTE FUNCTION exam_schedules_default_proctor();

DROP TRIGGER IF EXISTS "exam_schedules_set_token" ON public."exam_schedules";
CREATE TRIGGER exam_schedules_set_token BEFORE INSERT ON public.exam_schedules FOR EACH ROW EXECUTE FUNCTION exam_schedules_set_token();

DROP TRIGGER IF EXISTS "trg_check_exam_schedule_conflict" ON public."exam_schedules";
CREATE TRIGGER trg_check_exam_schedule_conflict BEFORE INSERT OR UPDATE ON public.exam_schedules FOR EACH ROW EXECUTE FUNCTION check_exam_schedule_conflict();

DROP TRIGGER IF EXISTS "trg_cleanup_unfinished_sessions_on_schedule_delete" ON public."exam_schedules";
CREATE TRIGGER trg_cleanup_unfinished_sessions_on_schedule_delete BEFORE DELETE ON public.exam_schedules FOR EACH ROW EXECUTE FUNCTION cleanup_unfinished_sessions_on_schedule_delete();

DROP TRIGGER IF EXISTS "trg_cleanup_orphan_archived_questions" ON public."exam_sessions";
CREATE TRIGGER trg_cleanup_orphan_archived_questions AFTER DELETE ON public.exam_sessions FOR EACH ROW EXECUTE FUNCTION cleanup_orphan_archived_questions_on_session_delete();

DROP TRIGGER IF EXISTS "trg_sync_exam_session_snapshots" ON public."exam_sessions";
CREATE TRIGGER trg_sync_exam_session_snapshots BEFORE INSERT OR UPDATE ON public.exam_sessions FOR EACH ROW EXECUTE FUNCTION sync_exam_session_snapshots();

DROP TRIGGER IF EXISTS "trg_archive_question_before_delete" ON public."questions";
CREATE TRIGGER trg_archive_question_before_delete BEFORE DELETE ON public.questions FOR EACH ROW EXECUTE FUNCTION archive_question_before_delete();

DROP TRIGGER IF EXISTS "trg_touch_questions_updated_at" ON public."questions";
CREATE TRIGGER trg_touch_questions_updated_at BEFORE UPDATE ON public.questions FOR EACH ROW EXECUTE FUNCTION touch_questions_updated_at();

DROP TRIGGER IF EXISTS "trg_cleanup_unfinished_sessions_on_student_delete" ON public."students";
CREATE TRIGGER trg_cleanup_unfinished_sessions_on_student_delete BEFORE DELETE ON public.students FOR EACH ROW EXECUTE FUNCTION cleanup_unfinished_sessions_on_student_delete();
