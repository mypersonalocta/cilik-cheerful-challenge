-- Trigger untuk memastikan sinksronisasi otomatis 2 arah antara exam_proctors dan profiles.is_proctor

-- 1. Ketika ditugaskan di exam_proctors, set is_proctor = true di profiles
create or replace function public.fn_sync_exam_proctor_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
  set is_proctor = true
  where id = NEW.proctor_id and (is_proctor is false or is_proctor is null);
  return NEW;
end;
$$;

drop trigger if exists trg_sync_exam_proctor_insert on public.exam_proctors;
create trigger trg_sync_exam_proctor_insert
after insert or update on public.exam_proctors
for each row
execute function public.fn_sync_exam_proctor_insert();

-- 2. Ketika dicabut dari exam_proctors, jika tidak ada lagi penugasan di exam_proctors, set is_proctor = false
create or replace function public.fn_sync_exam_proctor_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.exam_proctors where proctor_id = OLD.proctor_id) then
    update public.profiles
    set is_proctor = false
    where id = OLD.proctor_id and is_proctor is true;
  end if;
  return OLD;
end;
$$;

drop trigger if exists trg_sync_exam_proctor_delete on public.exam_proctors;
create trigger trg_sync_exam_proctor_delete
after delete on public.exam_proctors
for each row
execute function public.fn_sync_exam_proctor_delete();
