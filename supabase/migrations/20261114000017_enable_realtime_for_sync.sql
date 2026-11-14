-- Aktifkan Realtime Replication untuk tabel yang memerlukan sinkronisasi langsung
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end $$;

alter publication supabase_realtime add table public.profiles;
alter publication supabase_realtime add table public.exam_proctors;
alter publication supabase_realtime add table public.exam_schedules;
alter publication supabase_realtime add table public.teacher_classes;
alter publication supabase_realtime add table public.classes;
