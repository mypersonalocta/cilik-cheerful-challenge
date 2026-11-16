export type Subject = "bindo" | "mtk" | "ppkn" | "pai" | "ipas" | "binggris" | "pjok" | "seni" | "bjawa";

export type Question = {
  id?: string;
  kind?: "pg" | "esai" | "mc" | "kategori";
  q: string;
  options: string[];
  answer: number;
  answers?: number[];
  categories?: string[];
};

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
