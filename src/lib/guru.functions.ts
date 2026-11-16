import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Helper Keamanan: Memverifikasi bahwa pemanggil adalah Staf/Guru/Admin terautentikasi
 */
async function verifyTeacherOrAdminAuth() {
  const { getRequest } = await import("@tanstack/react-start/server");
  const req = getRequest();
  const authHeader = req?.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    throw new Error("Akses ditolak: Token autentikasi tidak tersedia.");
  }
  const token = authHeader.replace("Bearer ", "").trim();
  const { getSupabaseAdmin } = await import("@/server/supabase-admin");
  const admin = getSupabaseAdmin();
  const { data: userAuth, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !userAuth?.user) {
    throw new Error("Akses ditolak: Sesi tidak sah.");
  }
  const { data: profile } = await admin
    .from("profiles")
    .select("role")
    .eq("id", userAuth.user.id)
    .single();

  if (!profile || (profile.role !== "admin" && profile.role !== "guru")) {
    throw new Error("Akses ditolak: Hanya Guru atau Administrator yang diizinkan mengakses riwayat jawaban.");
  }
  return { user: userAuth.user, role: profile.role, admin };
}

/**
 * Server Function: Mengambil detail seluruh soal & kunci jawaban untuk suatu sesi ujian
 * Digunakan oleh guru/admin untuk melihat riwayat lengkap pengerjaan siswa (benar/salah)
 */
export const getSessionQuestionsReviewFn = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        sessionId: z.string().uuid("ID Sesi tidak valid"),
      })
      .parse(data)
  )
  .handler(async ({ data }) => {
    const { admin } = await verifyTeacherOrAdminAuth();

    // 1. Ambil data sesi ujian
    const { data: session, error: sessErr } = await admin
      .from("exam_sessions")
      .select("id, question_ids, answers, essay_scores, mc_correct, mc_total, final_score")
      .eq("id", data.sessionId)
      .single();

    if (sessErr || !session) {
      throw new Error("Sesi ujian tidak ditemukan.");
    }

    const questionIds: string[] = session.question_ids || [];
    if (questionIds.length === 0) {
      return { questions: [] };
    }

    // 2. Ambil seluruh soal terkait menggunakan admin client (melewati batasan RLS guru lain)
    const { data: questions, error: qErr } = await admin
      .from("questions")
      .select("id, kind, question, options, categories, answer, answers, image_url, option_images")
      .in("id", questionIds);

    if (qErr) {
      throw new Error(`Gagal memuat soal: ${qErr.message}`);
    }

    // Urutkan soal sesuai urutan di sesi siswa
    const qMap = new Map((questions || []).map((q) => [q.id, q]));
    const sortedQuestions = questionIds
      .map((id) => qMap.get(id))
      .filter(Boolean);

    return {
      questions: sortedQuestions,
      answers: session.answers || {},
      essayScores: session.essay_scores || {},
      mcCorrect: session.mc_correct,
      mcTotal: session.mc_total,
      finalScore: session.final_score,
    };
  });

