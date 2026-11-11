import { describe, expect, it } from "vitest";
import { htmlToMarkedText, isDraftReady, normalizeQuestions } from "./import-soal";

describe("normalizeQuestions", () => {
  it("keeps the answer key found in the file", () => {
    const out = normalizeQuestions([{ question: " 2+2? ", options: ["3", "4", "5"], answers: [1] }], "pg");
    expect(out).toEqual([{ question: "2+2?", options: ["3", "4", "5"], answers: [1] }]);
  });

  it("leaves the answer empty when the file has no valid key", () => {
    const out = normalizeQuestions([{ question: "Q", options: ["a", "b", "c", "d"], answers: [7] }], "pg");
    expect(out[0]!.answers).toEqual([]);
  });

  it("follows the file's number of options (A–E)", () => {
    const out = normalizeQuestions([{ question: "Q", options: ["a", "b", "c", "d", "e"], answers: [4] }], "pg");
    expect(out[0]!.options).toHaveLength(5);
    expect(out[0]!.answers).toEqual([4]);
  });

  it("drops items with fewer than 2 options", () => {
    expect(normalizeQuestions([{ question: "Q", options: ["a"], answers: [0] }], "pg")).toHaveLength(0);
  });

  it("MCMA keeps every correct answer from the file", () => {
    const out = normalizeQuestions([{ question: "Q", options: ["a", "b", "c", "d"], answers: [2, 0, 2] }], "mcma");
    expect(out[0]!.answers).toEqual([0, 2]);
  });

  it("removes hidden text-direction marks from Arabic copied out of a PDF", () => {
    const out = normalizeQuestions([{ question: "\u202Bشُكْرًا\u202C", options: ["\u202Bعَفْوًا\u202C", "b"], answers: [0] }], "pg");
    expect(out[0]!.question).toBe("شُكْرًا");
    expect(out[0]!.options[0]).toBe("عَفْوًا");
  });

  it("plain multiple-choice with several keys is left for the teacher to fix", () => {
    const out = normalizeQuestions([{ question: "Q", options: ["a", "b", "c"], answers: [0, 1] }], "pg");
    expect(out[0]!.answers).toEqual([]);
  });
});

describe("isDraftReady", () => {
  it("multiple-choice needs exactly one answer key before saving", () => {
    expect(isDraftReady({ question: "Q", options: ["a", "b"], answers: [] }, "pg")).toBe(false);
    expect(isDraftReady({ question: "Q", options: ["a", "b"], answers: [0] }, "pg")).toBe(true);
  });
  it("MCMA needs at least one answer key before saving", () => {
    expect(isDraftReady({ question: "Q", options: ["a", "b", "c"], answers: [] }, "mcma")).toBe(false);
    expect(isDraftReady({ question: "Q", options: ["a", "b", "c"], answers: [0, 2] }, "mcma")).toBe(true);
  });
});

describe("isDraftReady with pictures", () => {
  it("a choice may be only a picture", () => {
    expect(isDraftReady({ question: "Mana gambar kucing?", options: ["", "b"], optionImages: ["u/1.jpg", ""], answers: [0] }, "pg")).toBe(true);
  });
  it("a choice with neither text nor picture is not ready", () => {
    expect(isDraftReady({ question: "Q", options: ["", "b"], optionImages: ["", ""], answers: [0] }, "pg")).toBe(false);
  });
  it("a question may be only a picture", () => {
    expect(isDraftReady({ question: "", image: "u/2.jpg", options: ["a", "b"], answers: [1] }, "pg")).toBe(true);
    expect(isDraftReady({ question: "", options: ["a", "b"], answers: [1] }, "pg")).toBe(false);
  });
});

describe("htmlToMarkedText", () => {
  it("keeps bold marks so a bolded correct answer can be detected", () => {
    expect(htmlToMarkedText("<p>B. <strong>Jakarta</strong></p><img src='x'>")).toBe("B. **Jakarta**");
  });
});
