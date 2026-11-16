import { describe, expect, it } from "vitest";
import { htmlToMarkedText, isDraftReady, normalizeQuestions } from "./import-soal";

describe("normalizeQuestions", () => {
  it("keeps the answer key found in the file", () => {
    const out = normalizeQuestions([{ question: " 2+2? ", options: ["3", "4", "5"], answer: 1 }], "pg");
    expect(out).toEqual([{
      question: "2+2?",
      options: ["3", "4", "5"],
      answer: 1,
      answers: null,
      image_url: null,
      option_images: null,
    }]);
  });

  it("leaves the answer empty when the file has no valid key", () => {
    const out = normalizeQuestions([{ question: "Q", options: ["a", "b", "c", "d"], answer: 7 }], "pg");
    expect(out[0]!.answer).toBeNull();
  });

  it("follows the file's number of options (A–E)", () => {
    const out = normalizeQuestions([{ question: "Q", options: ["a", "b", "c", "d", "e"], answer: 4 }], "pg");
    expect(out[0]!.options).toHaveLength(5);
    expect(out[0]!.answer).toBe(4);
  });

  it("drops multiple-choice items with fewer than 2 options", () => {
    expect(normalizeQuestions([{ question: "Q", options: ["a"], answer: 0 }], "pg")).toHaveLength(0);
  });

  it("essay files never carry options or answers", () => {
    const out = normalizeQuestions([{ question: "Jelaskan!", options: ["x"], answer: 0 }], "esai");
    expect(out).toEqual([{
      question: "Jelaskan!",
      options: [],
      answer: null,
      answers: null,
      image_url: null,
      option_images: null,
    }]);
  });

  it("normalizes category (true/false matrix) questions with default categories", () => {
    const out = normalizeQuestions(
      [
        {
          question: "Perhatikan pernyataan gaya!",
          options: ["Pernyataan 1", "Pernyataan 2"],
          answers: [0, 1],
        },
      ],
      "kategori"
    );
    expect(out).toEqual([
      {
        question: "Perhatikan pernyataan gaya!",
        options: ["Pernyataan 1", "Pernyataan 2"],
        categories: ["Benar", "Salah"],
        answer: null,
        answers: [0, 1],
        image_url: null,
        option_images: null,
      },
    ]);
  });
});

describe("isDraftReady", () => {
  it("multiple-choice needs an answer key before saving", () => {
    expect(isDraftReady({ question: "Q", options: ["a", "b"], answer: null }, "pg")).toBe(false);
    expect(isDraftReady({ question: "Q", options: ["a", "b"], answer: 0 }, "pg")).toBe(true);
  });

  it("category question needs at least 2 statements and answers for all statements", () => {
    expect(
      isDraftReady(
        { question: "Q", options: ["P1"], categories: ["Benar", "Salah"], answer: null, answers: [0] },
        "kategori"
      )
    ).toBe(false);

    expect(
      isDraftReady(
        { question: "Q", options: ["P1", "P2"], categories: ["Benar", "Salah"], answer: null, answers: [0, 1] },
        "kategori"
      )
    ).toBe(true);
  });
});

describe("htmlToMarkedText", () => {
  it("keeps bold marks so a bolded correct answer can be detected", () => {
    expect(htmlToMarkedText("<p>B. <strong>Jakarta</strong></p><img src='x'>")).toBe("B. **Jakarta**");
  });
});
