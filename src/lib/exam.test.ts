import { describe, expect, it } from "vitest";
import { finalScore, score } from "./exam";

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
