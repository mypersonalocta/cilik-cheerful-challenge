-- 20261126000036_scale_500_students_optimizations.sql
-- Optimasi kapasitas 500+ siswa serentak pada Supabase Pro:
-- 1. Tambah kolom updated_at + trigger pada public.questions untuk deteksi perubahan soal super ringan (fingerprint).
-- 2. Buat RPC get_student_session_status_fast (1 roundtrip DB, payload ~150 byte) agar siswa tidak perlu membuka
--    koneksi Supabase Realtime WebSocket (menghemat ~500 koneksi realtime) maupun mengunduh ulang seluruh soal.
-- 3. Daftarkan public.exam_sessions ke publikasi supabase_realtime agar dashboard pengawas (5-30 staf terautentikasi)
--    benar-benar menerima update instan saat siswa login, terkunci, atau selesai.

-- 1. Kolom updated_at pada public.questions
alter table public.questions
  add column if not exists updated_at timestamptz not null default now();

create or replace function public.touch_questions_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_touch_questions_updated_at on public.questions;
create trigger trg_touch_questions_updated_at
  before update on public.questions
  for each row
  execute function public.touch_questions_updated_at();

-- 2. RPC pengecekan status sesi super ringan (1 single DB roundtrip)
create or replace function public.get_student_session_status_fast(
  p_secret_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rec record;
  v_effective_deadline timestamptz;
  v_q_fp text;
begin
  select
    es.id,
    es.status,
    es.schedule_id,
    es.student_id,
    es.deadline_at,
    es.last_seen_at,
    st.class_id as student_class_id,
    st.is_active as student_is_active,
    sch.ends_at as schedule_ends_at,
    sch.duration_minutes as schedule_duration_minutes,
    sch.subject_id as schedule_subject_id
  into v_rec
  from public.exam_session_secrets sec
  join public.exam_sessions es on es.id = sec.session_id
  left join public.students st on st.id = es.student_id
  left join public.exam_schedules sch on sch.id = es.schedule_id
  where sec.secret_hash = p_secret_hash
  limit 1;

  if not found then
    return jsonb_build_object(
      'valid', false,
      'sessionInvalidated', true,
      'error', 'Sesi telah berakhir atau tidak sah. Silakan login kembali.'
    );
  end if;

  -- Jika sesi belum selesai namun jadwal/akun telah dihapus atau dinonaktifkan, bersihkan segera
  if v_rec.status <> 'finished' and (
    v_rec.schedule_id is null
    or v_rec.student_id is null
    or v_rec.schedule_ends_at is null
    or coalesce(v_rec.student_is_active, false) = false
  ) then
    delete from public.exam_sessions
    where id = v_rec.id
      and status <> 'finished';
    return jsonb_build_object(
      'valid', false,
      'sessionInvalidated', true,
      'error', 'Sesi ujian telah dihentikan karena jadwal ujian atau akun siswa sudah dihapus.'
    );
  end if;

  v_effective_deadline := coalesce(v_rec.schedule_ends_at, v_rec.deadline_at);

  -- Update last_seen_at maksimal 1x per 60 detik (atau sinkronkan deadline bila berubah)
  if v_rec.status <> 'finished' and (
    v_rec.last_seen_at is null
    or v_rec.last_seen_at < now() - interval '60 seconds'
    or (
      v_effective_deadline is not null
      and (v_rec.deadline_at is null or abs(extract(epoch from (v_effective_deadline - v_rec.deadline_at))) > 1)
    )
  ) then
    update public.exam_sessions
    set
      last_seen_at = case
        when last_seen_at is null or last_seen_at < now() - interval '60 seconds' then now()
        else last_seen_at
      end,
      deadline_at = coalesce(v_effective_deadline, deadline_at)
    where id = v_rec.id
      and status <> 'finished';
  end if;

  -- Hitung fingerprint daftar soal secara ringan (hanya saat sesi belum selesai)
  if v_rec.status <> 'finished' and v_rec.student_class_id is not null and v_rec.schedule_subject_id is not null then
    select
      count(*)::text
      || ':'
      || coalesce(extract(epoch from max(coalesce(updated_at, created_at)))::text, '0')
      || ':'
      || coalesce(extract(epoch from max(created_at))::text, '0')
    into v_q_fp
    from public.questions
    where class_id = v_rec.student_class_id
      and subject_id = v_rec.schedule_subject_id;
  end if;

  return jsonb_build_object(
    'valid', true,
    'status', v_rec.status,
    'deadlineAt', v_effective_deadline,
    'durationMinutes', coalesce(v_rec.schedule_duration_minutes, 60),
    'serverNow', now(),
    'questionsFingerprint', v_q_fp
  );
end $$;

revoke all on function public.get_student_session_status_fast(text) from public, anon, authenticated;
grant execute on function public.get_student_session_status_fast(text) to service_role;

-- 3. Aktifkan Realtime untuk public.exam_sessions agar pengawas/admin menerima pembaruan langsung
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1
       from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'exam_sessions'
     ) then
    alter publication supabase_realtime add table public.exam_sessions;
  end if;
end $$;

notify pgrst, 'reload schema';

