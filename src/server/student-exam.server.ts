import { getSupabaseAdmin } from "./supabase-admin";
import crypto from "node:crypto";
import { computeScoreBreakdown, type ScoreBreakdown } from "@/lib/score-breakdown";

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

/**
 * Validasi login siswa: NIS & Token Sesi Ujian
 * Siswa otomatis dipetakan ke jadwal yang aktif pada waktu saat ini
 */
export async function loginStudentWithNisAndToken(
  nis: string,
  token: string,
  clientIp?: string
): Promise<{ success: boolean; sessionToken?: string; error?: string; inactiveStudent?: boolean }> {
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

  // Proteksi Brute-Force: Maksimal 10 kegagalan login dalam 5 menit terakhir untuk NIS ini
  const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const { count: failedAttempts } = await admin
    .from("student_login_attempts")
    .select("id", { count: "exact", head: true })
    .eq("nis", cleanNis)
    .eq("success", false)
    .gte("created_at", fiveMinAgo);

  if ((failedAttempts ?? 0) >= 10) {
    return {
      success: false,
      error: "Terlalu banyak percobaan login gagal untuk NIS ini. Harap tunggu beberapa menit sebelum mencoba lagi.",
    };
  }

  // 1. Ambil data siswa (utamakan exact match yang memakai unique index, fallback case-insensitive untuk keyboard HP)
  let { data: student, error: studentErr } = await (admin
    .from("students") as any)
    .select("id, nis, name, class_id, is_active, classes(id, name, grade)")
    .eq("nis", cleanNis)
    .maybeSingle();

  if (!student && !studentErr) {
    const fallbackRes = await (admin
      .from("students") as any)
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

  // 2. Cari jadwal ujian aktif untuk kelas siswa
  const now = new Date().toISOString();
  const { data: schedules, error: schedErr } = await (admin
    .from("exam_schedules") as any)
    .select("id, access_token, starts_at, ends_at, duration_minutes, subject_id, room")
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

  // Catat login berhasil
  await (admin.from("student_login_attempts") as any).insert({
    nis: cleanNis,
    ip: clientIp,
    success: true,
  });

  // 3. Ambil / buat sesi ujian (exam_sessions)
  let { data: session } = await (admin
    .from("exam_sessions") as any)
    .select("id, status, deadline_at")
    .eq("schedule_id", activeSchedule.id)
    .eq("student_id", student.id)
    .maybeSingle();

  if (!session) {
    // Ambil semua soal untuk kelas dan mapel ini
    const { data: qList } = await (admin
      .from("questions") as any)
      .select("id, kind")
      .eq("class_id", student.class_id)
      .eq("subject_id", activeSchedule.subject_id)
      .order("created_at");

    // Acak urutan jenis soal, lalu acak urutan soal di dalam tiap jenis.
    // Urutan disimpan di question_ids sehingga tetap konsisten bila siswa login ulang.
    const questionIds = shuffleByKind(qList ?? []);
    const deadline = new Date(Date.now() + activeSchedule.duration_minutes * 60 * 1000).toISOString();

    const { data: newSession, error: createErr } = await (admin
      .from("exam_sessions") as any)
      .insert({
        schedule_id: activeSchedule.id,
        student_id: student.id,
        status: "active",
        question_ids: questionIds,
        answers: {},
        violation_count: 0,
        deadline_at: deadline,
      })
      .select("id, status, deadline_at")
      .single();

    if (createErr || !newSession) {
      return { success: false, error: "Gagal membuat sesi ujian. Silakan coba lagi." };
    }
    session = newSession;
  }

  // 4. Generate token sesi aman (cookie hash)
  const sessionToken = crypto.randomBytes(32).toString("hex");
  const secretHash = crypto.createHash("sha256").update(sessionToken).digest("hex");

  await (admin.from("exam_session_secrets") as any).upsert({
    session_id: session!.id,
    secret_hash: secretHash,
  });

  return { success: true, sessionToken };
}

/**
 * Validasi sesi siswa dan kembalikan data ujian (Soal TANPA kunci jawaban)
 */
export async function getStudentExamData(
  sessionToken: string
): Promise<{ sessionInfo?: StudentExamSessionInfo; error?: string }> {
  if (!sessionToken) return { error: "Sesi tidak ditemukan. Harap login kembali." };

  const admin = getSupabaseAdmin();
  const secretHash = crypto.createHash("sha256").update(sessionToken).digest("hex");

  const { data: secretRow } = await (admin
    .from("exam_session_secrets") as any)
    .select("session_id")
    .eq("secret_hash", secretHash)
    .maybeSingle();

  if (!secretRow) {
    return { error: "Sesi telah berakhir atau tidak sah. Silakan login kembali." };
  }

  const { data: sess, error: sessErr } = await (admin
    .from("exam_sessions") as any)
    .select(`
      id, student_id, schedule_id, status, question_ids, answers, essay_scores, violation_count, deadline_at, last_seen_at, mc_correct, mc_total, final_score, score_breakdown,
      students (id, nis, name, class_id, classes (id, name, grade)),
      exam_schedules (id, duration_minutes, room, subject_id, subjects (id, name))
    `)
    .eq("id", secretRow.session_id)
    .single();

  if (sessErr || !sess) {
    return { error: "Gagal memuat data sesi ujian." };
  }

  // Update last_seen_at maksimal 1x per 60 detik agar tidak memicu Realtime Storm ke dashboard pengawas
  const lastSeenMs = sess.last_seen_at ? new Date(sess.last_seen_at).getTime() : 0;
  if (!lastSeenMs || Date.now() - lastSeenMs > 60_000) {
    await (admin.from("exam_sessions") as any)
      .update({ last_seen_at: new Date().toISOString() })
      .eq("id", sess.id);
  }

  const studentData = sess.students as any;
  const scheduleData = sess.exam_schedules as any;
  const classId: string | undefined = studentData?.class_id;
  const subjectId: string | undefined = scheduleData?.subject_id;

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

  const isFinished = sess.status === "finished";

  if (!isFinished && classId && subjectId) {
    // Saat ujian masih berlangsung, sinkronkan otomatis dengan bank soal terbaru (jika guru menambah/mengedit/menghapus soal)
    // Kolom answer/answers TIDAK pernah diambil demi keamanan ujian
    const { data: latestQuestions } = await (admin.from("questions") as any)
      .select("id, kind, question, options, categories, image_url, option_images")
      .eq("class_id", classId)
      .eq("subject_id", subjectId)
      .order("created_at", { ascending: true });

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

    // Urutkan sesuai question_ids
    if (rawQuestions) {
      const map = new Map(rawQuestions.map((q: any) => [q.id, q]));
      questions = questionIds
        .map((qid: string) => map.get(qid))
        .filter(Boolean) as any[];
    }
  }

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
      deadlineAt: sess.deadline_at,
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
 * Autosave jawaban siswa
 */
export async function saveStudentAnswer(
  sessionToken: string,
  questionId: string,
  answer: number | string | number[]
): Promise<{ success: boolean; error?: string }> {
  const admin = getSupabaseAdmin();
  const secretHash = crypto.createHash("sha256").update(sessionToken).digest("hex");

  const { data: secretRow } = await (admin
    .from("exam_session_secrets") as any)
    .select("session_id")
    .eq("secret_hash", secretHash)
    .maybeSingle();

  if (!secretRow) return { success: false, error: "Sesi tidak valid." };

  const { data: sess } = await (admin
    .from("exam_sessions") as any)
    .select("id, status, answers, question_ids, deadline_at")
    .eq("id", secretRow.session_id)
    .single();

  if (!sess || sess.status !== "active") {
    return { success: false, error: "Sesi ujian sedang terkunci atau sudah selesai." };
  }

  // Validasi batas waktu pengerjaan ujian (toleransi clock drift 10 detik)
  if (sess.deadline_at && Date.now() > new Date(sess.deadline_at).getTime() + 10000) {
    return { success: false, error: "Waktu ujian telah berakhir." };
  }

  // Validasi ID Soal terdaftar di sesi ujian siswa
  if (sess.question_ids && !sess.question_ids.includes(questionId)) {
    return { success: false, error: "Soal tidak terdaftar pada sesi ujian ini." };
  }

  // Sanitasi jawaban: jika teks esai, batasi maksimal 5000 karakter. Jika array angka (MC atau Kategori), sanitasi angka valid
  let sanitizedAnswer: any = answer;
  if (typeof answer === "string") {
    sanitizedAnswer = answer.slice(0, 5000);
  } else if (Array.isArray(answer)) {
    // Array pilihan MC atau array indeks kategori tiap baris pernyataan (nilai -1 menandakan baris belum dipilih)
    sanitizedAnswer = answer.map((n) => {
      if (n === null || n === undefined || Number.isNaN(Number(n))) return -1;
      const num = Number(n);
      return Number.isInteger(num) ? num : -1;
    });
  }

  // Gunakan atomic JSONB merge via RPC agar klik cepat antar soal tidak saling menimpa (anti race condition)
  const { data: merged, error: rpcErr } = await (admin.rpc as any)("merge_student_answer", {
    p_session_id: sess.id,
    p_question_id: questionId,
    p_answer: sanitizedAnswer,
  });

  if (!rpcErr) {
    if (!merged) return { success: false, error: "Sesi ujian tidak aktif." };
    return { success: true };
  }

  // Fallback jika migrasi RPC belum diterapkan di suatu environment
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
    .select("session_id")
    .eq("secret_hash", secretHash)
    .maybeSingle();

  if (!secretRow) return { locked: false, isWarning: false, violationCount: 0, error: "Sesi tidak valid." };

  const { data: sess } = await (admin
    .from("exam_sessions") as any)
    .select("id, status, violation_count, unlock_code")
    .eq("id", secretRow.session_id)
    .single();

  if (!sess || sess.status === "finished") return { locked: false, isWarning: false, violationCount: 0 };

  const currentCount = sess.violation_count || 0;
  const newCount = currentCount + 1;

  // Aturan Tegas:
  // Pelanggaran pertama (newCount === 1) -> WARNING SAJA (Belum terkunci)
  if (newCount === 1) {
    await (admin
      .from("exam_sessions") as any)
      .update({
        violation_count: newCount,
        last_seen_at: new Date().toISOString(),
      })
      .eq("id", sess.id);

    await (admin.from("violations") as any).insert({
      session_id: sess.id,
      kind: `[WARNING 1] ${violationType}`,
    });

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

  await (admin
    .from("exam_sessions") as any)
    .update({
      status: "locked",
      unlock_code: code,
      violation_count: newCount,
      last_seen_at: new Date().toISOString(),
    })
    .eq("id", sess.id);

  await (admin.from("violations") as any).insert({
    session_id: sess.id,
    kind: `[LOCK - KE-${newCount}] ${violationType}`,
  });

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
): Promise<{ success: boolean; error?: string }> {
  const admin = getSupabaseAdmin();
  const secretHash = crypto.createHash("sha256").update(sessionToken).digest("hex");

  const { data: secretRow } = await (admin
    .from("exam_session_secrets") as any)
    .select("session_id")
    .eq("secret_hash", secretHash)
    .maybeSingle();

  if (!secretRow) return { success: false, error: "Sesi tidak valid." };

  const { data: sess } = await (admin
    .from("exam_sessions") as any)
    .select("id, status, unlock_code")
    .eq("id", secretRow.session_id)
    .single();

  if (!sess) return { success: false, error: "Sesi tidak ditemukan." };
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

  const { data: secretRow } = await (admin
    .from("exam_session_secrets") as any)
    .select("session_id")
    .eq("secret_hash", secretHash)
    .maybeSingle();

  if (!secretRow) return { success: false, error: "Sesi tidak valid." };

  const { data: sess } = await (admin
    .from("exam_sessions") as any)
    .select("id, question_ids, answers, status")
    .eq("id", secretRow.session_id)
    .single();

  if (!sess) return { success: false, error: "Sesi tidak ditemukan." };
  if (sess.status === "finished") return { success: true };

  // Ambil soal dengan kunci jawaban untuk dinilai di SERVER
  const qIds = sess.question_ids || [];
  const { data: questions } = await (admin
    .from("questions") as any)
    .select("id, kind, answer, answers")
    .in("id", qIds);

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
      .select("session_id")
      .eq("secret_hash", secretHash)
      .maybeSingle();

    if (!secretRow) return { success: true };

    const { data: sess } = await (admin
      .from("exam_sessions") as any)
      .select("id, status, answers")
      .eq("id", secretRow.session_id)
      .maybeSingle();

    if (sess) {
      // Jika statusnya belum selesai, hapus sesi agar pengawas melihat siswa belum aktif/belum masuk
      if (sess.status !== "finished") {
        await (admin.from("exam_sessions") as any).delete().eq("id", sess.id);
      }
    }
  } catch (err) {
    console.error("Gagal logout student exam session:", err);
  }

  return { success: true };
}

