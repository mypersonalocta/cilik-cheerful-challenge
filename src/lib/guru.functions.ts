import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { computeScoreBreakdown, type ScoreBreakdown } from "@/lib/score-breakdown";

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
  const { data: profile } = await (admin
    .from("profiles") as any)
    .select("role")
    .eq("id", userAuth.user.id)
    .single();

  if (!profile || (profile.role !== "admin" && profile.role !== "guru")) {
    throw new Error("Akses ditolak: Hanya Guru atau Administrator yang diizinkan mengakses riwayat jawaban.");
  }
  return { user: userAuth.user, role: profile.role as string, admin };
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

    // 1. Ambil data sesi ujian beserta jadwalnya (dan kolom snapshot class_id & subject_id bila jadwal/siswa sudah dihapus)
    const { data: session, error: sessErr } = await (admin
      .from("exam_sessions") as any)
      .select(`
        id, class_id, subject_id, question_ids, answers, essay_scores, mc_correct, mc_total, final_score,
        exam_schedules (class_id, subject_id),
        students (class_id)
      `)
      .eq("id", data.sessionId)
      .single();

    if (sessErr || !session) {
      throw new Error("Sesi ujian tidak ditemukan.");
    }

    const questionIds: string[] = session.question_ids || [];

    // 2. Ambil seluruh soal terkait menggunakan admin client (dengan fallback ke archived_questions bila soal sudah dihapus)
    let questions: any[] = [];
    if (questionIds.length > 0) {
      const { data: liveQs, error: qErr } = await (admin.from("questions") as any)
        .select("id, kind, question, options, categories, answer, answers, image_url, option_images, created_by")
        .in("id", questionIds);

      if (qErr) {
        throw new Error(`Gagal memuat soal: ${qErr.message}`);
      }

      questions = liveQs || [];
      const foundSet = new Set(questions.map((q: any) => q.id));
      const missingIds = questionIds.filter((id) => !foundSet.has(id));

      if (missingIds.length > 0) {
        const { data: archivedQs } = await (admin.from("archived_questions") as any)
          .select("id, kind, question, options, categories, answer, answers, image_url, option_images, created_by")
          .in("id", missingIds);
        if (archivedQs && archivedQs.length > 0) {
          questions = [...questions, ...archivedQs];
        }
      }
    }

    // 3. Otorisasi KETAT untuk Guru berdasarkan tabel teacher_assignments (Admin boleh melihat semua riwayat ujian)
    if (role !== "admin") {
      const sessClassId = session.class_id || session.students?.class_id || session.exam_schedules?.class_id;
      const sessSubjectId = session.subject_id || session.exam_schedules?.subject_id;

      let isAllowed = false;
      if (sessClassId && sessSubjectId) {
        const { data: ta } = await (admin.from("teacher_assignments") as any)
          .select("class_id")
          .eq("teacher_id", user.id)
          .eq("class_id", sessClassId)
          .eq("subject_id", sessSubjectId)
          .limit(1);

        if (ta && ta.length > 0) {
          isAllowed = true;
        }
      }

      if (!isAllowed) {
        throw new Error(
          "Akses ditolak: Anda tidak dipetakan sebagai guru pengampu untuk kelas dan mata pelajaran ujian ini."
        );
      }
    }

    if (questionIds.length === 0) {
      return {
        questions: [] as any[],
        answers: {},
        essayScores: {},
        mcCorrect: 0,
        mcTotal: 0,
        finalScore: 0,
        scoreBreakdown: null as ScoreBreakdown | null,
      };
    }

    // Urutkan soal sesuai urutan di sesi siswa
    const qMap = new Map<string, any>((questions || []).map((q: any) => [q.id, q]));
    const sortedQuestions: any[] = questionIds
      .map((id) => qMap.get(id))
      .filter(Boolean);

    const computed = computeScoreBreakdown(
      sortedQuestions,
      session.answers || {},
      session.essay_scores || {},
    );

    return {
      questions: sortedQuestions,
      answers: session.answers || {},
      essayScores: session.essay_scores || {},
      mcCorrect: session.mc_correct,
      mcTotal: session.mc_total,
      finalScore: session.final_score,
      scoreBreakdown: computed.breakdown as ScoreBreakdown | null,
    };
  });

/**
 * Server Function: Menghitung rincian nilai per jenis soal secara batch untuk sesi-sesi lama
 * yang belum memiliki kolom score_breakdown di database (dipakai saat export Excel / tampilan rekap).
 */
export const getSessionsScoreBreakdownsFn = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        sessionIds: z.array(z.string().uuid()).max(500),
      })
      .parse(data)
  )
  .handler(async ({ data }): Promise<Record<string, ScoreBreakdown>> => {
    const { user, role, admin } = await verifyTeacherOrAdminAuth();
    if (data.sessionIds.length === 0) return {};

    // Untuk Guru, ambil daftar pasangan ketat teacher_assignments agar tidak bisa meminta breakdown sesi kelas/mapel lain
    let allowedPairs: Set<string> | null = null;
    if (role !== "admin") {
      const { data: taRows } = await (admin.from("teacher_assignments") as any)
        .select("class_id, subject_id")
        .eq("teacher_id", user.id);
      allowedPairs = new Set<string>(
        (taRows || []).map((r: any) => `${r.class_id}::${r.subject_id}`)
      );
      if (allowedPairs.size === 0) return {};
    }

    const { data: sessRows } = await (admin.from("exam_sessions") as any)
      .select(`
        id, class_id, subject_id, question_ids, answers, essay_scores, score_breakdown,
        students (class_id),
        exam_schedules (class_id, subject_id)
      `)
      .in("id", data.sessionIds);

    const result: Record<string, ScoreBreakdown> = {};
    const needCompute: any[] = [];
    const allQIds = new Set<string>();

    for (const s of sessRows || []) {
      if (allowedPairs) {
        const cid = s.class_id || s.students?.class_id || s.exam_schedules?.class_id;
        const sid = s.subject_id || s.exam_schedules?.subject_id;
        if (!cid || !sid || !allowedPairs.has(`${cid}::${sid}`)) continue;
      }
      if (s.score_breakdown) {
        result[s.id] = s.score_breakdown;
      } else {
        needCompute.push(s);
        for (const qid of s.question_ids || []) {
          allQIds.add(qid);
        }
      }
    }

    if (needCompute.length > 0 && allQIds.size > 0) {
      const allIdsArr = Array.from(allQIds);
      const { data: qRows } = await (admin.from("questions") as any)
        .select("id, kind, answer, answers")
        .in("id", allIdsArr);

      const qMap = new Map((qRows || []).map((q: any) => [q.id, q]));
      const missingIds = allIdsArr.filter((id) => !qMap.has(id));

      if (missingIds.length > 0) {
        const { data: archivedRows } = await (admin.from("archived_questions") as any)
          .select("id, kind, answer, answers")
          .in("id", missingIds);
        for (const aq of archivedRows || []) {
          qMap.set(aq.id, aq);
        }
      }

      for (const s of needCompute) {
        const qs = (s.question_ids || []).map((id: string) => qMap.get(id)).filter(Boolean);
        const { breakdown } = computeScoreBreakdown(qs, s.answers || {}, s.essay_scores || {});
        result[s.id] = breakdown;
      }
    }

    return result;
  });

