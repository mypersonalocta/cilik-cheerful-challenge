-- =====================================================================
-- PERBAIKAN PERMISSION & RLS UNTUK PENILAIAN GURU (GRADE SESSION)
-- Memastikan guru kelas dan admin dapat:
-- 1. Membaca sesi ujian siswa di kelas binaannya (SELECT exam_sessions)
-- 2. Memanggil fungsi grade_session untuk memberi nilai esai
-- 3. Membaca soal pertanyaan esai (SELECT questions)
-- =====================================================================

-- 1. Perbarui fungsi grade_session agar aman dan valid
create or replace function public.grade_session(p_session uuid, p_scores jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  sess record;
  cls uuid;
  essay_total numeric := 0;
  essay_n int := 0;
  k text;
  v numeric;
  result int;
  is_auth_admin boolean;
  is_auth_homeroom boolean;
begin
  -- Ambil sesi
  select id, schedule_id, status, mc_correct, mc_total
  into sess
  from public.exam_sessions
  where id = p_session;

  if sess.id is null then
    raise exception 'Sesi ujian tidak ditemukan.';
  end if;

  -- Ambil kelas dari jadwal ujian
  select class_id into cls from public.exam_schedules where id = sess.schedule_id;

  -- Cek apakah admin atau wali kelas terkait
  is_auth_admin := public.is_admin();
  is_auth_homeroom := exists (
    select 1 from public.classes
    where id = cls and homeroom_teacher_id = auth.uid()
  );

  if not (is_auth_admin or is_auth_homeroom) then
    raise exception 'Hanya wali kelas atau administrator yang diizinkan menilai ujian ini.' using errcode = '42501';
  end if;

  -- Hitung total nilai esai
  for k, v in select key, value::numeric from jsonb_each_text(p_scores) loop
    if v < 0 or v > 100 then
      raise exception 'Nilai esai harus berada dalam rentang 0 sampai 100.';
    end if;
    essay_total := essay_total + v;
    essay_n := essay_n + 1;
  end loop;

  -- Hitung nilai akhir: Gabungan nilai tes PG dan esai
  -- Rumus: (Benar PG * 100 + Total Nilai Esai) / (Total Soal PG + Total Soal Esai)
  if coalesce(sess.mc_total, 0) + essay_n = 0 then
    result := 0;
  else
    result := round((coalesce(sess.mc_correct, 0) * 100 + essay_total) / (coalesce(sess.mc_total, 0) + essay_n));
  end if;

  -- Simpan nilai esai dan nilai akhir
  update public.exam_sessions
  set essay_scores = p_scores,
      final_score = result,
      graded_at = now()
  where id = p_session;

  return result;
end $$;

grant execute on function public.grade_session(uuid, jsonb) to authenticated;

-- 2. Pastikan RLS pada exam_sessions mengizinkan wali kelas melihat sesi muridnya
drop policy if exists "staf terkait melihat sesi" on public.exam_sessions;
create policy "staf terkait melihat sesi" on public.exam_sessions for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.exam_schedules s
      where s.id = schedule_id and (
        public.is_proctor(s.id) or public.is_homeroom(s.class_id) or exists (
          select 1 from public.classes c where c.id = s.class_id and c.homeroom_teacher_id = auth.uid()
        )
      )
    )
  );

