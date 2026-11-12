-- =====================================================================
-- Seed Data: 12 Kelas (IV A-D, V A-D, VI A-D), Mapel, & Trigger Profil Staf
-- =====================================================================

-- 1. Sinkronisasi otomatis saat guru/admin register/login pertama kali via Supabase Auth
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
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
end $$;

-- Trigger pada tabel auth.users
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert or update of email on auth.users
  for each row execute function public.handle_new_user();

-- 2. Daftar Mata Pelajaran SD
insert into public.subjects (id, name, sort_order) values
  ('bindo', 'Bahasa Indonesia', 1),
  ('mtk', 'Matematika', 2),
  ('ppkn', 'Pendidikan Pancasila', 3),
  ('ipas', 'IPAS (Ilmu Pengetahuan Alam & Sosial)', 4),
  ('pai', 'Pendidikan Agama Islam', 5),
  ('binggris', 'Bahasa Inggris', 6),
  ('pjok', 'PJOK', 7),
  ('seni', 'Seni Budaya', 8),
  ('bjawa', 'Bahasa Jawa', 9)
on conflict (id) do update set name = excluded.name, sort_order = excluded.sort_order;

-- 3. Daftar 12 Kelas IV, V, VI (A-D) beserta Nama Wali Kelas
insert into public.classes (grade, section, name, homeroom_name) values
  (4, 'A', 'IV A', 'Lusi Dwiyani, S.Pd'),
  (4, 'B', 'IV B', 'Nurul Khasanah, S.Pd'),
  (4, 'C', 'IV C', 'Ansori, S.Ag'),
  (4, 'D', 'IV D', 'Sulistiani, S.S'),
  (5, 'A', 'V A', 'Mustaghfirin, S.Pd.I'),
  (5, 'B', 'V B', 'Luluil Maknun, M.Pd'),
  (5, 'C', 'V C', 'Toha, S.Ag'),
  (5, 'D', 'V D', 'Emi Rahayuningsih, S.Pd'),
  (6, 'A', 'VI A', 'Tri Murtono, M.Pd'),
  (6, 'B', 'VI B', 'Moh. Ja''far Shodiq, S.Pd'),
  (6, 'C', 'VI C', 'Sunarto, S.Pd.I'),
  (6, 'D', 'VI D', 'Desi Purwandari, S.Pd')
on conflict (grade, section) do update
set name = excluded.name,
    homeroom_name = excluded.homeroom_name;

