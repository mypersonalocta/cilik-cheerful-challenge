-- Migration: Izinkan user memperbarui profil mereka sendiri (termasuk must_change_password)
-- dan sediakan RPC fungsi aman untuk menyelesaikan ganti kata sandi wajib

-- 1. Tambahkan policy agar authenticated user bisa update record profil miliknya sendiri
drop policy if exists "user mengupdate profil sendiri" on public.profiles;
create policy "user mengupdate profil sendiri" on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- 2. Buat RPC security definer untuk memastikan reset must_change_password selalu berhasil
create or replace function public.complete_forced_password_change()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

grant execute on function public.complete_forced_password_change() to authenticated;

