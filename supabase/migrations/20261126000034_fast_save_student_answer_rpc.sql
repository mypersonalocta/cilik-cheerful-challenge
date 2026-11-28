-- 20261126000034_fast_save_student_answer_rpc.sql
-- Konsolidasi autosave jawaban siswa menjadi 1 single database roundtrip:
-- validasi secret_hash -> cek status active -> cek batas waktu (termasuk ends_at jadwal) -> cek question_ids -> atomic JSONB merge.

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
    return jsonb_build_object('success', false, 'error', 'Sesi tidak valid.');
  end if;

  if v_rec.status <> 'active' then
    return jsonb_build_object('success', false, 'error', 'Sesi ujian sedang terkunci atau sudah selesai.');
  end if;

  v_effective_deadline := case
    when v_rec.deadline_at is not null and v_rec.schedule_ends_at is not null
      then least(v_rec.deadline_at, v_rec.schedule_ends_at)
    else coalesce(v_rec.deadline_at, v_rec.schedule_ends_at)
  end;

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

