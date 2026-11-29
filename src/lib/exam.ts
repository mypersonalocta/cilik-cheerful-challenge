export type Subject =
  | "fiqih"
  | "akhlak"
  | "pjok"
  | "binggris"
  | "ski"
  | "barab"
  | "pai"
  | "btq"
  | "pancasila"
  | "bindo"
  | "mtk"
  | "bjawa"
  | "ipas"
  | "seni";

export type Question = {
  id?: string;
  kind?: "pg" | "esai" | "mc" | "kategori";
  q: string;
  options: string[];
  answer: number;
  answers?: number[];
  categories?: string[];
};

export type QuestionKind = "pg" | "mc" | "kategori" | "esai";

export const QUESTION_KIND_ORDER: Record<string, number> = {
  pg: 1,
  mc: 2,
  kategori: 3,
  esai: 4,
};

export function getQuestionKindOrder(kind?: string | null): number {
  if (!kind) return 99;
  return QUESTION_KIND_ORDER[kind] ?? 99;
}

export function sortQuestionsByKind<T extends { kind?: any }>(questions: T[]): T[] {
  return [...questions].sort((a, b) => {
    const orderA = getQuestionKindOrder(a.kind);
    const orderB = getQuestionKindOrder(b.kind);
    if (orderA !== orderB) {
      return orderA - orderB;
    }
    return 0;
  });
}

/** Skor 0–100 dari jawaban (null = kosong). */
export function score(questions: Question[], answers: (number | null)[]) {
  const mc = questions.map((q, i) => ({ q, a: answers[i] })).filter((x) => x.q.kind !== "esai");
  const correct = mc.filter((x) => x.a === x.q.answer).length;
  const total = mc.length;
  return { correct, total, value: total ? Math.round((correct / total) * 100) : 0 };
}

/** Nilai akhir: rata-rata semua soal; PG benar = 100, salah = 0, esai = nilai guru (0–100). */
export function finalScore(mcCorrect: number, mcTotal: number, essayScores: number[]) {
  const n = mcTotal + essayScores.length;
  if (!n) return 0;
  return Math.round((mcCorrect * 100 + essayScores.reduce((a, b) => a + b, 0)) / n);
}
