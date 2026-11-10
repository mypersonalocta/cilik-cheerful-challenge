import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { QUESTIONS, ROOMS, SUBJECTS, score, type Question, type QuestionKind, type Subject } from "./exam";

/** Soal yang dikirim ke murid — tanpa kunci jawaban. */
export type ExamQuestion = { id: string | null; kind: QuestionKind; q: string; options: string[] };

const subjectIds = SUBJECTS.map((s) => s.id) as [Subject, ...Subject[]];
const examSchema = z.object({
  grade: z.number().int().min(1).max(6),
  room: z.enum(ROOMS),
  subject: z.enum(subjectIds),
});
const answerSchema = z.union([z.number().int().min(0).max(5), z.array(z.number().int().min(0).max(5)).max(6), z.null()]);
const submitSchema = examSchema.extend({
  studentName: z.string().trim().min(1).max(100),
  studentNo: z.string().trim().min(1).max(50),
  questionIds: z.array(z.string().uuid()).max(200),
  answers: z.array(answerSchema).max(200),
});

type ExamKey = z.infer<typeof examSchema>;

async function loadQuestions({ grade, room, subject }: ExamKey): Promise<Question[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("questions")
    .select("id, kind, question, options, answer, answers")
    .eq("grade", grade).eq("room", room).eq("subject", subject)
    .in("kind", ["pg", "mcma"])
    .order("created_at");
  if (error) {
    console.error("loadQuestions failed", error);
    throw new Error("Soal tidak bisa dimuat. Coba lagi.");
  }
  return data.map((d) => ({ id: d.id, kind: d.kind as QuestionKind, q: d.question, options: d.options ?? [], answer: d.answer ?? -1, answers: d.answers ?? [] }));
}

/** Murid mengambil soal tanpa kunci; kalau ruang belum punya soal, dipakai soal contoh. */
export const loadExam = createServerFn({ method: "POST" })
  .validator((data: unknown) => examSchema.parse(data))
  .handler(async ({ data }): Promise<ExamQuestion[]> => {
    const db = await loadQuestions(data);
    const list = db.length ? db : QUESTIONS[data.subject];
    return list.map((q) => ({ id: q.id ?? null, kind: q.kind ?? "pg", q: q.q, options: q.options }));
  });

/** Nilai dihitung di server dengan kunci dari database, lalu hasilnya disimpan. */
export const submitExam = createServerFn({ method: "POST" })
  .validator((data: unknown) => submitSchema.parse(data))
  .handler(async ({ data }) => {
    const db = await loadQuestions(data);
    let qs: Question[];
    if (db.length) {
      const byId = new Map(db.map((q) => [q.id, q]));
      const ids = [...new Set(data.questionIds)];
      if (!ids.length || ids.length !== data.questionIds.length || ids.some((id) => !byId.has(id))) {
        throw new Error("Soal sudah berubah. Silakan mulai ujian lagi.");
      }
      qs = ids.map((id) => byId.get(id)!);
    } else {
      qs = QUESTIONS[data.subject];
    }
    const r = score(qs, qs.map((_, i) => data.answers[i] ?? null));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("submissions").insert({
      grade: data.grade, room: data.room, subject: data.subject,
      student_name: data.studentName, student_no: data.studentNo,
      mc_correct: r.correct, mc_total: r.total, essays: [], final_score: r.value,
    });
    if (error) console.error("submitExam insert failed", error);
    return { ...r, saved: !error };
  });
