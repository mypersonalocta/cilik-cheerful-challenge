import { getSupabaseAdmin } from "./supabase-admin";
import crypto from "node:crypto";
import { computeScoreBreakdown, type ScoreBreakdown } from "@/lib/score-breakdown";

// Cache memori singkat (10 detik) + deduplikasi request paralel untuk daftar soal (tanpa kunci jawaban)
// Mengurangi lonjakan query tabel questions saat ratusan siswa refresh/sinkron soal di kelas & mapel yang sama.
const QUESTIONS_CACHE_TTL_MS = 10_000;
const safeQuestionsCache = new Map<string, { data: any[]; expiresAt: number }>();
const safeQuestionsInflight = new Map<string, Promise<any[]>>();

async function fetchSafeQuestionsCached(
  admin: ReturnType<typeof getSupabaseAdmin>,
  classId: string,
  subjectId: string
): Promise<any[]> {
  const key = `${classId}:${subjectId}`;
  const now = Date.now();
  const cached = safeQuestionsCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const inflight = safeQuestionsInflight.get(key);
  if (inflight) return inflight;

  const promise = (async () => {
    const { data } = await (admin.from("questions") as any)
      .select("id, kind, question, options, categories, image_url, option_images")
      .eq("class_id", classId)
      .eq("subject_id", subjectId)
      .order("created_at", { ascending: true });
    const rows: any[] = data ?? [];
    safeQuestionsCache.set(key, { data: rows, expiresAt: Date.now() + QUESTIONS_CACHE_TTL_MS });
    // Batasi ukuran cache agar memori server tetap hemat
    if (safeQuestionsCache.size > 200) {
      const oldestKey = safeQuestionsCache.keys().next().value;
      if (oldestKey) safeQuestionsCache.delete(oldestKey);
    }
    return rows;
  })().finally(() => {
    safeQuestionsInflight.delete(key);
  });

  safeQuestionsInflight.set(key, promise);
  return promise;
}

export interface StudentExamSessionInfo {
  sessionId: string;
  studentId: string;
  studentName: string;
  nis: string;
  classId?: string;
  className: string;
  grade: number;
  subjectId: string;
  subjectName: string;
  scheduleId: string;
  room: string | null;
  durationMinutes: number;
  deadlineAt: string;
  serverNow?: string;
  status: "active" | "locked" | "finished";
  answers: Record<string, any>;
  essayScores?: Record<string, number | null> | null;
  violationCount: number;
  mcCorrect?: number | null;
  mcTotal?: number | null;
  finalScore?: number | null;
  scoreBreakdown?: ScoreBreakdown | null;
  questions: {
    id: string;
    kind: "pg" | "esai" | "mc" | "kategori";
    question: string;
    options: string[] | null;
    categories?: string[] | null;
    image_url?: string | null;
    option_images?: (string | null)[] | null;
    answer?: number;
    answers?: number[];
  }[];
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const temp = a[i]!;
    a[i] = a[j]!;
    a[j] = temp;
  }
  return a;
}

const QUESTION_KIND_ORDER: Record<string, number> = {
  pg: 1,
  mc: 2,
  kategori: 3,
  esai: 4,
};

/** Kelompokkan soal per jenis terurut (pg -> mc -> kategori -> esai), lalu acak butir soal dalam masing-masing jenis. */
function shuffleByKind(list: { id: string; kind: string }[]): string[] {
  const groups = new Map<string, string[]>();
  for (const q of list) {
    if (!groups.has(q.kind)) groups.set(q.kind, []);
    groups.get(q.kind)!.push(q.id);
  }

  // Ambil jenis soal yang ada lalu urutkan sesuai urutan standar: pg, mc, kategori, esai
  const sortedKinds = [...groups.keys()].sort((a, b) => {
    const orderA = QUESTION_KIND_ORDER[a] ?? 99;
    const orderB = QUESTION_KIND_ORDER[b] ?? 99;
    return orderA - orderB;
  });

  // Di tiap jenis soal, acak urutan soalnya, tetapi urutan kelompok jenis tetap teratur
  return sortedKinds.flatMap((kind) => shuffle(groups.get(kind)!));
}

/** Normalisasi input NIS dari keyboard mobile (hapus spasi/zero-width, samakan dash & angka unicode) */
function normalizeNis(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/[\s\u00A0\u200B-\u200D\uFEFF]+/g, "")
    .replace(/[–—−]/g, "-")
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .trim();
}

/** Normalisasi input Token dari keyboard mobile */
function normalizeToken(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/[\s\u00A0\u200B-\u200D\uFEFF]+/g, "")
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .trim()
    .toUpperCase();
}

/** Hitung batas waktu efektif: selalu mengikuti waktu selesai nyata (ends_at) jadwal ujian */
function computeEffectiveDeadlineIso(
  sessionDeadlineAt?: string | null,
  scheduleEndsAt?: string | null
): string {
  const endsMs = scheduleEndsAt ? Date.parse(scheduleEndsAt) : Number.NaN;
  if (!Number.isNaN(endsMs)) {
    return new Date(endsMs).toISOString();
  }
  const sessMs = sessionDeadlineAt ? Date.parse(sessionDeadlineAt) : Number.NaN;
  if (!Number.isNaN(sessMs)) return new Date(sessMs).toISOString();
  return new Date().toISOString();
}

/**
 * Validasi login siswa: NIS & Token Sesi Ujian
 * Siswa otomatis dipetakan ke jadwal yang aktif pada waktu saat ini
 */
export async function loginStudentWithNisAndToken(
  nis: string,
  token: string,
  clientIp?: string
): Promise<{
  success: boolean;
  sessionToken?: string;
  sessionInfo?: StudentExamSessionInfo;
  error?: string;
  inactiveStudent?: boolean;
}> {
  const admin = getSupabaseAdmin();
  const cleanNis = normalizeNis(nis);
  const cleanToken = normalizeToken(token);

  // Validasi pola format NIS dan Token untuk cegah injeksi
  if (!/^[0-9A-Za-z.\-\/]{3,30}$/.test(cleanNis)) {
    return { success: false, error: "Format NIS tidak valid." };
  }
  if (!/^[0-9A-Z]{3,12}$/.test(cleanToken)) {
    return { success: false, error: "Format token tidak valid." };
  }

  // Jalur cepat: 1 SINGLE DB ROUNDTRIP via RPC login_student_fast
  const fastSessionToken = crypto.randomBytes(32).toString("hex");
  const fastSecretHash = crypto.createHash("sha256").update(fastSessionToken).digest("hex");

  const { data: fastRes, error: fastErr } = await (admin.rpc as any)("login_student_fast", {
    p_nis: cleanNis,
    p_token: cleanToken,
    p_secret_hash: fastSecretHash,
    p_client_ip: clientIp ?? null,
  });

  if (!fastErr && fastRes && typeof fastRes === "object") {
    if (!fastRes.success) {
      return {
        success: false,
        error: fastRes.error || "Gagal masuk.",
        ...(fastRes.inactiveStudent ? { inactiveStudent: true } : {}),
      };
    }

    const info: StudentExamSessionInfo = fastRes.sessionInfo;
    // Pastikan scoreBreakdown tersedia bila sesi sudah selesai
    if (info.status === "finished" && !info.scoreBreakdown && info.questions?.length > 0) {
      info.scoreBreakdown = computeScoreBreakdown(
        info.questions,
        (info.answers as Record<string, any>) || {},
        (info.essayScores as Record<string, number | null>) || {}
      ).breakdown;
    }

    // Hangatkan cache memori soal (tanpa kunci) untuk kelas/mapel ini
    if (info.status !== "finished" && info.classId && info.subjectId && Array.isArray(info.questions)) {
      safeQuestionsCache.set(`${info.classId}:${info.subjectId}`, {
        data: info.questions,
        expiresAt: Date.now() + QUESTIONS_CACHE_TTL_MS,
      });
    }

    return { success: true, sessionToken: fastSessionToken, sessionInfo: info };
  }

  // Fallback jika RPC login_student_fast belum diterapkan di suatu environment
  // 1. Jalankan cek brute-force & pencarian siswa secara paralel untuk memangkas latensi login
  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const [attemptsRes, studentExactRes] = await Promise.all([
    admin
      .from("student_login_attempts")
      .select("id", { count: "exact", head: true })
      .eq("nis", cleanNis)
      .eq("success", false)
      .gte("created_at", fiveMinAgo),
    (admin.from("students") as any)
      .select("id, nis, name, class_id, is_active, classes(id, name, grade)")
      .eq("nis", cleanNis)
      .maybeSingle(),
  ]);

  if ((attemptsRes.count ?? 0) >= 10) {
    return {
      success: false,
      error: "Terlalu banyak percobaan login gagal untuk NIS ini. Harap tunggu beberapa menit sebelum mencoba lagi.",
    };
  }

  let student = studentExactRes.data;
  let studentErr = studentExactRes.error;

  if (!student && !studentErr) {
    const fallbackRes = await (admin.from("students") as any)
      .select("id, nis, name, class_id, is_active, classes(id, name, grade)")
      .ilike("nis", cleanNis)
      .maybeSingle();
    student = fallbackRes.data;
    studentErr = fallbackRes.error;
  }

  if (studentErr || !student) {
    return { success: false, error: "NIS tidak ditemukan. Periksa kembali NIS Anda." };
  }

  if (!student.is_active) {
    return {
      success: false,
      error: "kamu tidak bisa mengikuti ujian, silahkan hubungi pengawas",
      inactiveStudent: true,
    };
  }

  // 2. Cari jadwal ujian aktif untuk kelas siswa (ikutkan nama mapel agar tidak perlu query ulang)
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const { data: schedules, error: schedErr } = await (admin.from("exam_schedules") as any)
    .select("id, access_token, starts_at, ends_at, duration_minutes, subject_id, room, subjects(id, name)")
    .eq("class_id", student.class_id)
    .lte("starts_at", now)
    .gte("ends_at", now);

  if (schedErr || !schedules || schedules.length === 0) {
    return { success: false, error: "Tidak ada jadwal ujian yang sedang aktif untuk kelas Anda saat ini." };
  }

  // Cocokkan token akses
  const activeSchedule = schedules.find((s: any) => s.access_token.toUpperCase() === cleanToken);
  if (!activeSchedule) {
    // Catat kegagalan login
    await (admin.from("student_login_attempts") as any).insert({
      nis: cleanNis,
      ip: clientIp,
      success: false,
    });
    return { success: false, error: "Token akses ujian salah atau sudah berganti. Minta token ke pengawas." };
  }

  // 3. Ambil sesi yang sudah ada + daftar soal (tanpa kunci jawaban) secara paralel
  const [existingSessRes, latestQuestionsRes] = await Promise.all([
    (admin.from("exam_sessions") as any)
      .select(
        "id, student_id, schedule_id, status, question_ids, answers, essay_scores, violation_count, deadline_at, last_seen_at, mc_correct, mc_total, final_score, score_breakdown"
      )
      .eq("schedule_id", activeSchedule.id)
      .eq("student_id", student.id)
      .maybeSingle(),
    (admin.from("questions") as any)
      .select("id, kind, question, options, categories, image_url, option_images")
      .eq("class_id", student.class_id)
      .eq("subject_id", activeSchedule.subject_id)
      .order("created_at", { ascending: true }),
  ]);

  let session = existingSessRes.data;
  const latestQuestions: any[] = latestQuestionsRes.data ?? [];
  const scheduleEndsMs = activeSchedule.ends_at ? Date.parse(activeSchedule.ends_at) : Number.NaN;
  // Batas waktu nyata siswa mengikuti ends_at jadwal ujian (fallback ke duration_minutes jika ends_at kosong)
  const computedDeadlineMs = !Number.isNaN(scheduleEndsMs)
    ? scheduleEndsMs
    : Date.now() + activeSchedule.duration_minutes * 60 * 1000;

  if (!session) {
    if (computedDeadlineMs <= Date.now()) {
      return { success: false, error: "Waktu ujian untuk jadwal ini telah berakhir." };
    }

    // Acak urutan soal per jenis (pg -> mc -> kategori -> esai)
    const questionIds = shuffleByKind(latestQuestions);
    const deadline = new Date(computedDeadlineMs).toISOString();

    const { data: newSession, error: createErr } = await (admin.from("exam_sessions") as any)
      .insert({
        schedule_id: activeSchedule.id,
        student_id: student.id,
        status: "active",
        question_ids: questionIds,
        answers: {},
        violation_count: 0,
        deadline_at: deadline,
        last_seen_at: new Date().toISOString(),
      })
      .select(
        "id, student_id, schedule_id, status, question_ids, answers, essay_scores, violation_count, deadline_at, last_seen_at, mc_correct, mc_total, final_score, score_breakdown"
      )
      .single();

    if (createErr || !newSession) {
      // Tangani kemungkinan double-click login bersamaan yang memicu unique constraint
      const { data: retrySess } = await (admin.from("exam_sessions") as any)
        .select(
          "id, student_id, schedule_id, status, question_ids, answers, essay_scores, violation_count, deadline_at, last_seen_at, mc_correct, mc_total, final_score, score_breakdown"
        )
        .eq("schedule_id", activeSchedule.id)
        .eq("student_id", student.id)
        .maybeSingle();
      if (!retrySess) {
        return { success: false, error: "Gagal membuat sesi ujian. Silakan coba lagi." };
      }
      session = retrySess;
    } else {
      session = newSession;
    }
  }

  // Pastikan batas waktu efektif selalu dibatasi oleh ends_at jadwal ujian
  const effectiveDeadlineAt = computeEffectiveDeadlineIso(session.deadline_at, activeSchedule.ends_at);
  const isFinished = session.status === "finished";
  let questionIds: string[] = session.question_ids || [];
  let questions: StudentExamSessionInfo["questions"] = [];
  const sessionPatch: {
    last_seen_at?: string;
    deadline_at?: string;
    question_ids?: string[];
  } = {};

  if (!isFinished) {
    const lastSeenMs = session.last_seen_at ? Date.parse(session.last_seen_at) : 0;
    if (!lastSeenMs || Date.now() - lastSeenMs > 60_000) {
      sessionPatch.last_seen_at = new Date().toISOString();
    }
    if (
      !session.deadline_at ||
      Math.abs(Date.parse(effectiveDeadlineAt) - Date.parse(session.deadline_at)) > 1000
    ) {
      sessionPatch.deadline_at = effectiveDeadlineAt;
    }

    const latestMap = new Map<string, any>(latestQuestions.map((q: any) => [q.id, q]));
    const keptIds = questionIds.filter((qid) => latestMap.has(qid));
    const keptSet = new Set(keptIds);
    const addedIds = latestQuestions
      .map((q: any) => q.id as string)
      .filter((qid: string) => !keptSet.has(qid));
    const syncedIds = [...keptIds, ...addedIds];

    const changed =
      syncedIds.length !== questionIds.length ||
      syncedIds.some((id, idx) => id !== questionIds[idx]);

    if (changed) {
      questionIds = syncedIds;
      sessionPatch.question_ids = syncedIds;
    }

    questions = questionIds.map((qid: string) => latestMap.get(qid)).filter(Boolean);
  } else if (questionIds.length > 0) {
    // Jika sesi SUDAH selesai, sertakan kunci jawaban agar riwayat pengerjaan tampil lengkap
    const { data: finishedQuestions } = await admin
      .from("questions")
      .select("id, kind, question, options, categories, answer, answers, image_url, option_images")
      .in("id", questionIds);

    if (finishedQuestions) {
      const map = new Map(finishedQuestions.map((q: any) => [q.id, q]));
      questions = questionIds.map((qid: string) => map.get(qid)).filter(Boolean) as any[];
    }
  }

  let scoreBreakdown: ScoreBreakdown | null = session.score_breakdown || null;
  if (isFinished && !scoreBreakdown && questions.length > 0) {
    scoreBreakdown = computeScoreBreakdown(
      questions,
      (session.answers as Record<string, any>) || {},
      (session.essay_scores as Record<string, number | null>) || {}
    ).breakdown;
  }

  // 4. Generate token sesi aman (cookie hash) + tulis secret, log login, dan patch sesi secara paralel
  const sessionToken = crypto.randomBytes(32).toString("hex");
  const secretHash = crypto.createHash("sha256").update(sessionToken).digest("hex");

  const parallelWrites: Promise<any>[] = [
    (admin.from("exam_session_secrets") as any).upsert({
      session_id: session.id,
      secret_hash: secretHash,
    }),
    (admin.from("student_login_attempts") as any).insert({
      nis: cleanNis,
      ip: clientIp,
      success: true,
    }),
  ];

  if (Object.keys(sessionPatch).length > 0) {
    parallelWrites.push(
      (admin.from("exam_sessions") as any).update(sessionPatch).eq("id", session.id)
    );
  }

  await Promise.all(parallelWrites);

  const sessionInfo: StudentExamSessionInfo = {
    sessionId: session.id,
    studentId: student.id,
    studentName: student.name ?? "",
    nis: student.nis ?? "",
    classId: student.class_id ?? "",
    className: student.classes?.name ?? "",
    grade: student.classes?.grade ?? 1,
    scheduleId: activeSchedule.id,
    subjectId: activeSchedule.subject_id ?? "",
    subjectName: activeSchedule.subjects?.name ?? activeSchedule.subject_id ?? "",
    room: activeSchedule.room ?? null,
    durationMinutes: activeSchedule.duration_minutes ?? 60,
    deadlineAt: effectiveDeadlineAt,
    serverNow: new Date().toISOString(),
    status: session.status,
    answers: (session.answers as Record<string, any>) || {},
    essayScores: session.essay_scores || null,
    violationCount: session.violation_count || 0,
    mcCorrect: session.mc_correct,
    mcTotal: session.mc_total,
    finalScore: session.final_score,
    scoreBreakdown,
    questions,
  };

  return { success: true, sessionToken, sessionInfo };
}

/**
 * Validasi sesi siswa dan kembalikan data ujian (Soal TANPA kunci jawaban)
 */
export async function getStudentExamData(
  sessionToken: string
): Promise<{ sessionInfo?: StudentExamSessionInfo; sessionInvalidated?: boolean; error?: string }> {
  if (!sessionToken) return { sessionInvalidated: true, error: "Sesi tidak ditemukan. Harap login kembali." };

  const admin = getSupabaseAdmin();
  const secretHash = crypto.createHash("sha256").update(sessionToken).digest("hex");

  const { data: secretRow } = await (admin
    .from("exam_session_secrets") as any)
    .select("session_id")
    .eq("secret_hash", secretHash)
    .maybeSingle();

  if (!secretRow) {
    return { sessionInvalidated: true, error: "Sesi telah berakhir atau tidak sah. Silakan login kembali." };
  }

  const { data: sess, error: sessErr } = await (admin
    .from("exam_sessions") as any)
    .select(`
      id, student_id, schedule_id, status, question_ids, answers, essay_scores, violation_count, deadline_at, last_seen_at, mc_correct, mc_total, final_score, score_breakdown,
      students (id, nis, name, class_id, is_active, classes (id, name, grade)),
      exam_schedules (id, duration_minutes, ends_at, room, subject_id, subjects (id, name))
    `)
    .eq("id", secretRow.session_id)
    .maybeSingle();

  if (sessErr || !sess) {
    return { sessionInvalidated: true, error: "Sesi ujian sudah tidak tersedia. Silakan login kembali." };
  }

  const studentData = sess.students as any;
  const scheduleData = sess.exam_schedules as any;
  const isFinished = sess.status === "finished";

  // Jika sesi BELUM selesai tetapi jadwal ujian atau akun siswa sudah dihapus/dinonaktifkan,
  // bersihkan sesi yatim tersebut agar siswa (termasuk yang sedang terkunci) langsung keluar ke halaman login.
  if (
    !isFinished &&
    (!sess.schedule_id || !sess.student_id || !studentData || !scheduleData || studentData.is_active === false)
  ) {
    await (admin.from("exam_sessions") as any).delete().eq("id", sess.id).neq("status", "finished");
    return {
      sessionInvalidated: true,
      error: "Sesi ujian telah dihentikan karena jadwal ujian atau akun siswa sudah dihapus.",
    };
  }

  const classId: string | undefined = studentData?.class_id;
  const subjectId: string | undefined = scheduleData?.subject_id;
  const effectiveDeadlineAt = computeEffectiveDeadlineIso(sess.deadline_at, scheduleData?.ends_at);

  // Update last_seen_at (dan sinkronkan deadline_at bila jadwal diubah) secara paralel dengan pengambilan soal
  const lastSeenMs = sess.last_seen_at ? new Date(sess.last_seen_at).getTime() : 0;
  const shouldUpdateLastSeen = !lastSeenMs || Date.now() - lastSeenMs > 60_000;
  const shouldSyncDeadline =
    !isFinished &&
    scheduleData?.ends_at &&
    (!sess.deadline_at || Math.abs(Date.parse(effectiveDeadlineAt) - Date.parse(sess.deadline_at)) > 1000);

  const sessionUpdatePayload: { last_seen_at?: string; deadline_at?: string } = {};
  if (shouldUpdateLastSeen) sessionUpdatePayload.last_seen_at = new Date().toISOString();
  if (shouldSyncDeadline) sessionUpdatePayload.deadline_at = effectiveDeadlineAt;

  const lastSeenPromise =
    Object.keys(sessionUpdatePayload).length > 0
      ? (admin.from("exam_sessions") as any).update(sessionUpdatePayload).eq("id", sess.id)
      : Promise.resolve();

  let questionIds: string[] = sess.question_ids || [];
  let questions: {
    id: string;
    kind: "pg" | "esai" | "mc" | "kategori";
    question: string;
    options: string[] | null;
    categories?: string[] | null;
    image_url?: string | null;
    option_images?: (string | null)[] | null;
    answer?: number;
    answers?: number[];
  }[] = [];

  if (!isFinished && classId && subjectId) {
    // Saat ujian masih berlangsung, gunakan cache singkat 10 detik + deduplikasi paralel
    // Kolom answer/answers TIDAK pernah diambil demi keamanan ujian
    const latestQuestions = await fetchSafeQuestionsCached(admin, classId, subjectId);

    if (latestQuestions) {
      const latestMap = new Map<string, any>(latestQuestions.map((q: any) => [q.id, q]));
      // Pertahankan urutan soal lama yang masih ada agar nomor soal siswa tidak bergeser
      const keptIds = questionIds.filter((qid) => latestMap.has(qid));
      const keptSet = new Set(keptIds);
      // Tambahkan soal baru di akhir daftar
      const addedIds = latestQuestions
        .map((q: any) => q.id as string)
        .filter((qid: string) => !keptSet.has(qid));
      const syncedIds = [...keptIds, ...addedIds];

      const changed =
        syncedIds.length !== questionIds.length ||
        syncedIds.some((id, idx) => id !== questionIds[idx]);

      if (changed) {
        questionIds = syncedIds;
        await (admin.from("exam_sessions") as any)
          .update({ question_ids: syncedIds })
          .eq("id", sess.id);
      }

      questions = questionIds
        .map((qid: string) => latestMap.get(qid))
        .filter(Boolean) as any[];
    }
  } else if (questionIds.length > 0) {
    // Jika sesi SUDAH selesai, sertakan kolom answer & answers agar siswa dapat melihat kunci jawaban & koreksi pekerjaan
    const selectColumns = isFinished
      ? "id, kind, question, options, categories, answer, answers, image_url, option_images"
      : "id, kind, question, options, categories, image_url, option_images";

    const { data: rawQuestions } = await admin
      .from("questions")
      .select(selectColumns)
      .in("id", questionIds);

    const map = new Map<string, any>((rawQuestions || []).map((q: any) => [q.id, q]));

    // Jika sesi SUDAH selesai namun sebagian/seluruh soal telah dihapus guru, ambil dari archived_questions
    if (isFinished) {
      const missingIds = questionIds.filter((qid) => !map.has(qid));
      if (missingIds.length > 0) {
        const { data: archivedRows } = await (admin.from("archived_questions") as any)
          .select(selectColumns)
          .in("id", missingIds);
        for (const aq of archivedRows || []) {
          map.set(aq.id, aq);
        }
      }
    }

    // Urutkan sesuai question_ids
    questions = questionIds
      .map((qid: string) => map.get(qid))
      .filter(Boolean) as any[];
  }

  await lastSeenPromise;

  // Hitung rincian nilai per jenis soal jika sesi sudah selesai dan belum tersimpan di score_breakdown
  let scoreBreakdown: ScoreBreakdown | null = sess.score_breakdown || null;
  if (isFinished && !scoreBreakdown && questions.length > 0) {
    scoreBreakdown = computeScoreBreakdown(
      questions,
      (sess.answers as Record<string, any>) || {},
      (sess.essay_scores as Record<string, number | null>) || {},
    ).breakdown;
  }

  return {
    sessionInfo: {
      sessionId: sess.id,
      studentId: sess.student_id,
      studentName: studentData?.name ?? "",
      nis: studentData?.nis ?? "",
      classId: classId ?? "",
      className: studentData?.classes?.name ?? "",
      grade: studentData?.classes?.grade ?? 1,
      scheduleId: sess.schedule_id,
      subjectId: scheduleData?.subject_id ?? "",
      subjectName: scheduleData?.subjects?.name ?? scheduleData?.subject_id ?? "",
      room: scheduleData?.room ?? null,
      durationMinutes: scheduleData?.duration_minutes ?? 60,
      deadlineAt: effectiveDeadlineAt,
      serverNow: new Date().toISOString(),
      status: sess.status,
      answers: (sess.answers as Record<string, number | string>) || {},
      essayScores: sess.essay_scores || null,
      violationCount: sess.violation_count || 0,
      mcCorrect: sess.mc_correct,
      mcTotal: sess.mc_total,
      finalScore: sess.final_score,
      scoreBreakdown,
      questions,
    },
  };
}

/**
 * Cek status sesi siswa secara super ringan (1 single DB roundtrip, ~150B payload)
 * Menggantikan Supabase Realtime WebSocket di sisi siswa sehingga aman untuk 500+ siswa serentak.
 */
export async function getStudentSessionStatus(sessionToken: string): Promise<{
  valid: boolean;
  sessionInvalidated?: boolean;
  status?: "active" | "locked" | "finished";
  deadlineAt?: string;
  durationMinutes?: number;
  serverNow?: string;
  questionsFingerprint?: string | null;
  error?: string;
}> {
  if (!sessionToken) {
    return { valid: false, sessionInvalidated: true, error: "Sesi tidak ditemukan." };
  }

  const admin = getSupabaseAdmin();
  const secretHash = crypto.createHash("sha256").update(sessionToken).digest("hex");

  const { data: fastRes, error: fastErr } = await (admin.rpc as any)(
    "get_student_session_status_fast",
    { p_secret_hash: secretHash }
  );

  if (!fastErr && fastRes && typeof fastRes === "object") {
    if (!fastRes.valid) {
      return {
        valid: false,
        sessionInvalidated: Boolean(fastRes.sessionInvalidated),
        error: fastRes.error || "Sesi tidak valid.",
      };
    }
    return {
      valid: true,
      status: fastRes.status,
      ...(fastRes.deadlineAt ? { deadlineAt: new Date(fastRes.deadlineAt).toISOString() } : {}),
      durationMinutes: fastRes.durationMinutes ?? 60,
      serverNow: fastRes.serverNow ? new Date(fastRes.serverNow).toISOString() : new Date().toISOString(),
      questionsFingerprint: fastRes.questionsFingerprint ?? null,
    };
  }

  // Fallback jika RPC belum diterapkan
  const { data: secretRow } = await (admin.from("exam_session_secrets") as any)
    .select(
      "session_id, exam_sessions(id, status, schedule_id, student_id, deadline_at, students(is_active), exam_schedules(ends_at, duration_minutes))"
    )
    .eq("secret_hash", secretHash)
    .maybeSingle();

  const sess = (secretRow as any)?.exam_sessions;
  if (!secretRow || !sess) {
    return { valid: false, sessionInvalidated: true, error: "Sesi telah berakhir atau tidak sah." };
  }

  const studentData = sess.students as any;
  const scheduleData = sess.exam_schedules as any;
  if (
    sess.status !== "finished" &&
    (!sess.schedule_id || !sess.student_id || !studentData || !scheduleData || studentData.is_active === false)
  ) {
    await (admin.from("exam_sessions") as any).delete().eq("id", sess.id).neq("status", "finished");
    return {
      valid: false,
      sessionInvalidated: true,
      error: "Sesi ujian telah dihentikan karena jadwal ujian atau akun siswa sudah dihapus.",
    };
  }

  return {
    valid: true,
    status: sess.status,
    deadlineAt: computeEffectiveDeadlineIso(sess.deadline_at, scheduleData?.ends_at),
    durationMinutes: scheduleData?.duration_minutes ?? 60,
    serverNow: new Date().toISOString(),
    questionsFingerprint: null,
  };
}

/**
 * Autosave jawaban siswa (1 single DB roundtrip via RPC save_student_answer_fast)
 */
export async function saveStudentAnswer(
  sessionToken: string,
  questionId: string,
  answer: number | string | number[]
): Promise<{ success: boolean; sessionInvalidated?: boolean; error?: string }> {
  const admin = getSupabaseAdmin();
  const secretHash = crypto.createHash("sha256").update(sessionToken).digest("hex");

  // Sanitasi jawaban: jika teks esai, batasi maksimal 5000 karakter. Jika array angka (MC atau Kategori), sanitasi angka valid
  let sanitizedAnswer: any = answer;
  if (typeof answer === "string") {
    sanitizedAnswer = answer.slice(0, 5000);
  } else if (Array.isArray(answer)) {
    sanitizedAnswer = answer.map((n) => {
      if (n === null || n === undefined || Number.isNaN(Number(n))) return -1;
      const num = Number(n);
      return Number.isInteger(num) ? num : -1;
    });
  }

  // Jalur cepat: 1 single roundtrip ke DB (validasi secret, status, deadline+ends_at, question_ids & atomic JSONB merge)
  const { data: fastRes, error: fastErr } = await (admin.rpc as any)("save_student_answer_fast", {
    p_secret_hash: secretHash,
    p_question_id: questionId,
    p_answer: sanitizedAnswer,
  });

  if (!fastErr && fastRes && typeof fastRes === "object") {
    return fastRes.success
      ? { success: true }
      : {
        success: false,
        sessionInvalidated: Boolean(fastRes.sessionInvalidated),
        error: fastRes.error || "Gagal menyimpan jawaban.",
      };
  }

  // Fallback jika RPC save_student_answer_fast belum diterapkan di suatu environment
  const { data: secretRow } = await (admin
    .from("exam_session_secrets") as any)
    .select("session_id")
    .eq("secret_hash", secretHash)
    .maybeSingle();

  if (!secretRow) return { success: false, sessionInvalidated: true, error: "Sesi tidak valid." };

  const { data: sess } = await (admin
    .from("exam_sessions") as any)
    .select("id, status, schedule_id, student_id, answers, question_ids, deadline_at, exam_schedules(ends_at)")
    .eq("id", secretRow.session_id)
    .maybeSingle();

  if (!sess) {
    return { success: false, sessionInvalidated: true, error: "Sesi ujian sudah tidak tersedia." };
  }
  if (sess.status !== "finished" && (!sess.schedule_id || !sess.student_id || !sess.exam_schedules)) {
    await (admin.from("exam_sessions") as any).delete().eq("id", sess.id).neq("status", "finished");
    return { success: false, sessionInvalidated: true, error: "Jadwal ujian atau akun siswa telah dihapus." };
  }
  if (sess.status !== "active") {
    return { success: false, error: "Sesi ujian sedang terkunci atau sudah selesai." };
  }

  const effectiveDeadlineIso = computeEffectiveDeadlineIso(
    sess.deadline_at,
    (sess.exam_schedules as any)?.ends_at
  );
  // Validasi batas waktu pengerjaan ujian (toleransi clock drift 15 detik)
  if (effectiveDeadlineIso && Date.now() > Date.parse(effectiveDeadlineIso) + 15000) {
    return { success: false, error: "Waktu ujian telah berakhir." };
  }

  // Validasi ID Soal terdaftar di sesi ujian siswa
  if (sess.question_ids && !sess.question_ids.includes(questionId)) {
    return { success: false, error: "Soal tidak terdaftar pada sesi ujian ini." };
  }

  const { data: merged, error: rpcErr } = await (admin.rpc as any)("merge_student_answer", {
    p_session_id: sess.id,
    p_question_id: questionId,
    p_answer: sanitizedAnswer,
  });

  if (!rpcErr) {
    if (!merged) return { success: false, error: "Sesi ujian tidak aktif." };
    return { success: true };
  }

  const currentAnswers = (sess.answers as Record<string, any>) || {};
  currentAnswers[questionId] = sanitizedAnswer;

  const { error } = await (admin
    .from("exam_sessions") as any)
    .update({ answers: currentAnswers, last_seen_at: new Date().toISOString() })
    .eq("id", sess.id);

  if (error) return { success: false, error: "Gagal menyimpan jawaban." };
  return { success: true };
}

/**
 * Catat Pelanggaran dan Berikan Penalti:
 * - Pelanggaran ke-1: Warning (status tetap 'active', violation_count = 1).
 * - Pelanggaran ke-2 dst: Lock (status = 'locked', dibuatkan unlock_code acak, violation_count >= 2).
 */
export async function recordStudentViolationAndLock(
  sessionToken: string,
  violationType: string
): Promise<{
  locked: boolean;
  isWarning: boolean;
  violationCount: number;
  error?: string;
}> {
  const admin = getSupabaseAdmin();
  const secretHash = crypto.createHash("sha256").update(sessionToken).digest("hex");

  const { data: secretRow } = await (admin
    .from("exam_session_secrets") as any)
    .select("session_id, exam_sessions(id, status, violation_count, unlock_code)")
    .eq("secret_hash", secretHash)
    .maybeSingle();

  const sess = (secretRow as any)?.exam_sessions;
  if (!secretRow) return { locked: false, isWarning: false, violationCount: 0, error: "Sesi tidak valid." };
  if (!sess || sess.status === "finished") return { locked: false, isWarning: false, violationCount: 0 };

  const currentCount = sess.violation_count || 0;
  const newCount = currentCount + 1;

  // Aturan Tegas:
  // Pelanggaran pertama (newCount === 1) -> WARNING SAJA (Belum terkunci)
  if (newCount === 1) {
    await Promise.all([
      (admin.from("exam_sessions") as any)
        .update({
          violation_count: newCount,
          last_seen_at: new Date().toISOString(),
        })
        .eq("id", sess.id),
      (admin.from("violations") as any).insert({
        session_id: sess.id,
        kind: `[WARNING 1] ${violationType}`.slice(0, 40),
      }),
    ]);

    return { locked: false, isWarning: true, violationCount: newCount };
  }

  // Pelanggaran ke-2 atau lebih (newCount >= 2) -> LANGSUNG TERKUNCI (LOCK)
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = sess.unlock_code;
  if (!code) {
    const bytes = crypto.randomBytes(6);
    code = Array.from(bytes)
      .map((b) => alphabet[b % alphabet.length])
      .join("");
  }

  await Promise.all([
    (admin.from("exam_sessions") as any)
      .update({
        status: "locked",
        unlock_code: code,
        violation_count: newCount,
        last_seen_at: new Date().toISOString(),
      })
      .eq("id", sess.id),
    (admin.from("violations") as any).insert({
      session_id: sess.id,
      kind: `[LOCK - KE-${newCount}] ${violationType}`.slice(0, 40),
    }),
  ]);

  return {
    locked: true,
    isWarning: false,
    violationCount: newCount,
  };
}

/**
 * Siswa memasukkan token buka kunci (yang didapat dari pengawas)
 */
export async function unlockStudentExamSession(
  sessionToken: string,
  enteredToken: string
): Promise<{ success: boolean; sessionInvalidated?: boolean; error?: string }> {
  const admin = getSupabaseAdmin();
  const secretHash = crypto.createHash("sha256").update(sessionToken).digest("hex");

  const { data: secretRow } = await (admin
    .from("exam_session_secrets") as any)
    .select("session_id, exam_sessions(id, status, unlock_code, schedule_id, student_id)")
    .eq("secret_hash", secretHash)
    .maybeSingle();

  if (!secretRow) return { success: false, sessionInvalidated: true, error: "Sesi tidak valid atau sudah dihapus." };

  const sess = (secretRow as any)?.exam_sessions;
  if (!sess) return { success: false, sessionInvalidated: true, error: "Sesi tidak ditemukan atau sudah dihapus." };
  if (sess.status !== "finished" && (!sess.schedule_id || !sess.student_id)) {
    await (admin.from("exam_sessions") as any).delete().eq("id", sess.id).neq("status", "finished");
    return {
      success: false,
      sessionInvalidated: true,
      error: "Jadwal ujian atau akun siswa telah dihapus. Sesi dihentikan.",
    };
  }
  if (sess.status !== "locked") return { success: true }; // sudah dibuka

  if (!sess.unlock_code || sess.unlock_code.toUpperCase() !== enteredToken.trim().toUpperCase()) {
    return { success: false, error: "Token pembuka kunci salah! Silakan tanyakan ke pengawas ruangan." };
  }

  // Buka kunci kembali ke active
  await (admin
    .from("exam_sessions") as any)
    .update({
      status: "active",
      unlock_code: null,
      last_seen_at: new Date().toISOString(),
    })
    .eq("id", sess.id);

  return { success: true };
}

/**
 * Selesaikan ujian & hitung skor PG di server (Aman tanpa bocor kunci)
 */
export async function finishStudentExamSession(
  sessionToken: string
): Promise<{
  success: boolean;
  mcCorrect?: number;
  mcTotal?: number;
  score?: number | null;
  scoreBreakdown?: ScoreBreakdown;
  error?: string;
}> {
  const admin = getSupabaseAdmin();
  const secretHash = crypto.createHash("sha256").update(sessionToken).digest("hex");

  // Jalur cepat: 1 SINGLE DB ROUNDTRIP via RPC finish_student_exam_fast
  const { data: fastRes, error: fastErr } = await (admin.rpc as any)("finish_student_exam_fast", {
    p_secret_hash: secretHash,
  });

  if (!fastErr && fastRes && typeof fastRes === "object") {
    if (!fastRes.success) {
      return { success: false, error: fastRes.error || "Gagal menyelesaikan ujian." };
    }
    return {
      success: true,
      mcCorrect: fastRes.mcCorrect,
      mcTotal: fastRes.mcTotal,
      score: fastRes.score,
      scoreBreakdown: fastRes.scoreBreakdown,
    };
  }

  // Fallback jika RPC finish_student_exam_fast belum diterapkan di suatu environment
  const { data: secretRow } = await (admin
    .from("exam_session_secrets") as any)
    .select(
      "session_id, exam_sessions(id, question_ids, answers, status, mc_correct, mc_total, final_score, score_breakdown)"
    )
    .eq("secret_hash", secretHash)
    .maybeSingle();

  const sess = (secretRow as any)?.exam_sessions;
  if (!secretRow || !sess) return { success: false, error: "Sesi tidak valid." };
  if (sess.status === "finished") {
    return {
      success: true,
      mcCorrect: sess.mc_correct,
      mcTotal: sess.mc_total,
      score: sess.final_score,
      scoreBreakdown: sess.score_breakdown,
    };
  }

  // Ambil soal dengan kunci jawaban untuk dinilai di SERVER
  const qIds: string[] = sess.question_ids || [];
  const { data: questions } =
    qIds.length > 0
      ? await (admin.from("questions") as any)
        .select("id, kind, answer, answers")
        .in("id", qIds)
      : { data: [] };

  const studentAnswers = (sess.answers as Record<string, any>) || {};
  const { breakdown, mcCorrect: roundedMcCorrect, mcTotal, hasEssay, initialEssayScores } = computeScoreBreakdown(
    questions ?? [],
    studentAnswers,
  );
  const finalScoreVal = hasEssay ? null : mcTotal > 0 ? Math.round((roundedMcCorrect / mcTotal) * 100) : 0;

  await (admin
    .from("exam_sessions") as any)
    .update({
      status: "finished",
      mc_correct: roundedMcCorrect,
      mc_total: mcTotal,
      essay_scores: initialEssayScores,
      final_score: finalScoreVal,
      score_breakdown: breakdown,
      finished_at: new Date().toISOString(),
    })
    .eq("id", sess.id);

  return {
    success: true,
    mcCorrect: roundedMcCorrect,
    mcTotal,
    score: finalScoreVal,
    scoreBreakdown: breakdown,
  };
}

/**
 * Siswa keluar / membatalkan sesi sebelum ujian selesai.
 * Jika siswa belum menjawab apapun atau sesi belum selesai, hapus exam_sessions agar pengawas
 * tidak melihat status siswa aktif/hijau (tampil netral tanpa status aktif).
 */
export async function logoutStudentExamSession(sessionToken: string): Promise<{ success: boolean }> {
  try {
    const admin = getSupabaseAdmin();
    const secretHash = crypto.createHash("sha256").update(sessionToken).digest("hex");

    const { data: secretRow } = await (admin
      .from("exam_session_secrets") as any)
      .select("session_id, exam_sessions(id, status)")
      .eq("secret_hash", secretHash)
      .maybeSingle();

    const sess = (secretRow as any)?.exam_sessions;
    if (sess && sess.status !== "finished") {
      await (admin.from("exam_sessions") as any).delete().eq("id", sess.id);
    }
  } catch (err) {
    console.error("Gagal logout student exam session:", err);
  }

  return { success: true };
}

