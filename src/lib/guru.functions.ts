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
    const { user, role, admin } = await verifyTeacherOrAdminAuth();

    // 1. Ambil data sesi ujian beserta jadwalnya (class_id & subject_id)
    const { data: session, error: sessErr } = await (admin
      .from("exam_sessions") as any)
      .select(`
        id, question_ids, answers, essay_scores, mc_correct, mc_total, final_score,
        exam_schedules (class_id, subject_id),
        students (class_id)
      `)
      .eq("id", data.sessionId)
      .single();

    if (sessErr || !session) {
      throw new Error("Sesi ujian tidak ditemukan.");
    }

    const questionIds: string[] = session.question_ids || [];

    // 2. Ambil seluruh soal terkait menggunakan admin client
    const { data: questions, error: qErr } = questionIds.length > 0
      ? await (admin.from("questions") as any)
          .select("id, kind, question, options, categories, answer, answers, image_url, option_images, created_by")
          .in("id", questionIds)
      : { data: [], error: null };

    if (qErr) {
      throw new Error(`Gagal memuat soal: ${qErr.message}`);
    }

    // 3. Otorisasi ketat untuk Guru (Admin boleh melihat semua riwayat ujian)
    if (role !== "admin") {
      const sessClassId = session.students?.class_id || session.exam_schedules?.class_id;
      const sessSubjectId = session.exam_schedules?.subject_id;

      // Cek apakah guru ini yang mengupload minimal 1 soal pada sesi ini
      const uploadedSessionQuestion = (questions || []).some((q: any) => q.created_by === user.id);

      let isAllowed = uploadedSessionQuestion;

      if (!isAllowed && sessClassId && sessSubjectId) {
        // Cek apakah guru ini mengupload soal untuk kombinasi (class_id, subject_id) ini
        const { data: uploadedForPair } = await (admin.from("questions") as any)
          .select("id")
          .eq("created_by", user.id)
          .eq("class_id", sessClassId)
          .eq("subject_id", sessSubjectId)
          .limit(1);

        if (uploadedForPair && uploadedForPair.length > 0) {
          isAllowed = true;
        }
      }

      if (!isAllowed && sessClassId && sessSubjectId) {
        // Cek pemetaan resmi guru pengampu (teacher_classes/homeroom + teacher_subjects)
        const [{ data: tc }, { data: hr }, { data: ts }] = await Promise.all([
          (admin.from("teacher_classes") as any)
            .select("class_id")
            .eq("teacher_id", user.id)
            .eq("class_id", sessClassId)
            .limit(1),
          (admin.from("classes") as any)
            .select("id")
            .eq("id", sessClassId)
            .eq("homeroom_teacher_id", user.id)
            .limit(1),
          (admin.from("teacher_subjects") as any)
            .select("subject_id")
            .eq("teacher_id", user.id)
            .eq("subject_id", sessSubjectId)
            .limit(1),
        ]);

        const hasClass = Boolean((tc && tc.length > 0) || (hr && hr.length > 0));
        const hasSubject = Boolean(ts && ts.length > 0);
        if (hasClass && hasSubject) {
          isAllowed = true;
        }
      }

      if (!isAllowed) {
        throw new Error(
          "Akses ditolak: Hanya guru pengampu (pembuat soal) atau administrator yang dapat melihat riwayat pekerjaan siswa untuk ujian ini."
        );
      }
    }

    if (questionIds.length === 0) {
      return { questions: [] };
    }

    // Urutkan soal sesuai urutan di sesi siswa
    const qMap = new Map((questions || []).map((q: any) => [q.id, q]));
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

