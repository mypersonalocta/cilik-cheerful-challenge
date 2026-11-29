import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireTeacherAuth } from "./auth-middleware";

const subjectEnum = z.enum([
  "bindo",
  "mtk",
  "ppkn",
  "pai",
  "ipas",
  "binggris",
  "pjok",
  "seni",
  "bjawa",
]);

const gradeSchema = z.number().int().min(1).max(6);

export type QuestionRow = {
  id: string;
  grade: number;
  subject: string;
  kind: "pg" | "esai";
  question: string;
  options: string[] | null;
  answer: number | null;
  created_by: string;
  created_at: string;
};

export type EssayEntry = {
  question_id?: string;
  question: string;
  answer: string;
  score: number | null;
};

export type SubmissionRow = {
  id: string;
  grade: number;
  subject: string;
  student_name: string;
  student_no: string;
  mc_correct: number;
  mc_total: number;
  essays: EssayEntry[];
  final_score: number | null;
  graded_at: string | null;
  created_at: string;
};

const examQuerySchema = z.object({
  grade: gradeSchema,
  subject: subjectEnum,
});

type ExamQuestionItem = Pick<
  QuestionRow,
  "id" | "kind" | "question" | "options" | "answer"
>;

const EXAM_CACHE_TTL_MS = 60_000;
const examQuestionCache = new Map<
  string,
  { expiresAt: number; data: ExamQuestionItem[] }
>();

function invalidateExamCache(grade: number, subject: string): void {
  examQuestionCache.delete(`${grade}:${subject}`);
}

export const getQuestionsForExam = createServerFn({ method: "GET" })
  .validator((data: unknown) => examQuerySchema.parse(data))
  .handler(async ({ data }) => {
    const cacheKey = `${data.grade}:${data.subject}`;
    const cached = examQuestionCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    const { ensureSchema, getDb } = await import("./db.server");
    await ensureSchema();
    const sql = getDb();
    const rows = await sql<ExamQuestionItem[]>`
      SELECT id, kind, question, options, answer
      FROM public.questions
      WHERE grade = ${data.grade} AND subject = ${data.subject}
      ORDER BY created_at ASC
    `;
    const result = [...rows];
    examQuestionCache.set(cacheKey, {
      expiresAt: Date.now() + EXAM_CACHE_TTL_MS,
      data: result,
    });
    return result;
  });

const submitExamSchema = z.object({
  grade: gradeSchema,
  subject: subjectEnum,
  student_name: z.string().trim().min(1).max(100),
  student_no: z.string().trim().min(1).max(50),
  mc_correct: z.number().int().min(0),
  mc_total: z.number().int().min(0),
  essays: z.array(
    z.object({
      question_id: z.string().optional(),
      question: z.string(),
      answer: z.string(),
      score: z.number().nullable(),
    }),
  ),
  final_score: z.number().int().min(0).max(100).nullable(),
});

export const submitExam = createServerFn({ method: "POST" })
  .validator((data: unknown) => submitExamSchema.parse(data))
  .handler(async ({ data }) => {
    const { ensureSchema, getDb } = await import("./db.server");
    await ensureSchema();
    const sql = getDb();
    await sql`
      INSERT INTO public.submissions (
        grade, subject, student_name, student_no, mc_correct, mc_total, essays, final_score
      )
      VALUES (
        ${data.grade},
        ${data.subject},
        ${data.student_name},
        ${data.student_no},
        ${data.mc_correct},
        ${data.mc_total},
        ${sql.json(data.essays)},
        ${data.final_score}
      )
    `;
    return { ok: true as const };
  });

export const listTeacherQuestions = createServerFn({ method: "GET" })
  .middleware([requireTeacherAuth])
  .validator((data: unknown) => examQuerySchema.parse(data))
  .handler(async ({ data }) => {
    const { ensureSchema, getDb } = await import("./db.server");
    await ensureSchema();
    const sql = getDb();
    const rows = await sql<QuestionRow[]>`
      SELECT id, grade, subject, kind, question, options, answer, created_by, created_at
      FROM public.questions
      WHERE grade = ${data.grade} AND subject = ${data.subject}
      ORDER BY created_at ASC
    `;
    return [...rows];
  });

const questionInputSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("pg"),
    question: z.string().trim().min(1),
    options: z.array(z.string().trim().min(1)).min(2).max(6),
    answer: z.number().int().min(0).max(5),
  }),
  z.object({
    kind: z.literal("esai"),
    question: z.string().trim().min(1),
    options: z.null(),
    answer: z.null(),
  }),
]);

const createQuestionSchema = z.intersection(
  z.object({ grade: gradeSchema, subject: subjectEnum }),
  questionInputSchema,
);

export const createQuestion = createServerFn({ method: "POST" })
  .middleware([requireTeacherAuth])
  .validator((data: unknown) => createQuestionSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { ensureSchema, getDb } = await import("./db.server");
    await ensureSchema();
    const sql = getDb();
    await sql`
      INSERT INTO public.questions (grade, subject, kind, question, options, answer, created_by)
      VALUES (
        ${data.grade},
        ${data.subject},
        ${data.kind},
        ${data.question},
        ${data.options},
        ${data.answer},
        ${context.user.id}
      )
    `;
    invalidateExamCache(data.grade, data.subject);
    return { ok: true as const };
  });

const createQuestionsBulkSchema = z.object({
  grade: gradeSchema,
  subject: subjectEnum,
  rows: z.array(questionInputSchema).min(1).max(200),
});

export const createQuestionsBulk = createServerFn({ method: "POST" })
  .middleware([requireTeacherAuth])
  .validator((data: unknown) => createQuestionsBulkSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { ensureSchema, getDb } = await import("./db.server");
    await ensureSchema();
    const sql = getDb();
    await sql.begin(async (tx) => {
      for (const row of data.rows) {
        await tx`
          INSERT INTO public.questions (grade, subject, kind, question, options, answer, created_by)
          VALUES (
            ${data.grade},
            ${data.subject},
            ${row.kind},
            ${row.question},
            ${row.options},
            ${row.answer},
            ${context.user.id}
          )
        `;
      }
    });
    invalidateExamCache(data.grade, data.subject);
    return { ok: true as const, count: data.rows.length };
  });

const deleteQuestionSchema = z.object({
  id: z.string().uuid(),
});

export const deleteQuestion = createServerFn({ method: "POST" })
  .middleware([requireTeacherAuth])
  .validator((data: unknown) => deleteQuestionSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { ensureSchema, getDb } = await import("./db.server");
    await ensureSchema();
    const sql = getDb();
    const deleted = await sql<{ grade: number; subject: string }[]>`
      DELETE FROM public.questions
      WHERE id = ${data.id} AND created_by = ${context.user.id}
      RETURNING grade, subject
    `;
    const row = deleted[0];
    if (row) {
      invalidateExamCache(row.grade, row.subject);
    }
    return { ok: true as const };
  });

const listSubmissionsSchema = z.object({
  filter: z.enum(["belum", "semua"]),
});

export const listSubmissions = createServerFn({ method: "GET" })
  .middleware([requireTeacherAuth])
  .validator((data: unknown) => listSubmissionsSchema.parse(data))
  .handler(async ({ data }) => {
    const { ensureSchema, getDb } = await import("./db.server");
    await ensureSchema();
    const sql = getDb();
    if (data.filter === "belum") {
      const rows = await sql<SubmissionRow[]>`
        SELECT id, grade, subject, student_name, student_no, mc_correct, mc_total, essays, final_score, graded_at, created_at
        FROM public.submissions
        WHERE final_score IS NULL
        ORDER BY created_at DESC
        LIMIT 200
      `;
      return [...rows];
    }
    const rows = await sql<SubmissionRow[]>`
      SELECT id, grade, subject, student_name, student_no, mc_correct, mc_total, essays, final_score, graded_at, created_at
      FROM public.submissions
      ORDER BY created_at DESC
      LIMIT 200
    `;
    return [...rows];
  });

const gradeSubmissionSchema = z.object({
  id: z.string().uuid(),
  essays: z.array(
    z.object({
      question_id: z.string().optional(),
      question: z.string(),
      answer: z.string(),
      score: z.number().min(0).max(100),
    }),
  ),
  final_score: z.number().int().min(0).max(100),
});

export const gradeSubmission = createServerFn({ method: "POST" })
  .middleware([requireTeacherAuth])
  .validator((data: unknown) => gradeSubmissionSchema.parse(data))
  .handler(async ({ data }) => {
    const { ensureSchema, getDb } = await import("./db.server");
    await ensureSchema();
    const sql = getDb();
    await sql`
      UPDATE public.submissions
      SET
        essays = ${sql.json(data.essays)},
        final_score = ${data.final_score},
        graded_at = now()
      WHERE id = ${data.id}
    `;
    return { ok: true as const };
  });
