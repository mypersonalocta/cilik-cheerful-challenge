import { describe, it, expect } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import { useState } from "react";
import {
  QuestionFormFields,
  createEmptyQuestionDraft,
  questionToDraft,
  validateQuestionDraft,
  buildQuestionPayload,
  type QuestionDraftState,
} from "@/components/questions/QuestionFormFields";

function ControlledQuestionForm({ initial }: { initial?: QuestionDraftState }) {
  const [draft, setDraft] = useState<QuestionDraftState>(
    () => initial ?? createEmptyQuestionDraft("pg")
  );
  return (
    <QuestionFormFields
      draft={draft}
      onChange={setDraft}
      essayEnabled
      inputClassName="input"
      compact
      showEssayHint
    />
  );
}

describe("QuestionFormFields helpers", () => {
  it("memvalidasi draft PG, MC, Kategori, dan Esai dengan benar", () => {
    const emptyPg = createEmptyQuestionDraft("pg");
    expect(validateQuestionDraft(emptyPg)?.title).toBe("Pertanyaan Kosong");

    const incompletePg: QuestionDraftState = {
      ...emptyPg,
      question: "Berapa 2 + 2?",
      options: ["3", "4", "", "6"],
    };
    expect(validateQuestionDraft(incompletePg)?.title).toBe("Opsi Belum Lengkap");

    const validPg: QuestionDraftState = {
      ...incompletePg,
      options: ["3", "4", "5", "6"],
      answer: 1,
    };
    expect(validateQuestionDraft(validPg)).toBeNull();

    const emptyMcAnswers: QuestionDraftState = {
      ...createEmptyQuestionDraft("mc"),
      question: "Pilih bilangan genap",
      options: ["2", "3", "4"],
      answers: [],
    };
    expect(validateQuestionDraft(emptyMcAnswers)?.title).toBe("Kunci Jawaban Kosong");

    const validKat: QuestionDraftState = {
      ...createEmptyQuestionDraft("kategori"),
      question: "Tentukan benar/salah",
      statements: ["2+2=4", "3+3=7"],
      categoryAnswers: [0, 1],
    };
    expect(validateQuestionDraft(validKat)).toBeNull();
  });

  it("membangun payload create dan update dengan rapi termasuk hapus gambar saat update", () => {
    const mcDraft: QuestionDraftState = {
      ...createEmptyQuestionDraft("mc"),
      question: "  Pilih bilangan prima  ",
      options: [" 2 ", " 3 ", " 4 "],
      answers: [1, 0],
      imageUrl: "https://example.com/q.png",
    };

    const createPayload = buildQuestionPayload(mcDraft, {
      classId: "cls-1",
      subjectId: "subj-1",
      createdBy: "user-1",
      mode: "create",
    });
    expect(createPayload).toMatchObject({
      class_id: "cls-1",
      subject_id: "subj-1",
      created_by: "user-1",
      kind: "mc",
      question: "Pilih bilangan prima",
      options: ["2", "3", "4"],
      answers: [0, 1],
      answer: null,
      image_url: "https://example.com/q.png",
    });

    const updatePayload = buildQuestionPayload(
      { ...mcDraft, imageUrl: null },
      {
        mode: "update",
        existingImageUrl: "https://example.com/old.png",
      }
    );
    expect(updatePayload.image_url).toBeNull();
    expect(updatePayload.created_by).toBeUndefined();
  });

  it("mengonversi row database soal menjadi draft edit dengan akurat", () => {
    const draft = questionToDraft({
      kind: "kategori",
      question: "Cek pernyataan",
      options: ["Pernyataan A", "Pernyataan B"],
      categories: ["Benar", "Salah"],
      answers: [0, 1],
      image_url: "https://example.com/img.png",
    });
    expect(draft.kind).toBe("kategori");
    expect(draft.statements).toEqual(["Pernyataan A", "Pernyataan B"]);
    expect(draft.categoryAnswers).toEqual([0, 1]);
    expect(draft.imageUrl).toBe("https://example.com/img.png");
  });
});

describe("QuestionFormFields UI", () => {
  it("berpindah antar jenis soal (PG -> MC -> Kategori -> Esai) dan menambah/menghapus opsi", () => {
    const { getByText, queryByPlaceholderText, getByPlaceholderText } = render(
      <ControlledQuestionForm />
    );

    // Default PG memiliki 4 opsi (A-D)
    expect(getByPlaceholderText("Pilihan A")).toBeTruthy();
    expect(getByPlaceholderText("Pilihan D")).toBeTruthy();

    // Pindah ke MC -> default 3 opsi + tombol Tambah Opsi
    fireEvent.click(getByText("Pilihan Ganda Kompleks"));
    expect(getByPlaceholderText("Pilihan jawaban 1")).toBeTruthy();
    expect(queryByPlaceholderText("Pilihan jawaban 4")).toBeNull();

    fireEvent.click(getByText("+ Tambah Opsi"));
    expect(getByPlaceholderText("Pilihan jawaban 4")).toBeTruthy();

    // Pindah ke Kategori -> tampilkan pernyataan + tombol Tambah Baris
    fireEvent.click(getByText("Kategori (Benar/Salah)"));
    expect(getByPlaceholderText("Tuliskan pernyataan 1 di sini...")).toBeTruthy();
    fireEvent.click(getByText("+ Tambah Baris"));
    expect(getByPlaceholderText("Tuliskan pernyataan 4 di sini...")).toBeTruthy();

    // Pindah ke Esai -> tampilkan catatan esai
    fireEvent.click(getByText("Esai"));
    expect(getByText(/Rekap Nilai/)).toBeTruthy();
  });
});

