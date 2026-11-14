-- Trigger untuk mencegah bentrok waktu pengawas (1 pengawas hanya bisa mengawasi 1 kelas dalam satu waktu)
create or replace function public.check_exam_proctor_conflict()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

drop trigger if exists trg_check_exam_proctor_conflict on public.exam_proctors;
create trigger trg_check_exam_proctor_conflict
before insert or update on public.exam_proctors
for each row
execute function public.check_exam_proctor_conflict();
