export interface KindScore {
  correct: number; // poin yang diperoleh (untuk esai: total skor esai yang sudah dinilai)
  total: number;   // poin maksimal (untuk esai: jumlah soal * 100)
  count: number;   // jumlah butir soal untuk jenis ini
  score: number | null; // nilai skala 0-100 untuk jenis ini (null jika esai belum selesai dinilai)
}

export interface ScoreBreakdown {
  pg?: KindScore;
  mc?: KindScore;
  kategori?: KindScore;
  esai?: KindScore;
}

/**
 * Menghitung rincian nilai per jenis soal (PG, PGK/MC, Kategori, Esai)
 * secara konsisten dengan logika penilaian server.
 */
export function computeScoreBreakdown(
  questions: Array<{ id: string; kind: string; answer?: number | null; answers?: any[] | null }>,
  studentAnswers: Record<string, any> = {},
  essayScores: Record<string, number | null> = {},
): {
  breakdown: ScoreBreakdown;
  mcCorrect: number;
  mcTotal: number;
  hasEssay: boolean;
  initialEssayScores: Record<string, number | null>;
} {
  let pgCorrect = 0, pgTotal = 0, pgCount = 0;
  let mcKCorrect = 0, mcKTotal = 0, mcKCount = 0;
  let katCorrect = 0, katTotal = 0, katCount = 0;
  let esaiCount = 0, esaiSum = 0, esaiGradedCount = 0;

  const initialEssayScores: Record<string, number | null> = {};

  for (const q of questions ?? []) {
    if (q.kind === "pg") {
      pgCount += 1;
      pgTotal += 1;
      const ans = studentAnswers[q.id];
      if (ans !== undefined && ans !== null && Number(ans) === q.answer) {
        pgCorrect += 1;
      }
    } else if (q.kind === "mc") {
      mcKCount += 1;
      const keyList = Array.isArray(q.answers) ? q.answers.map((n: any) => Number(n)) : [];
      const keySet = new Set(keyList);
      const totalKeys = keySet.size;
      mcKTotal += totalKeys > 0 ? totalKeys : 1;

      const ans = studentAnswers[q.id];
      if (Array.isArray(ans) && totalKeys > 0) {
        const studentSet = new Set(ans.map((n: any) => Number(n)));
        let correctPicks = 0;
        let wrongPicks = 0;
        studentSet.forEach((val) => {
          if (keySet.has(val)) correctPicks += 1;
          else wrongPicks += 1;
        });
        mcKCorrect += Math.max(0, correctPicks - wrongPicks);
      }
    } else if (q.kind === "kategori") {
      katCount += 1;
      const statementKeys = Array.isArray(q.answers) ? q.answers : [];
      const totalStatements = statementKeys.length;
      katTotal += totalStatements > 0 ? totalStatements : 1;

      const ans = studentAnswers[q.id];
      if (totalStatements > 0) {
        let correctStatements = 0;
        for (let i = 0; i < totalStatements; i++) {
          const studentChoice = Array.isArray(ans)
            ? ans[i]
            : ans && typeof ans === "object"
              ? ans[i]
              : undefined;
          if (
            studentChoice !== undefined &&
            studentChoice !== null &&
            Number(studentChoice) === Number(statementKeys[i])
          ) {
            correctStatements += 1;
          }
        }
        katCorrect += correctStatements;
      }
    } else if (q.kind === "esai") {
      esaiCount += 1;
      const existingScore = essayScores[q.id];
      initialEssayScores[q.id] = existingScore !== undefined ? existingScore : null;
      if (existingScore !== undefined && existingScore !== null && !Number.isNaN(Number(existingScore))) {
        esaiGradedCount += 1;
        esaiSum += Number(existingScore);
      }
    }
  }

  const breakdown: ScoreBreakdown = {};
  if (pgCount > 0) {
    breakdown.pg = {
      correct: Math.round(pgCorrect * 100) / 100,
      total: pgTotal,
      count: pgCount,
      score: pgTotal > 0 ? Math.round((pgCorrect / pgTotal) * 100) : 0,
    };
  }
  if (mcKCount > 0) {
    breakdown.mc = {
      correct: Math.round(mcKCorrect * 100) / 100,
      total: mcKTotal,
      count: mcKCount,
      score: mcKTotal > 0 ? Math.round((mcKCorrect / mcKTotal) * 100) : 0,
    };
  }
  if (katCount > 0) {
    breakdown.kategori = {
      correct: Math.round(katCorrect * 100) / 100,
      total: katTotal,
      count: katCount,
      score: katTotal > 0 ? Math.round((katCorrect / katTotal) * 100) : 0,
    };
  }
  if (esaiCount > 0) {
    const allGraded = esaiGradedCount === esaiCount;
    breakdown.esai = {
      correct: Math.round(esaiSum * 100) / 100,
      total: esaiCount * 100,
      count: esaiCount,
      score: allGraded ? Math.round(esaiSum / esaiCount) : null,
    };
  }

  const mcCorrect = Math.round((pgCorrect + mcKCorrect + katCorrect) * 100) / 100;
  const mcTotal = pgTotal + mcKTotal + katTotal;

  return {
    breakdown,
    mcCorrect,
    mcTotal,
    hasEssay: esaiCount > 0,
    initialEssayScores,
  };
}

