import { describe, expect, it } from "vitest";
import { finalScore, questionPoints, score } from "./exam";

const mcma = { kind: "mcma" as const, q: "m", options: ["a", "b", "c", "d"], answer: -1, answers: [0, 2] };

describe("penilaian", () => {
  it("soal esai tidak dihitung di skor pilihan ganda", () => {
    const qs = [
      { q: "a", options: ["x", "y"], answer: 0 },
      { kind: "esai" as const, q: "b", options: [], answer: -1 },
    ];
    expect(score(qs, [0, null])).toEqual({ correct: 1, total: 1, value: 100 });
  });
  it("nilai akhir = rata-rata PG (benar=100) dan nilai esai guru", () => {
    expect(finalScore(3, 4, [80])).toBe(76);
  });
});

describe("MCMA nilai sebagian", () => {
  it("semua kunci dicentang = nilai penuh", () => {
    expect(questionPoints(mcma, [0, 2])).toBe(1);
  });
  it("separuh kunci dicentang = setengah nilai", () => {
    expect(questionPoints(mcma, [0])).toBe(0.5);
  });
  it("pilihan salah mengurangi nilai, minimal 0", () => {
    expect(questionPoints(mcma, [0, 1])).toBe(0);
    expect(questionPoints(mcma, [0, 1, 2, 3])).toBe(0);
    expect(questionPoints(mcma, [1, 3])).toBe(0);
  });
  it("tidak dijawab = 0", () => {
    expect(questionPoints(mcma, null)).toBe(0);
  });
  it("skor ujian memakai nilai sebagian", () => {
    const qs = [{ q: "a", options: ["x", "y"], answer: 0 }, mcma];
    expect(score(qs, [0, [2]])).toEqual({ correct: 1, total: 2, value: 75 });
  });
});
