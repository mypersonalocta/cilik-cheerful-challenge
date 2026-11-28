-- 20261126000035_cleanup_unfinished_sessions_and_sync_deadline.sql
-- 1. Saat jadwal ujian atau akun siswa dihapus:
--    - Riwayat ujian yang SUDAH SELESAI (status = 'finished') tetap dipertahankan (ON DELETE SET NULL).
--    - Sesi yang BELUM SELESAI (status = 'active' atau 'locked') langsung dihapus agar siswa tidak terjebak di layar ujian/terkunci.
-- 2. Perbarui RPC save_student_answer_fast agar menolak sesi tanpa jadwal/siswa dan selalu memakai ends_at jadwal aktual.

-- Bersihkan sesi belum selesai yang sudah telanjur yatim (schedule_id/student_id null)
delete from public.exam_sessions
where status <> 'finished'
  and (schedule_id is null or student_id is null);

-- Trigger hapus sesi belum selesai sebelum jadwal ujian dihapus
create or replace function public.cleanup_unfinished_sessions_on_schedule_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.exam_sessions
  where schedule_id = old.id
    and status <> 'finished';
  return old;
end $$;

drop trigger if exists trg_cleanup_unfinished_sessions_on_schedule_delete on public.exam_schedules;
create trigger trg_cleanup_unfinished_sessions_on_schedule_delete
  before delete on public.exam_schedules
  for each row
  execute function public.cleanup_unfinished_sessions_on_schedule_delete();

-- Trigger hapus sesi belum selesai sebelum akun siswa dihapus
create or replace function public.cleanup_unfinished_sessions_on_student_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.exam_sessions
  where student_id = old.id
    and status <> 'finished';
  return old;
end $$;

drop trigger if exists trg_cleanup_unfinished_sessions_on_student_delete on public.students;
create trigger trg_cleanup_unfinished_sessions_on_student_delete
  before delete on public.students
  for each row
  execute function public.cleanup_unfinished_sessions_on_student_delete();

-- Perbarui RPC save_student_answer_fast:
-- Gunakan schedule.ends_at sebagai batas waktu nyata (sinkron jika jadwal diperpanjang/dipersingkat)
-- dan tolak jika jadwal atau akun siswa telah dihapus.
create or replace function public.save_student_answer_fast(
  p_secret_hash text,
  p_question_id text,
  p_answer jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
end $$;

revoke all on function public.save_student_answer_fast(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.save_student_answer_fast(text, text, jsonb) to service_role;

notify pgrst, 'reload schema';

