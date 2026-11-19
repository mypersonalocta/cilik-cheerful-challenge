-- 20261119000026_grant_api_access_all_tables_and_reload_schema.sql
-- Memastikan seluruh tabel, sequence, dan fungsi di schema public dapat diakses melalui Supabase PostgREST API
-- (dengan tetap menjaga proteksi Row Level Security / RLS pada setiap tabel) serta me-reload schema cache PostgREST.

-- 1. Hak akses schema public
grant usage on schema public to anon, authenticated, service_role;

-- 2. Hak akses seluruh tabel di schema public untuk authenticated & service_role (RLS tetap mengontrol baris)
grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;

-- 3. Hak akses seluruh sequence & fungsi di schema public
grant usage, select on all sequences in schema public to anon, authenticated, service_role;
grant execute on all functions in schema public to authenticated, service_role;

-- 4. Default privileges agar tabel/sequence/fungsi di migrasi mendatang otomatis dapat diakses via API
alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public
  grant all on tables to service_role;
alter default privileges in schema public
  grant usage, select on sequences to anon, authenticated, service_role;
alter default privileges in schema public
  grant execute on functions to authenticated, service_role;

-- 5. Pastikan policy RLS admin aktif untuk tabel pengaturan & pemetaan baru
do $$
begin
  if to_regclass('public.app_settings') is not null then
    alter table public.app_settings enable row level security;

    drop policy if exists "allow_select_app_settings" on public.app_settings;
    create policy "allow_select_app_settings" on public.app_settings
      for select to authenticated, anon using (true);

    drop policy if exists "allow_admin_manage_app_settings" on public.app_settings;
    create policy "allow_admin_manage_app_settings" on public.app_settings
      for all to authenticated using (
        exists (
          select 1 from public.profiles
          where id = auth.uid() and role = 'admin' and is_active
        )
      ) with check (
        exists (
          select 1 from public.profiles
          where id = auth.uid() and role = 'admin' and is_active
        )
      );
  end if;
end $$;

-- 6. Reload schema cache PostgREST Supabase agar seluruh tabel & RPC langsung terbaca API
notify pgrst, 'reload schema';

