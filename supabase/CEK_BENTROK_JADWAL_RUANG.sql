-- =====================================================================
-- VALIDASI BENTROK JADWAL UJIAN:
-- 1. Mencegah 2 mapel dijadwalkan pada jam dan ruangan yang sama.
-- 2. Mencegah 1 kelas dijadwalkan 2 mapel ujian pada jam yang bersamaan.
-- =====================================================================

create or replace function public.check_exam_schedule_conflict()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  conflict_item record;
begin
  -- 1. Validasi waktu mulai dan selesai
  if new.ends_at <= new.starts_at then
    raise exception 'Waktu berakhir ujian harus lebih besar dari waktu mulai.';
  end if;

  -- 2. Cek bentrok ruangan pada rentang waktu yang sama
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
      raise exception 'Bentrok Ruangan: Ruangan "%" sudah digunakan untuk ujian % (Kelas %) pada jam tersebut. Silakan pilih ruangan atau waktu lain.',
        new.room, coalesce(conflict_item.subject_name, 'Mapel Lain'), coalesce(conflict_item.class_name, '');
    end if;
  end if;

  -- 3. Cek bentrok kelas (satu kelas tidak boleh ada 2 ujian pada waktu bersamaan)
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
$$;

drop trigger if exists trg_check_exam_schedule_conflict on public.exam_schedules;
create trigger trg_check_exam_schedule_conflict
before insert or update on public.exam_schedules
for each row execute function public.check_exam_schedule_conflict();

