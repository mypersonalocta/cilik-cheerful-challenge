import { describe, expect, it } from "vitest";
import { htmlToMarkedText, isDraftReady, normalizeQuestions, splitDocumentIntoChunks } from "./import-soal";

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

  it("keeps italic and underline marks for highlighted words in questions", () => {
    expect(
      htmlToMarkedText("<p>Arti kata <em>melangkah</em> dan <u>berlari</u> adalah...</p>")
    ).toBe("Arti kata *melangkah* dan __berlari__ adalah...");
  });

  it("converts img tags with data-img-id or img_ src to [GAMBAR: id] when preserveImages is true", () => {
    expect(
      htmlToMarkedText("<p>Perhatikan gambar berikut:</p><img data-img-id='img_1' src='img_1'><p>A. Apel</p>", true)
    ).toBe("Perhatikan gambar berikut:\n[GAMBAR: img_1]\nA. Apel");
  });
});

describe("normalizeQuestions with imageMap", () => {
  it("maps image_ref to image_url from imageMap", () => {
    const raw: any[] = [
      {
        question: "Perhatikan gambar berikut:",
        options: ["Pilihan A", "Pilihan B"],
        answer: 0,
        image_ref: "img_1",
      },
    ];
    const imageMap = { img_1: "https://example.com/storage/img_1.png" };
    const out = normalizeQuestions(raw, "pg", imageMap);
    expect(out[0]?.image_url).toBe("https://example.com/storage/img_1.png");
  });

  it("extracts inline [GAMBAR: id] tag and clears it from question text", () => {
    const raw: any[] = [
      {
        question: "Perhatikan gambar di bawah!\n[GAMBAR: img_2]\nBerapa jumlah sudut bangun tersebut?",
        options: ["3 sudut", "4 sudut"],
        answer: 1,
      },
    ];
    const imageMap = { img_2: "data:image/webp;base64,sampledata" };
    const out = normalizeQuestions(raw, "pg", imageMap);
    expect(out[0]?.image_url).toBe("data:image/webp;base64,sampledata");
    expect(out[0]?.question).toBe("Perhatikan gambar di bawah!\nBerapa jumlah sudut bangun tersebut?");
  });
});

describe("splitDocumentIntoChunks", () => {
  it("keeps short documents in a single chunk", () => {
    const doc = "1. Apa ibu kota Indonesia?\nA. Bandung\nB. Jakarta\n2. 2 + 2 = ...\nA. 3\nB. 4";
    const { chunks, hasAnswerKeyAppendix } = splitDocumentIntoChunks(doc);
    expect(chunks).toHaveLength(1);
    expect(hasAnswerKeyAppendix).toBe(false);
  });

  it("splits 20 long story questions into multiple chunks without losing any question", () => {
    const longStory =
      "Pada suatu hari di desa yang sangat asri, Pak Budi menanam berbagai macam buah-buahan di kebun belakang rumahnya yang luas sekali. " +
      "Ia menanam mangga, jeruk, dan pepaya untuk dibagikan kepada tetangga sekitar saat musim panen tiba.";
    const questions = Array.from({ length: 20 }, (_, i) => {
      const n = i + 1;
      return `${n}. ${longStory}\nBerdasarkan cerita ke-${n} tersebut, apa yang ditanam Pak Budi?\nA. Mangga\nB. Apel\nC. Anggur\nD. Durian`;
    });
    const doc = `${questions.join("\n\n")}\n\nKunci Jawaban:\n${Array.from({ length: 20 }, (_, i) => `${i + 1}. A`).join(", ")}`;

    const { chunks, hasAnswerKeyAppendix } = splitDocumentIntoChunks(doc, {
      maxChunkChars: 2000,
      maxQuestionsPerChunk: 6,
    });

    expect(chunks.length).toBeGreaterThanOrEqual(4);
    expect(hasAnswerKeyAppendix).toBe(true);

    // Setiap chunk membawa referensi kunci jawaban
    for (const c of chunks) {
      expect(c).toContain("REFERENSI KUNCI JAWABAN DOKUMEN");
      expect(c).toContain("20. A");
    }

    // Semua 20 soal muncul utuh tanpa ada yang hilang
    const combined = chunks.join("\n");
    for (let n = 1; n <= 20; n++) {
      expect(combined).toContain(`Berdasarkan cerita ke-${n} tersebut`);
    }
  });

  it("keeps stimulus paragraph attached to the following numbered question", () => {
    const q1 = `1. ${"Kalimat panjang pertama. ".repeat(30)}\nA. Ya\nB. Tidak`;
    const q2 = `Bacalah teks berikut dengan saksama!\nDi sebuah hutan hiduplah seekor kancil yang cerdik.\n2. Siapa tokoh utama cerita tersebut?\nA. Kancil\nB. Buaya`;
    const doc = `${q1}\n\n${q2}`;

    const { chunks } = splitDocumentIntoChunks(doc, { maxChunkChars: 400, maxQuestionsPerChunk: 1 });
    expect(chunks).toHaveLength(2);
    expect(chunks[1]).toContain("Bacalah teks berikut dengan saksama!");
    expect(chunks[1]).toContain("2. Siapa tokoh utama cerita tersebut?");
  });

  it("does not split numbered sub-lists inside a question body", () => {
    const q1 = "1. Soal pertama.\nA. Ya\nB. Tidak";
    const q2 =
      "2. Perhatikan sifat-sifat cahaya berikut:\n" +
      "1. Merambat lurus\n" +
      "2. Dapat dipantulkan\n" +
      "3. Dapat dibiaskan\n" +
      "Manakah yang benar?\nA. 1 dan 2\nB. Semua benar";
    const q3 = "3. Soal ketiga.\nA. Benar\nB. Salah";
    const doc = `${q1}\n\n${q2}\n\n${q3}`;

    const { chunks } = splitDocumentIntoChunks(doc, { maxChunkChars: 120, maxQuestionsPerChunk: 1 });
    expect(chunks).toHaveLength(3);
    expect(chunks[1]).toContain("2. Perhatikan sifat-sifat cahaya berikut:");
    expect(chunks[1]).toContain("1. Merambat lurus");
    expect(chunks[1]).toContain("3. Dapat dibiaskan");
    expect(chunks[1]).toContain("B. Semua benar");
  });

  it("keeps a shared reading passage together with all questions in its number range", () => {
    const q1 = "1. Soal pembuka.\nA. A\nB. B";
    const shared =
      "Bacalah teks berikut untuk menjawab soal nomor 2 - 4!\n" +
      "Di sebuah desa kecil hiduplah seorang petani yang rajin menanam padi.\n" +
      "2. Siapa tokoh dalam bacaan tersebut?\nA. Petani\nB. Nelayan\n" +
      "3. Apa yang ditanam oleh tokoh?\nA. Padi\nB. Jagung\n" +
      "4. Di mana tokoh tinggal?\nA. Desa kecil\nB. Kota besar";
    const q5 = "5. Soal penutup.\nA. X\nB. Y";
    const doc = `${q1}\n\n${shared}\n\n${q5}`;

    const { chunks } = splitDocumentIntoChunks(doc, { maxChunkChars: 150, maxQuestionsPerChunk: 2 });
    expect(chunks).toHaveLength(3);
    expect(chunks[1]).toContain("Bacalah teks berikut untuk menjawab soal nomor 2 - 4!");
    expect(chunks[1]).toContain("2. Siapa tokoh dalam bacaan tersebut?");
    expect(chunks[1]).toContain("3. Apa yang ditanam oleh tokoh?");
    expect(chunks[1]).toContain("4. Di mana tokoh tinggal?");
  });
});
