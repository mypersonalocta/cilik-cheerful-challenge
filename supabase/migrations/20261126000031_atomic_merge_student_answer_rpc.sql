-- 20261126000031_atomic_merge_student_answer_rpc.sql
-- Fungsi RPC atomic JSONB merge untuk menyimpan 1 jawaban siswa tanpa menimpa jawaban nomor soal lain
-- (mencegah race condition saat siswa klik cepat berpindah soal atau saat flush paralel).

create or replace function public.merge_student_answer(
  p_session_id uuid,
  p_question_id text,
  p_answer jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated int;
begin
  update public.exam_sessions
  set
    answers = coalesce(answers, '{}'::jsonb) || jsonb_build_object(p_question_id, p_answer),
    last_seen_at = case
      when last_seen_at is null or last_seen_at < now() - interval '60 seconds' then now()
      else last_seen_at
    end
  where id = p_session_id
    and status = 'active';

  get diagnostics v_updated = row_count;
  return v_updated > 0;
end $$;

revoke all on function public.merge_student_answer(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.merge_student_answer(uuid, text, jsonb) to service_role;

notify pgrst, 'reload schema';

