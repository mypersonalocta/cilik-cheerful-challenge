import { getSupabaseAdmin } from "./supabase-admin";
import crypto from "node:crypto";
import { computeScoreBreakdown, type ScoreBreakdown } from "@/lib/score-breakdown";

/**
 * Cache in-memory berumur pendek (TTL 15 detik) + in-flight request coalescing
 * untuk menghadapi 500+ siswa serentak login & memuat soal di jam ujian yang sama.
 * Mengurangi ratusan query SELECT identik ke Supabase menjadi 1 query per kelas per 15 detik.
 */
interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}
const questionsCache = new Map<string, CacheEntry<any[]>>();
const questionsInFlight = new Map<string, Promise<any[]>>();
const schedulesCache = new Map<string, CacheEntry<any[]>>();
const schedulesInFlight = new Map<string, Promise<any[]>>();
const secretSessionCache = new Map<string, CacheEntry<string>>();
const sessionWriteChains = new Map<string, Promise<unknown>>();

/**
 * Mutex per-session di memory server: memastikan operasi tulis (autosave / submit)
 * untuk sesi siswa yang sama selalu dieksekusi berurutan (ANTI race-condition / jawaban tertimpa!).
 */
async function withSessionWriteLock<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
  const prev = sessionWriteChains.get(sessionId) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((res) => {
    release = res;
  });
  const chained = prev.then(() => next);
  sessionWriteChains.set(sessionId, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (sessionWriteChains.get(sessionId) === chained) {
      sessionWriteChains.delete(sessionId);
    }
  }
}

/** Lookup session_id dari token cookie dengan cache 30 menit (memangkas 1 query DB per autosave/submit) */
async function resolveSessionIdByToken(admin: any, sessionToken: string): Promise<string | null> {
  const secretHash = crypto.createHash("sha256").update(sessionToken).digest("hex");
  const now = Date.now();
  const cached = secretSessionCache.get(secretHash);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }
  const { data: secretRow } = await (admin
    .from("exam_session_secrets") as any)
    .select("session_id")
    .eq("secret_hash", secretHash)
    .maybeSingle();
  if (!secretRow?.session_id) return null;
  if (secretSessionCache.size > 2000) {
    secretSessionCache.clear();
  }
  secretSessionCache.set(secretHash, { data: secretRow.session_id, expiresAt: now + 30 * 60_000 });
  return secretRow.session_id;
}

function sanitizeAnswerValue(answer: unknown): any {
  if (typeof answer === "string") {
    return answer.slice(0, 5000);
  }
  if (Array.isArray(answer)) {
    return answer.map((n) => {
      if (n === null || n === undefined || Number.isNaN(Number(n))) return -1;
      const num = Number(n);
      return Number.isInteger(num) ? num : -1;
    });
  }
  if (typeof answer === "number" && Number.isFinite(answer)) {
    return answer;
  }
  return answer;
}

async function getCachedQuestionsForExam(
  admin: any,
  classId: string,
  subjectId: string,
): Promise<any[]> {
  const key = `${classId}::${subjectId}`;
  const now = Date.now();
  const hit = questionsCache.get(key);
  if (hit && hit.expiresAt > now) {
    return hit.data;
  }
  const existingPromise = questionsInFlight.get(key);
  if (existingPromise) {
    return existingPromise;
  }
  const promise = (async () => {
    try {
      const { data } = await (admin.from("questions") as any)
        .select("id, kind, question, options, categories, image_url, option_images")
        .eq("class_id", classId)
        .eq("subject_id", subjectId)
        .order("created_at", { ascending: true });
      const rows = data || [];
      questionsCache.set(key, { data: rows, expiresAt: Date.now() + 15_000 });
      return rows;
    } finally {
      questionsInFlight.delete(key);
    }
  })();
  questionsInFlight.set(key, promise);
  return promise;
}

async function getCachedActiveSchedulesForClass(admin: any, classId: string): Promise<any[]> {
  const now = Date.now();
  const hit = schedulesCache.get(classId);
  if (hit && hit.expiresAt > now) {
    return hit.data;
  }
  const existingPromise = schedulesInFlight.get(classId);
  if (existingPromise) {
    return existingPromise;
  }
  const promise = (async () => {
    try {
      const nowIso = new Date().toISOString();
      const { data } = await (admin.from("exam_schedules") as any)
        .select("id, access_token, starts_at, ends_at, duration_minutes, subject_id, room")
        .eq("class_id", classId)
        .lte("starts_at", nowIso)
        .gte("ends_at", nowIso);
      const rows = data || [];
      schedulesCache.set(classId, { data: rows, expiresAt: Date.now() + 10_000 });
      return rows;
    } finally {
      schedulesInFlight.delete(classId);
    }
  })();
  schedulesInFlight.set(classId, promise);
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
    .ilike("nis", cleanNis)
    .eq("success", false)
    .gte("attempted_at", fiveMinAgo);

  if ((failedAttempts ?? 0) >= 10) {
    return {
      success: false,
      error: "Terlalu banyak percobaan login gagal untuk NIS ini. Harap tunggu beberapa menit sebelum mencoba lagi.",
    };
  }

  // 1. Ambil data siswa (case-insensitive agar tidak terpengaruh autocapitalize keyboard HP)
  const { data: student, error: studentErr } = await (admin
    .from("students") as any)
    .select("id, nis, name, class_id, is_active, classes(id, name, grade)")
    .ilike("nis", cleanNis)
    .maybeSingle();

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

  // 2. Cari jadwal ujian aktif untuk kelas siswa (menggunakan cache 10 detik + coalescing untuk 500+ login serentak)
  const schedules = await getCachedActiveSchedulesForClass(admin, student.class_id);

  if (!schedules || schedules.length === 0) {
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
    // Ambil semua soal untuk kelas dan mapel ini (memakai cache 15 detik + coalescing agar 500 siswa tidak membombardir DB)
    const qList = await getCachedQuestionsForExam(admin, student.class_id, activeSchedule.subject_id);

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

  // Throttle update last_seen_at (maks 1x per 60 detik) untuk mencegah beban tulis DB & Realtime storm saat banyak siswa aktif
  const lastSeenMs = sess.last_seen_at ? new Date(sess.last_seen_at).getTime() : 0;
  if (!lastSeenMs || Date.now() - lastSeenMs > 60_000) {
    await (admin.from("exam_sessions") as any).update({ last_seen_at: new Date().toISOString() }).eq("id", sess.id);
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
    // Saat ujian masih berlangsung, sinkronkan otomatis dengan bank soal terbaru (memakai cache 15 detik + coalescing)
    // Kolom answer/answers TIDAK pernah diambil demi keamanan ujian
    const latestQuestions = await getCachedQuestionsForExam(admin, classId, subjectId);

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
 * Autosave batch jawaban siswa (aman dari race condition via per-session write lock)
 */
export async function saveStudentAnswersBatch(
  sessionToken: string,
  answersPatch: Record<string, number | string | number[]>
): Promise<{ success: boolean; error?: string }> {
  const entries = Object.entries(answersPatch || {});
  if (entries.length === 0) return { success: true };

  const admin = getSupabaseAdmin();
  const sessionId = await resolveSessionIdByToken(admin, sessionToken);
  if (!sessionId) return { success: false, error: "Sesi tidak valid." };

  return withSessionWriteLock(sessionId, async () => {
    const { data: sess } = await (admin
      .from("exam_sessions") as any)
      .select("id, status, answers, question_ids, deadline_at")
      .eq("id", sessionId)
      .single();

    if (!sess || sess.status !== "active") {
      return { success: false, error: "Sesi ujian sedang terkunci atau sudah selesai." };
    }

    // Validasi batas waktu pengerjaan ujian (toleransi clock drift 15 detik)
    if (sess.deadline_at && Date.now() > new Date(sess.deadline_at).getTime() + 15000) {
      return { success: false, error: "Waktu ujian telah berakhir." };
    }

    const allowedQIds = new Set<string>(sess.question_ids || []);
    const currentAnswers: Record<string, any> = { ...((sess.answers as Record<string, any>) || {}) };
    let applied = 0;

    for (const [qid, rawVal] of entries) {
      if (allowedQIds.size > 0 && !allowedQIds.has(qid)) continue;
      currentAnswers[qid] = sanitizeAnswerValue(rawVal);
      applied++;
    }

    if (applied === 0) {
      return { success: false, error: "Soal tidak terdaftar pada sesi ujian ini." };
    }

    const { error } = await (admin
      .from("exam_sessions") as any)
      .update({ answers: currentAnswers, last_seen_at: new Date().toISOString() })
      .eq("id", sess.id);

    if (error) return { success: false, error: "Gagal menyimpan jawaban." };
    return { success: true };
  });
}

/**
 * Autosave 1 jawaban siswa (wrapper backward-compatible ke saveStudentAnswersBatch)
 */
export async function saveStudentAnswer(
  sessionToken: string,
  questionId: string,
  answer: number | string | number[]
): Promise<{ success: boolean; error?: string }> {
  return saveStudentAnswersBatch(sessionToken, { [questionId]: answer });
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
 * Selesaikan ujian & hitung skor PG di server (Aman tanpa bocor kunci).
 * Menerima finalAnswers opsional dari layar siswa untuk digabungkan secara atomik sebelum penilaian
 * sehingga 100% jawaban terakhir siswa terjamin tersimpan & dinilai akurat!
 */
export async function finishStudentExamSession(
  sessionToken: string,
  finalAnswers?: Record<string, number | string | number[]>
): Promise<{
  success: boolean;
  mcCorrect?: number;
  mcTotal?: number;
  score?: number | null;
  scoreBreakdown?: ScoreBreakdown;
  error?: string;
}> {
  const admin = getSupabaseAdmin();
  const sessionId = await resolveSessionIdByToken(admin, sessionToken);
  if (!sessionId) return { success: false, error: "Sesi tidak valid." };

  return withSessionWriteLock(sessionId, async () => {
    const { data: sess } = await (admin
      .from("exam_sessions") as any)
      .select("id, question_ids, answers, status")
      .eq("id", sessionId)
      .single();

    if (!sess) return { success: false, error: "Sesi tidak ditemukan." };
    if (sess.status === "finished") return { success: true };

    // Gabungkan jawaban terakhir dari layar siswa (jika dikirim) agar tidak ada jawaban yang tertinggal/tertimpa
    const qIds: string[] = sess.question_ids || [];
    const allowedQIds = new Set<string>(qIds);
    const mergedAnswers: Record<string, any> = { ...((sess.answers as Record<string, any>) || {}) };

    if (finalAnswers && typeof finalAnswers === "object") {
      for (const [qid, rawVal] of Object.entries(finalAnswers)) {
        if (allowedQIds.size > 0 && !allowedQIds.has(qid)) continue;
        mergedAnswers[qid] = sanitizeAnswerValue(rawVal);
      }
    }

    // Ambil soal dengan kunci jawaban untuk dinilai di SERVER
    const { data: questions } = await (admin
      .from("questions") as any)
      .select("id, kind, answer, answers")
      .in("id", qIds);

    const { breakdown, mcCorrect: roundedMcCorrect, mcTotal, hasEssay, initialEssayScores } = computeScoreBreakdown(
      questions ?? [],
      mergedAnswers,
    );
    const finalScoreVal = hasEssay ? null : mcTotal > 0 ? Math.round((roundedMcCorrect / mcTotal) * 100) : 0;

    await (admin
      .from("exam_sessions") as any)
      .update({
        status: "finished",
        answers: mergedAnswers,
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
  });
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

