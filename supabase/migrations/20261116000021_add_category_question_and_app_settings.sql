-- Migration: Add app_settings table and support for 'kategori' (matrix / true-false) question type

-- 1. Create app_settings table
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz default now()
);

-- Enable RLS for app_settings
alter table public.app_settings enable row level security;

-- Policies for app_settings
drop policy if exists "Allow read app_settings for all authenticated users" on public.app_settings;
create policy "Allow read app_settings for all authenticated users"
  on public.app_settings for select
  to authenticated
  using (true);

drop policy if exists "Allow read app_settings for anon users" on public.app_settings;
create policy "Allow read app_settings for anon users"
  on public.app_settings for select
  to anon
  using (true);

drop policy if exists "Allow write app_settings for admin only" on public.app_settings;
create policy "Allow write app_settings for admin only"
  on public.app_settings for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Seed default setting: essay_enabled = true
insert into public.app_settings (key, value)
values ('essay_enabled', 'true'::jsonb)
on conflict (key) do nothing;

-- 2. Add categories column to public.questions
alter table public.questions add column if not exists categories text[] default array['Benar', 'Salah'];

-- 3. Update kind check constraint on public.questions
alter table public.questions drop constraint if exists questions_kind_fields;
alter table public.questions drop constraint if exists questions_kind_check;

alter table public.questions add constraint questions_kind_check check (
  kind in ('pg', 'esai', 'mc', 'kategori')
);

alter table public.questions add constraint questions_kind_fields check (
  (kind = 'esai' and options is null and answer is null and answers is null)
  or (kind = 'pg' and array_length(options, 1) between 2 and 6
      and answer >= 0 and answer < array_length(options, 1))
  or (kind = 'mc' and array_length(options, 1) between 2 and 6
      and answers is not null and array_length(answers, 1) >= 1)
  or (kind = 'kategori' and array_length(options, 1) >= 1
      and answers is not null and array_length(answers, 1) = array_length(options, 1))
);

