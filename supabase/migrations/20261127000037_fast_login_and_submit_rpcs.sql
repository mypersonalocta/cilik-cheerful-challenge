-- 20261127000037_fast_login_and_submit_rpcs.sql
-- Pangkas network RTT (round-trip time) pada alur login siswa dan kumpulkan ujian menjadi 1 SINGLE DB ROUNDTRIP:
-- 1. public.login_student_fast: brute-force check + lookup siswa + jadwal aktif + buat/sinkron sesi + acak soal per jenis
--    + upsert exam_session_secrets + log login + kembalikan paket soal TANPA kunci jawaban (kecuali jika sudah finished).
-- 2. public.finish_student_exam_fast: validasi secret + penilaian otomatis PG, PG Kompleks (MC), Kategori, dan Esai
--    (identik 100% dengan computeScoreBreakdown) + update exam_sessions menjadi finished dalam 1 roundtrip.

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
  -- 1. Proteksi brute-force: maks 10 gagal dalam 5 menit terakhir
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

  -- 2. Cari siswa (utamakan exact match yang memakai unique index, fallback case-insensitive)
  select
    st.id,
    st.nis,
    st.name,
    st.class_id,
    st.is_active,
    c.name as class_name,
    c.grade as class_grade
  into v_student
  from public.students st
  left join public.classes c on c.id = st.class_id
  where st.nis = p_nis
  limit 1;

  if not found then
    select
      st.id,
      st.nis,
      st.name,
      st.class_id,
      st.is_active,
      c.name as class_name,
      c.grade as class_grade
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

  -- 3. Cari jadwal ujian aktif untuk kelas siswa & cocokkan token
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
    sch.id,
    sch.access_token,
    sch.starts_at,
    sch.ends_at,
    sch.duration_minutes,
    sch.subject_id,
    sch.room,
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

  -- Batas waktu nyata selalu mengikuti ends_at jadwal ujian
  v_effective_deadline := coalesce(
    v_sched.ends_at,
    v_now + make_interval(mins => coalesce(v_sched.duration_minutes, 60))
  );

  -- 4. Ambil atau buat sesi ujian (aman terhadap klik ganda bersamaan)
  select
    id,
    student_id,
    schedule_id,
    status,
    question_ids,
    answers,
    essay_scores,
    violation_count,
    deadline_at,
    last_seen_at,
    mc_correct,
    mc_total,
    final_score,
    score_breakdown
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

    -- Acak soal di dalam masing-masing jenis dengan urutan jenis standar: pg -> mc -> kategori -> esai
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
      schedule_id,
      student_id,
      status,
      question_ids,
      answers,
      violation_count,
      deadline_at,
      last_seen_at
    )
    values (
      v_sched.id,
      v_student.id,
      'active',
      v_q_ids,
      '{}'::jsonb,
      0,
      v_effective_deadline,
      v_now
    )
    on conflict (schedule_id, student_id) do nothing;

    select
      id,
      student_id,
      schedule_id,
      status,
      question_ids,
      answers,
      essay_scores,
      violation_count,
      deadline_at,
      last_seen_at,
      mc_correct,
      mc_total,
      final_score,
      score_breakdown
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

  -- 5. Sinkronkan daftar soal & deadline jika sesi belum selesai
  if v_sess.status <> 'finished' then
    -- Pertahankan urutan soal lama yang masih ada, lalu tambahkan soal baru di akhir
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

    -- Bangun daftar soal TANPA kolom answer/answers (aman dari kebocoran kunci)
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
    -- Jika sesi SUDAH selesai, sertakan kunci jawaban (answer & answers) untuk riwayat pengerjaan
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', q.id,
          'kind', q.kind,
          'question', q.question,
          'options', q.options,
          'categories', q.categories,
          'answer', q.answer,
          'answers', q.answers,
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
  end if;

  -- 6. Simpan token sesi & catat login berhasil dalam transaksi yang sama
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


-- =====================================================================
-- 2. RPC finish_student_exam_fast (1 SINGLE DB ROUNDTRIP untuk Submit + Penilaian)
--    Rumus penilaian 100% identik dengan src/lib/score-breakdown.ts
-- =====================================================================
create or replace function public.finish_student_exam_fast(
  p_secret_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sess record;
  v_q record;
  v_ans jsonb;
  v_ans_text text;
  v_pg_correct numeric := 0;
  v_pg_total numeric := 0;
  v_pg_count int := 0;
  v_mc_k_correct numeric := 0;
  v_mc_k_total numeric := 0;
  v_mc_k_count int := 0;
  v_kat_correct numeric := 0;
  v_kat_total numeric := 0;
  v_kat_count int := 0;
  v_esai_count int := 0;
  v_esai_sum numeric := 0;
  v_esai_graded_count int := 0;
  v_initial_essay_scores jsonb := '{}'::jsonb;
  v_existing_essay_val jsonb;
  v_key_arr int[];
  v_total_keys int;
  v_correct_picks int;
  v_wrong_picks int;
  v_total_stmts int;
  v_stmt_correct int;
  v_stmt_val jsonb;
  v_stmt_text text;
  v_i int;
  v_breakdown jsonb := '{}'::jsonb;
  v_mc_correct numeric;
  v_mc_total numeric;
  v_has_essay boolean;
  v_final_score int;
  v_now timestamptz := now();
begin
  select
    es.id,
    es.status,
    es.question_ids,
    es.answers,
    es.essay_scores,
    es.mc_correct,
    es.mc_total,
    es.final_score,
    es.score_breakdown
  into v_sess
  from public.exam_session_secrets sec
  join public.exam_sessions es on es.id = sec.session_id
  where sec.secret_hash = p_secret_hash
  limit 1;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Sesi tidak valid.');
  end if;

  if v_sess.status = 'finished' then
    return jsonb_build_object(
      'success', true,
      'mcCorrect', v_sess.mc_correct,
      'mcTotal', v_sess.mc_total,
      'score', v_sess.final_score,
      'scoreBreakdown', v_sess.score_breakdown
    );
  end if;

  -- Hitung nilai seluruh jenis soal (pg, mc, kategori, esai)
  if v_sess.question_ids is not null and cardinality(v_sess.question_ids) > 0 then
    for v_q in
      select q.id, q.kind, q.answer, q.answers
      from public.questions q
      where q.id = any(v_sess.question_ids)
    loop
      v_ans := coalesce(v_sess.answers, '{}'::jsonb) -> (v_q.id::text);

      if v_q.kind = 'pg' then
        v_pg_count := v_pg_count + 1;
        v_pg_total := v_pg_total + 1;
        if v_ans is not null and jsonb_typeof(v_ans) <> 'null' then
          v_ans_text := trim(v_ans #>> '{}');
          if v_ans_text ~ '^-?[0-9]+(\.[0-9]+)?$' and v_q.answer is not null and v_ans_text::numeric = v_q.answer then
            v_pg_correct := v_pg_correct + 1;
          end if;
        end if;

      elsif v_q.kind = 'mc' then
        v_mc_k_count := v_mc_k_count + 1;
        select coalesce(array_agg(distinct x), '{}'::int[])
        into v_key_arr
        from unnest(coalesce(v_q.answers, '{}'::int[])) as x;

        v_total_keys := coalesce(cardinality(v_key_arr), 0);
        v_mc_k_total := v_mc_k_total + (case when v_total_keys > 0 then v_total_keys else 1 end);

        if v_ans is not null and jsonb_typeof(v_ans) = 'array' and v_total_keys > 0 then
          select
            count(*) filter (where val = any(v_key_arr)),
            count(*) filter (where not (val = any(v_key_arr)))
          into v_correct_picks, v_wrong_picks
          from (
            select distinct (elem)::int as val
            from jsonb_array_elements_text(v_ans) as elem
            where elem ~ '^-?[0-9]+$'
          ) s;
          v_mc_k_correct := v_mc_k_correct + greatest(0, coalesce(v_correct_picks, 0) - coalesce(v_wrong_picks, 0));
        end if;

      elsif v_q.kind = 'kategori' then
        v_kat_count := v_kat_count + 1;
        v_total_stmts := coalesce(array_length(v_q.answers, 1), 0);
        v_kat_total := v_kat_total + (case when v_total_stmts > 0 then v_total_stmts else 1 end);

        if v_total_stmts > 0 and v_ans is not null and jsonb_typeof(v_ans) in ('array', 'object') then
          v_stmt_correct := 0;
          for v_i in 0..(v_total_stmts - 1) loop
            if jsonb_typeof(v_ans) = 'array' then
              v_stmt_val := v_ans -> v_i;
            else
              v_stmt_val := v_ans -> (v_i::text);
            end if;
            if v_stmt_val is not null and jsonb_typeof(v_stmt_val) <> 'null' then
              v_stmt_text := trim(v_stmt_val #>> '{}');
              if v_stmt_text ~ '^-?[0-9]+$' and v_stmt_text::int = v_q.answers[v_i + 1] then
                v_stmt_correct := v_stmt_correct + 1;
              end if;
            end if;
          end loop;
          v_kat_correct := v_kat_correct + v_stmt_correct;
        end if;

      elsif v_q.kind = 'esai' then
        v_esai_count := v_esai_count + 1;
        v_existing_essay_val := coalesce(v_sess.essay_scores, '{}'::jsonb) -> (v_q.id::text);
        if v_existing_essay_val is not null and jsonb_typeof(v_existing_essay_val) <> 'null' then
          v_initial_essay_scores := v_initial_essay_scores || jsonb_build_object(v_q.id::text, v_existing_essay_val);
          if trim(v_existing_essay_val #>> '{}') ~ '^-?[0-9]+(\.[0-9]+)?$' then
            v_esai_graded_count := v_esai_graded_count + 1;
            v_esai_sum := v_esai_sum + (v_existing_essay_val #>> '{}')::numeric;
          end if;
        else
          v_initial_essay_scores := v_initial_essay_scores || jsonb_build_object(v_q.id::text, null);
        end if;
      end if;
    end loop;
  end if;

  if v_pg_count > 0 then
    v_breakdown := v_breakdown || jsonb_build_object(
      'pg', jsonb_build_object(
        'correct', round(v_pg_correct * 100) / 100,
        'total', v_pg_total,
        'count', v_pg_count,
        'score', case when v_pg_total > 0 then round((v_pg_correct / v_pg_total) * 100)::int else 0 end
      )
    );
  end if;

  if v_mc_k_count > 0 then
    v_breakdown := v_breakdown || jsonb_build_object(
      'mc', jsonb_build_object(
        'correct', round(v_mc_k_correct * 100) / 100,
        'total', v_mc_k_total,
        'count', v_mc_k_count,
        'score', case when v_mc_k_total > 0 then round((v_mc_k_correct / v_mc_k_total) * 100)::int else 0 end
      )
    );
  end if;

  if v_kat_count > 0 then
    v_breakdown := v_breakdown || jsonb_build_object(
      'kategori', jsonb_build_object(
        'correct', round(v_kat_correct * 100) / 100,
        'total', v_kat_total,
        'count', v_kat_count,
        'score', case when v_kat_total > 0 then round((v_kat_correct / v_kat_total) * 100)::int else 0 end
      )
    );
  end if;

  if v_esai_count > 0 then
    v_breakdown := v_breakdown || jsonb_build_object(
      'esai', jsonb_build_object(
        'correct', round(v_esai_sum * 100) / 100,
        'total', v_esai_count * 100,
        'count', v_esai_count,
        'score', case when v_esai_graded_count = v_esai_count then round(v_esai_sum / v_esai_count)::int else null end
      )
    );
  end if;

  v_mc_correct := round((v_pg_correct + v_mc_k_correct + v_kat_correct) * 100) / 100;
  v_mc_total := v_pg_total + v_mc_k_total + v_kat_total;
  v_has_essay := v_esai_count > 0;
  v_final_score := case
    when v_has_essay then null
    when v_mc_total > 0 then round((v_mc_correct / v_mc_total) * 100)::int
    else 0
  end;

  update public.exam_sessions
  set
    status = 'finished',
    mc_correct = v_mc_correct,
    mc_total = v_mc_total,
    essay_scores = v_initial_essay_scores,
    final_score = v_final_score,
    score_breakdown = v_breakdown,
    finished_at = v_now
  where id = v_sess.id;

  return jsonb_build_object(
    'success', true,
    'mcCorrect', v_mc_correct,
    'mcTotal', v_mc_total,
    'score', v_final_score,
    'scoreBreakdown', v_breakdown
  );
end $$;

revoke all on function public.finish_student_exam_fast(text) from public, anon, authenticated;
grant execute on function public.finish_student_exam_fast(text) to service_role;

notify pgrst, 'reload schema';

