-- 20261128000039_preserve_deleted_questions_for_exam_history.sql
-- Mempertahankan detail butir soal & kunci jawaban untuk riwayat ujian yang SUDAH SELESAI (status = 'finished')
-- ketika guru/admin menghapus soal (baik hapus satuan, hapus massal, maupun hapus kelas),
-- menggunakan tabel arsip terdeduplikasi (1 salinan soal untuk ratusan siswa, bukan duplikasi per baris sesi).

-- 1. Tabel arsip butir soal terhapus (tanpa FK cascade ke classes/subjects agar tetap utuh walau kelas dihapus)
create table if not exists public.archived_questions (
  id            uuid primary key,
  class_id      uuid,
  subject_id    text,
  kind          text not null,
  question      text not null,
  options       text[],
  categories    text[],
  answer        int,
  answers       int[],
  image_url     text,
  option_images text[],
  created_by    uuid,
  archived_at   timestamptz not null default now()
);

create index if not exists archived_questions_class_subject_idx
  on public.archived_questions (class_id, subject_id);

alter table public.archived_questions enable row level security;

revoke all on public.archived_questions from anon;
grant select on public.archived_questions to authenticated, service_role;
grant insert, update, delete on public.archived_questions to service_role;

drop policy if exists "allow_staff_select_archived_questions" on public.archived_questions;
create policy "allow_staff_select_archived_questions" on public.archived_questions
  for select to authenticated
  using (
    (select public.is_admin())
    or (
      (select public.my_role()) = 'guru'
      and exists (
        select 1
        from public.teacher_assignments ta
        where ta.teacher_id = (select auth.uid())
          and ta.class_id = public.archived_questions.class_id
          and ta.subject_id = public.archived_questions.subject_id
      )
    )
  );

-- 2. Trigger BEFORE DELETE pada public.questions:
--    Arsipkan otomatis soal yang dihapus HANYA jika ada riwayat ujian selesai yang memakainya.
create or replace function public.archive_question_before_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.exam_sessions es
    where es.status = 'finished'
      and (
        (es.class_id = old.class_id and es.subject_id = old.subject_id)
        or old.id = any(es.question_ids)
      )
  ) then
    insert into public.archived_questions (
      id,
      class_id,
      subject_id,
      kind,
      question,
      options,
      categories,
      answer,
      answers,
      image_url,
      option_images,
      created_by,
      archived_at
    )
    values (
      old.id,
      old.class_id,
      old.subject_id,
      old.kind,
      old.question,
      old.options,
      old.categories,
      old.answer,
      old.answers,
      old.image_url,
      old.option_images,
      old.created_by,
      now()
    )
    on conflict (id) do update set
      class_id = excluded.class_id,
      subject_id = excluded.subject_id,
      kind = excluded.kind,
      question = excluded.question,
      options = excluded.options,
      categories = excluded.categories,
      answer = excluded.answer,
      answers = excluded.answers,
      image_url = excluded.image_url,
      option_images = excluded.option_images,
      archived_at = now();
  end if;

  return old;
end $$;

drop trigger if exists trg_archive_question_before_delete on public.questions;
create trigger trg_archive_question_before_delete
  before delete on public.questions
  for each row
  execute function public.archive_question_before_delete();

-- 3. Trigger pembersih otomatis pada public.exam_sessions:
--    Jika riwayat ujian selesai dihapus dan tidak ada lagi sesi selesai lain yang merujuk ke butir soal arsip tersebut
--    (termasuk walau kelasnya sudah lebih dulu dihapus / class_id = null), bersihkan arsip yatim agar database tetap ramping.
create or replace function public.cleanup_orphan_archived_questions_on_session_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'finished' and old.question_ids is not null and cardinality(old.question_ids) > 0 then
    delete from public.archived_questions aq
    where aq.id = any(old.question_ids)
      and not exists (
        select 1
        from public.exam_sessions es2
        where es2.status = 'finished'
          and aq.id = any(es2.question_ids)
      );
  end if;
  return old;
end $$;

drop trigger if exists trg_cleanup_orphan_archived_questions on public.exam_sessions;
create trigger trg_cleanup_orphan_archived_questions
  after delete on public.exam_sessions
  for each row
  execute function public.cleanup_orphan_archived_questions_on_session_delete();

-- 4. Perbarui cabang sesi 'finished' pada login_student_fast agar ikut membaca archived_questions bila soal sudah dihapus
create or replace function public.login_student_fast(
  p_nis text,
  p_token text,
  p_secret_hash text,
  p_client_ip text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_failed_count int;
  v_student record;
  v_sched record;
  v_has_any_sched boolean := false;
  v_sess record;
  v_effective_deadline timestamptz;
  v_q_ids uuid[];
  v_synced_ids uuid[];
  v_questions jsonb := '[]'::jsonb;
  v_q_fp text;
  v_now timestamptz := now();
begin
  select count(*)
  into v_failed_count
  from public.student_login_attempts
  where nis = p_nis
    and success = false
    and created_at >= v_now - interval '5 minutes';

  if coalesce(v_failed_count, 0) >= 10 then
    return jsonb_build_object(
      'success', false,
      'error', 'Terlalu banyak percobaan login gagal untuk NIS ini. Harap tunggu beberapa menit sebelum mencoba lagi.'
    );
  end if;

  select
    st.id, st.nis, st.name, st.class_id, st.is_active,
    c.name as class_name, c.grade as class_grade
  into v_student
  from public.students st
  left join public.classes c on c.id = st.class_id
  where st.nis = p_nis
  limit 1;

  if not found then
    select
      st.id, st.nis, st.name, st.class_id, st.is_active,
      c.name as class_name, c.grade as class_grade
    into v_student
    from public.students st
    left join public.classes c on c.id = st.class_id
    where lower(st.nis) = lower(p_nis)
    limit 1;
  end if;

  if not found then
    return jsonb_build_object(
      'success', false,
      'error', 'NIS tidak ditemukan. Periksa kembali NIS Anda.'
    );
  end if;

  if not coalesce(v_student.is_active, false) then
    return jsonb_build_object(
      'success', false,
      'inactiveStudent', true,
      'error', 'kamu tidak bisa mengikuti ujian, silahkan hubungi pengawas'
    );
  end if;

  select exists (
    select 1
    from public.exam_schedules
    where class_id = v_student.class_id
      and starts_at <= v_now
      and ends_at >= v_now
  )
  into v_has_any_sched;

  if not v_has_any_sched then
    return jsonb_build_object(
      'success', false,
      'error', 'Tidak ada jadwal ujian yang sedang aktif untuk kelas Anda saat ini.'
    );
  end if;

  select
    sch.id, sch.access_token, sch.starts_at, sch.ends_at, sch.duration_minutes, sch.subject_id, sch.room,
    sub.name as subject_name
  into v_sched
  from public.exam_schedules sch
  left join public.subjects sub on sub.id = sch.subject_id
  where sch.class_id = v_student.class_id
    and sch.starts_at <= v_now
    and sch.ends_at >= v_now
    and upper(sch.access_token) = upper(p_token)
  limit 1;

  if not found then
    insert into public.student_login_attempts (nis, ip, success)
    values (p_nis, p_client_ip, false);

    return jsonb_build_object(
      'success', false,
      'error', 'Token akses ujian salah atau sudah berganti. Minta token ke pengawas.'
    );
  end if;

  v_effective_deadline := coalesce(
    v_sched.ends_at,
    v_now + make_interval(mins => coalesce(v_sched.duration_minutes, 60))
  );

  select
    id, student_id, schedule_id, status, question_ids, answers, essay_scores,
    violation_count, deadline_at, last_seen_at, mc_correct, mc_total, final_score, score_breakdown
  into v_sess
  from public.exam_sessions
  where schedule_id = v_sched.id
    and student_id = v_student.id
  limit 1;

  if not found then
    if v_effective_deadline <= v_now then
      return jsonb_build_object(
        'success', false,
        'error', 'Waktu ujian untuk jadwal ini telah berakhir.'
      );
    end if;

    select coalesce(array_agg(q.id), '{}'::uuid[])
    into v_q_ids
    from (
      select id
      from public.questions
      where class_id = v_student.class_id
        and subject_id = v_sched.subject_id
      order by
        case kind
          when 'pg' then 1
          when 'mc' then 2
          when 'kategori' then 3
          when 'esai' then 4
          else 99
        end,
        random()
    ) q;

    insert into public.exam_sessions (
      schedule_id, student_id, status, question_ids, answers, violation_count, deadline_at, last_seen_at
    )
    values (
      v_sched.id, v_student.id, 'active', v_q_ids, '{}'::jsonb, 0, v_effective_deadline, v_now
    )
    on conflict (schedule_id, student_id) do nothing;

    select
      id, student_id, schedule_id, status, question_ids, answers, essay_scores,
      violation_count, deadline_at, last_seen_at, mc_correct, mc_total, final_score, score_breakdown
    into v_sess
    from public.exam_sessions
    where schedule_id = v_sched.id
      and student_id = v_student.id
    limit 1;

    if not found then
      return jsonb_build_object(
        'success', false,
        'error', 'Gagal membuat sesi ujian. Silakan coba lagi.'
      );
    end if;
  end if;

  v_q_ids := coalesce(v_sess.question_ids, '{}'::uuid[]);

  if v_sess.status <> 'finished' then
    with bank as (
      select id, created_at
      from public.questions
      where class_id = v_student.class_id
        and subject_id = v_sched.subject_id
    ),
    kept as (
      select u.qid, u.ord
      from unnest(v_q_ids) with ordinality as u(qid, ord)
      join bank b on b.id = u.qid
    ),
    added as (
      select b.id as qid,
             (select coalesce(max(ord), 0) from kept) + row_number() over (order by b.created_at asc, b.id asc) as ord
      from bank b
      where not exists (select 1 from kept k where k.qid = b.id)
    ),
    merged as (
      select qid, ord from kept
      union all
      select qid, ord from added
    )
    select coalesce(array_agg(qid order by ord), '{}'::uuid[])
    into v_synced_ids
    from merged;

    if v_synced_ids is distinct from v_q_ids
       or v_sess.deadline_at is null
       or abs(extract(epoch from (v_effective_deadline - v_sess.deadline_at))) > 1
       or v_sess.last_seen_at is null
       or v_sess.last_seen_at < v_now - interval '60 seconds'
    then
      v_q_ids := v_synced_ids;
      update public.exam_sessions
      set
        question_ids = v_q_ids,
        deadline_at = v_effective_deadline,
        last_seen_at = case
          when last_seen_at is null or last_seen_at < v_now - interval '60 seconds' then v_now
          else last_seen_at
        end
      where id = v_sess.id;
    end if;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', q.id,
          'kind', q.kind,
          'question', q.question,
          'options', q.options,
          'categories', q.categories,
          'image_url', q.image_url,
          'option_images', q.option_images
        )
        order by u.ord
      ),
      '[]'::jsonb
    )
    into v_questions
    from unnest(v_q_ids) with ordinality as u(qid, ord)
    join public.questions q on q.id = u.qid;

    select
      count(*)::text
      || ':'
      || coalesce(extract(epoch from max(coalesce(updated_at, created_at)))::text, '0')
      || ':'
      || coalesce(extract(epoch from max(created_at))::text, '0')
    into v_q_fp
    from public.questions
    where class_id = v_student.class_id
      and subject_id = v_sched.subject_id;
  else
    -- Sesi SUDAH selesai: baca dari questions aktif, fallback ke archived_questions jika soal sudah dihapus
    with combined_q as (
      select id, kind, question, options, categories, answer, answers, image_url, option_images
      from public.questions
      where id = any(v_q_ids)
      union all
      select aq.id, aq.kind, aq.question, aq.options, aq.categories, aq.answer, aq.answers, aq.image_url, aq.option_images
      from public.archived_questions aq
      where aq.id = any(v_q_ids)
        and not exists (select 1 from public.questions q2 where q2.id = aq.id)
    )
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', cq.id,
          'kind', cq.kind,
          'question', cq.question,
          'options', cq.options,
          'categories', cq.categories,
          'answer', cq.answer,
          'answers', cq.answers,
          'image_url', cq.image_url,
          'option_images', cq.option_images
        )
        order by u.ord
      ),
      '[]'::jsonb
    )
    into v_questions
    from unnest(v_q_ids) with ordinality as u(qid, ord)
    join combined_q cq on cq.id = u.qid;
  end if;

  insert into public.exam_session_secrets (session_id, secret_hash)
  values (v_sess.id, p_secret_hash)
  on conflict (session_id)
  do update set secret_hash = excluded.secret_hash;

  insert into public.student_login_attempts (nis, ip, success)
  values (p_nis, p_client_ip, true);

  return jsonb_build_object(
    'success', true,
    'questionsFingerprint', v_q_fp,
    'sessionInfo', jsonb_build_object(
      'sessionId', v_sess.id,
      'studentId', v_student.id,
      'studentName', coalesce(v_student.name, ''),
      'nis', coalesce(v_student.nis, ''),
      'classId', coalesce(v_student.class_id::text, ''),
      'className', coalesce(v_student.class_name, ''),
      'grade', coalesce(v_student.class_grade, 1),
      'scheduleId', v_sched.id,
      'subjectId', coalesce(v_sched.subject_id, ''),
      'subjectName', coalesce(v_sched.subject_name, v_sched.subject_id, ''),
      'room', v_sched.room,
      'durationMinutes', coalesce(v_sched.duration_minutes, 60),
      'deadlineAt', v_effective_deadline,
      'serverNow', v_now,
      'status', v_sess.status,
      'answers', coalesce(v_sess.answers, '{}'::jsonb),
      'essayScores', v_sess.essay_scores,
      'violationCount', coalesce(v_sess.violation_count, 0),
      'mcCorrect', v_sess.mc_correct,
      'mcTotal', v_sess.mc_total,
      'finalScore', v_sess.final_score,
      'scoreBreakdown', v_sess.score_breakdown,
      'questions', v_questions
    )
  );
end $$;

revoke all on function public.login_student_fast(text, text, text, text) from public, anon, authenticated;
grant execute on function public.login_student_fast(text, text, text, text) to service_role;

notify pgrst, 'reload schema';
