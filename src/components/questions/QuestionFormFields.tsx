import { ImageUploader } from "@/components/ImageUploader";
import { MathEditable } from "@/components/MathEditable";

export type QuestionKind = "pg" | "esai" | "mc" | "kategori";

export interface QuestionDraftState {
  kind: QuestionKind;
  question: string;
  options: string[];
  answer: number;
  answers: number[];
  categories: string[];
  statements: string[];
  categoryAnswers: number[];
  imageUrl: string | null;
  optionImages: (string | null)[];
}

export function createEmptyQuestionDraft(kind: QuestionKind = "pg"): QuestionDraftState {
  return {
    kind,
    question: "",
    options: kind === "mc" ? ["", "", ""] : ["", "", "", ""],
    answer: 0,
    answers: [0],
    categories: ["Benar", "Salah"],
    statements: ["", "", ""],
    categoryAnswers: [0, 0, 0],
    imageUrl: null,
    optionImages: kind === "mc" ? [null, null, null] : [null, null, null, null],
  };
}

export function questionToDraft(q: any): QuestionDraftState {
  const kind: QuestionKind =
    q?.kind === "mc" || q?.kind === "kategori" || q?.kind === "esai" ? q.kind : "pg";
  const initialOpts: string[] =
    Array.isArray(q?.options) && q.options.length >= 2
      ? [...q.options]
      : kind === "mc"
        ? ["", "", ""]
        : ["", "", "", ""];
  const initialOptImages: (string | null)[] = initialOpts.map((_, i) =>
    Array.isArray(q?.option_images) && q.option_images[i] ? q.option_images[i] : null
  );
  const validMcAnswers = Array.isArray(q?.answers)
    ? q.answers.filter((a: unknown): a is number => typeof a === "number" && a >= 0 && a < initialOpts.length)
    : [];
  const statements: string[] =
    kind === "kategori" && Array.isArray(q?.options) && q.options.length > 0
      ? [...q.options]
      : ["", "", ""];
  const categoryAnswers: number[] =
    kind === "kategori" && Array.isArray(q?.answers) && q.answers.length > 0
      ? [...q.answers]
      : statements.map(() => 0);

  return {
    kind,
    question: typeof q?.question === "string" ? q.question : "",
    options: initialOpts,
    answer: typeof q?.answer === "number" && q.answer >= 0 && q.answer < initialOpts.length ? q.answer : 0,
    answers: validMcAnswers.length > 0 ? validMcAnswers : [0],
    categories:
      Array.isArray(q?.categories) && q.categories.length >= 2 ? [...q.categories] : ["Benar", "Salah"],
    statements,
    categoryAnswers,
    imageUrl: q?.image_url || null,
    optionImages: initialOptImages,
  };
}

export function validateQuestionDraft(
  draft: QuestionDraftState
): { title: string; message: string } | null {
  if (!draft.question.trim()) {
    return { title: "Pertanyaan Kosong", message: "Tuliskan pertanyaan atau narasi soal." };
  }
  if ((draft.kind === "pg" || draft.kind === "mc") && draft.options.some((o) => !o.trim())) {
    return { title: "Opsi Belum Lengkap", message: "Harap isi semua pilihan jawaban." };
  }
  if (draft.kind === "mc" && draft.answers.length === 0) {
    return {
      title: "Kunci Jawaban Kosong",
      message: "Pilih minimal satu kunci jawaban yang benar untuk Pilihan Ganda Kompleks.",
    };
  }
  if (draft.kind === "kategori") {
    if (draft.statements.some((s) => !s.trim())) {
      return {
        title: "Pernyataan Belum Lengkap",
        message: "Harap isi semua teks baris pernyataan.",
      };
    }
    if (draft.statements.length < 2) {
      return {
        title: "Pernyataan Kurang",
        message: "Minimal masukkan 2 pernyataan untuk soal kategori.",
      };
    }
  }
  return null;
}

export interface QuestionMutationPayload {
  kind: QuestionKind;
  question: string;
  options: string[] | null;
  categories?: string[] | null;
  answer: number | null;
  answers: number[] | null;
  class_id?: string;
  subject_id?: string;
  created_by?: string;
  image_url?: string | null;
  option_images?: (string | null)[] | null;
}

export function buildQuestionPayload(
  draft: QuestionDraftState,
  opts: {
    classId?: string;
    subjectId?: string;
    createdBy?: string | undefined;
    mode: "create" | "update";
    existingImageUrl?: string | null;
    existingOptionImages?: (string | null)[] | null;
  }
): QuestionMutationPayload {
  const base: QuestionMutationPayload =
    draft.kind === "pg"
      ? {
          kind: "pg" as const,
          question: draft.question.trim(),
          options: draft.options.map((o) => o.trim()),
          categories: null,
          answer: draft.answer,
          answers: null,
        }
      : draft.kind === "mc"
        ? {
            kind: "mc" as const,
            question: draft.question.trim(),
            options: draft.options.map((o) => o.trim()),
            categories: null,
            answer: null,
            answers: [...draft.answers].sort((a, b) => a - b),
          }
        : draft.kind === "kategori"
          ? {
              kind: "kategori" as const,
              question: draft.question.trim(),
              options: draft.statements.map((s) => s.trim()),
              categories: draft.categories,
              answers: draft.statements.map((_, i) => draft.categoryAnswers[i] ?? 0),
              answer: null,
            }
          : {
              kind: "esai" as const,
              question: draft.question.trim(),
              options: null,
              categories: null,
              answer: null,
              answers: null,
            };

  if (opts.classId) base.class_id = opts.classId;
  if (opts.subjectId) base.subject_id = opts.subjectId;
  if (opts.mode === "create" && opts.createdBy) base.created_by = opts.createdBy;

  if (draft.imageUrl) {
    base.image_url = draft.imageUrl;
  } else if (opts.mode === "update" && opts.existingImageUrl) {
    base.image_url = null;
  }

  if (draft.kind === "pg" || draft.kind === "mc") {
    if (draft.optionImages.some(Boolean)) {
      base.option_images = draft.optionImages;
    } else if (opts.mode === "update" && opts.existingOptionImages) {
      base.option_images = null;
    }
  } else if (opts.mode === "update") {
    base.option_images = null;
  }

  return base;
}

interface QuestionFormFieldsProps {
  draft: QuestionDraftState;
  onChange: (next: QuestionDraftState) => void;
  essayEnabled: boolean;
  allowExistingEssay?: boolean;
  inputClassName: string;
  compact?: boolean;
  showEssayHint?: boolean;
}

/**
 * Komponen bersama (single source of truth) untuk seluruh field form Tambah & Edit Soal
 * di halaman Admin maupun Guru.
 */
export function QuestionFormFields({
  draft,
  onChange,
  essayEnabled,
  allowExistingEssay = false,
  inputClassName,
  compact = true,
  showEssayHint = false,
}: QuestionFormFieldsProps) {
  const update = (patch: Partial<QuestionDraftState>) => onChange({ ...draft, ...patch });

  const switchKind = (nextKind: QuestionKind) => {
    if (nextKind === "pg") {
      const nextOpts =
        draft.options.length < 4
          ? [...draft.options, ...Array(4 - draft.options.length).fill("")]
          : draft.options;
      const nextImgs =
        draft.optionImages.length < nextOpts.length
          ? [...draft.optionImages, ...Array(nextOpts.length - draft.optionImages.length).fill(null)]
          : draft.optionImages.slice(0, nextOpts.length);
      update({
        kind: "pg",
        options: nextOpts,
        optionImages: nextImgs,
        answer: draft.answer < nextOpts.length ? draft.answer : 0,
      });
    } else if (nextKind === "mc") {
      const nextOpts =
        draft.options.length > 3
          ? draft.options.slice(0, 3)
          : draft.options.length < 3
            ? [...draft.options, ...Array(3 - draft.options.length).fill("")]
            : draft.options;
      const nextImgs =
        draft.optionImages.length > nextOpts.length
          ? draft.optionImages.slice(0, nextOpts.length)
          : [...draft.optionImages, ...Array(nextOpts.length - draft.optionImages.length).fill(null)];
      const validAnswers = draft.answers.filter((i) => i < nextOpts.length);
      update({
        kind: "mc",
        options: nextOpts,
        optionImages: nextImgs,
        answers: validAnswers.length > 0 ? validAnswers : [0],
      });
    } else {
      update({ kind: nextKind });
    }
  };

  const kindBtnClass = (active: boolean) =>
    compact
      ? `flex-1 min-w-[110px] rounded-xl py-2 text-xs font-bold border-2 transition ${
          active ? "border-primary bg-primary text-primary-foreground" : "border-border"
        }`
      : `rounded-2xl border-2 px-4 py-2 text-sm font-bold transition ${
          active
            ? "border-primary bg-primary text-primary-foreground"
            : "border-border bg-card hover:border-primary"
        }`;

  return (
    <div className={compact ? "space-y-3" : "space-y-4"}>
      {/* Jenis Soal */}
      <div className="space-y-1">
        {compact && <span className="block text-xs font-semibold">Jenis Soal</span>}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => switchKind("pg")}
            className={kindBtnClass(draft.kind === "pg")}
          >
            Pilihan Ganda
          </button>
          <button
            type="button"
            onClick={() => switchKind("mc")}
            className={kindBtnClass(draft.kind === "mc")}
          >
            Pilihan Ganda Kompleks
          </button>
          <button
            type="button"
            onClick={() => switchKind("kategori")}
            className={kindBtnClass(draft.kind === "kategori")}
          >
            Kategori (Benar/Salah)
          </button>
          {(essayEnabled || (allowExistingEssay && draft.kind === "esai")) && (
            <button
              type="button"
              onClick={() => switchKind("esai")}
              className={kindBtnClass(draft.kind === "esai")}
            >
              {compact ? "Esai" : "Esai / Uraian"}
            </button>
          )}
        </div>
      </div>

      {/* Teks Pertanyaan / Narasi */}
      <div className={`block space-y-1 ${compact ? "text-xs font-semibold" : "font-semibold"}`}>
        <span>Teks Pertanyaan / Narasi</span>
        <MathEditable
          multiline
          rows={3}
          value={draft.question}
          onChange={(v) => update({ question: v })}
          placeholder="Ketik pertanyaan atau teks narasi soal di sini..."
          className={inputClassName}
        />
      </div>

      {/* Gambar Lampiran Soal */}
      <ImageUploader
        value={draft.imageUrl}
        onChange={(url) => update({ imageUrl: url })}
        label="Gambar Lampiran Soal"
      />

      {/* Soal Kategori (Benar/Salah) */}
      {draft.kind === "kategori" && (
        <div className="space-y-3 pt-2 border-t">
          <div className="flex items-center justify-between gap-2">
            <span className={compact ? "text-xs font-bold" : "text-sm font-bold"}>
              Tabel Pernyataan & Kunci Kategori:
            </span>
            <button
              type="button"
              onClick={() =>
                update({
                  statements: [...draft.statements, ""],
                  categoryAnswers: [...draft.categoryAnswers, 0],
                })
              }
              className="rounded-lg bg-primary/10 text-primary px-2.5 py-1 text-xs font-bold hover:bg-primary/20 transition"
            >
              + Tambah Baris
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Tuliskan pernyataan pada setiap baris dan pilih kunci jawaban kategori yang benar (Benar atau Salah).
          </p>

          <div className="space-y-2">
            {draft.statements.map((stmt, sIdx) => {
              const curAns = draft.categoryAnswers[sIdx] ?? 0;
              return (
                <div key={sIdx} className="rounded-xl border border-border p-3 space-y-2 bg-muted/20">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-xs text-foreground">
                      Pernyataan {sIdx + 1}
                    </span>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1">
                        {draft.categories.map((cat, cIdx) => {
                          const isSelected = curAns === cIdx;
                          return (
                            <button
                              key={cIdx}
                              type="button"
                              onClick={() => {
                                const updated = [...draft.categoryAnswers];
                                updated[sIdx] = cIdx;
                                update({ categoryAnswers: updated });
                              }}
                              className={`rounded-lg px-2.5 py-1 text-xs font-bold border transition ${
                                isSelected
                                  ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                                  : "border-border bg-card text-foreground hover:border-primary/50"
                              }`}
                            >
                              {cat} {isSelected && "✓"}
                            </button>
                          );
                        })}
                      </div>

                      {draft.statements.length > 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            update({
                              statements: draft.statements.filter((_, i) => i !== sIdx),
                              categoryAnswers: draft.categoryAnswers.filter((_, i) => i !== sIdx),
                            })
                          }
                          className="text-destructive hover:bg-destructive/10 rounded-md p-1 text-xs font-bold"
                          title="Hapus baris ini"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>

                  <MathEditable
                    multiline
                    rows={2}
                    value={stmt}
                    onChange={(v) => {
                      const updated = [...draft.statements];
                      updated[sIdx] = v;
                      update({ statements: updated });
                    }}
                    placeholder={`Tuliskan pernyataan ${sIdx + 1} di sini...`}
                    className={inputClassName}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Catatan Soal Esai */}
      {draft.kind === "esai" && showEssayHint && (
        <p className="text-sm text-muted-foreground bg-muted p-3.5 rounded-2xl">
          Jawaban esai siswa diperiksa dan dinilai melalui menu <b>Rekap Nilai</b>.
        </p>
      )}

      {/* Soal PG & MC */}
      {(draft.kind === "pg" || draft.kind === "mc") && (
        <div className="space-y-2 pt-1 border-t">
          <div className="flex items-center justify-between gap-2">
            <span className={compact ? "text-xs font-bold block" : "text-sm text-muted-foreground"}>
              {draft.kind === "mc"
                ? "Centang kotak di kiri untuk memilih kunci jawaban benar (bisa lebih dari satu):"
                : "Klik huruf di kiri untuk memilih kunci jawaban yang benar:"}
            </span>
            {draft.kind === "mc" && (
              <button
                type="button"
                onClick={() =>
                  update({
                    options: [...draft.options, ""],
                    optionImages: [...draft.optionImages, null],
                  })
                }
                className="rounded-lg bg-primary/10 text-primary px-2.5 py-1 text-xs font-bold hover:bg-primary/20 transition shrink-0"
              >
                + Tambah Opsi
              </button>
            )}
          </div>

          {draft.options.map((opt, idx) => {
            const label = String.fromCharCode(65 + idx);
            const isChecked = draft.kind === "pg" ? draft.answer === idx : draft.answers.includes(idx);

            const toggleAnswer = () => {
              if (draft.kind === "pg") {
                update({ answer: idx });
              } else {
                const nextAnswers = draft.answers.includes(idx)
                  ? draft.answers.filter((i) => i !== idx)
                  : [...draft.answers, idx].sort((a, b) => a - b);
                update({ answers: nextAnswers });
              }
            };

            const removeOption = () => {
              update({
                options: draft.options.filter((_, i) => i !== idx),
                optionImages: draft.optionImages.filter((_, i) => i !== idx),
                answers: draft.answers
                  .filter((i) => i !== idx)
                  .map((i) => (i > idx ? i - 1 : i)),
              });
            };

            return (
              <div key={idx} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleAnswer}
                  className={`${compact ? "h-8 w-8 text-xs" : "h-11 w-11 text-sm"} shrink-0 transition flex items-center justify-center font-bold ${
                    draft.kind === "mc"
                      ? `rounded-lg border-2 ${
                          isChecked
                            ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                            : "border-muted-foreground/40 bg-card hover:border-primary"
                        }`
                      : `rounded-full border-2 ${
                          isChecked
                            ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                            : "border-border bg-card hover:border-primary"
                        }`
                  }`}
                  title={`Pilih sebagai kunci jawaban benar (${label})`}
                >
                  {draft.kind === "mc" ? (isChecked ? "✓" : "") : label}
                </button>
                <MathEditable
                  value={opt}
                  onChange={(v) => {
                    const updated = [...draft.options];
                    updated[idx] = v;
                    update({ options: updated });
                  }}
                  placeholder={draft.kind === "mc" ? `Pilihan jawaban ${idx + 1}` : `Pilihan ${label}`}
                  className={`${inputClassName} mt-0`}
                />
                <ImageUploader
                  compact
                  value={draft.optionImages[idx] ?? null}
                  onChange={(url) => {
                    const updated = [...draft.optionImages];
                    updated[idx] = url;
                    update({ optionImages: updated });
                  }}
                  label={draft.kind === "mc" ? `Gambar Opsi ${idx + 1}` : `Gambar Opsi ${label}`}
                />
                {draft.kind === "mc" && draft.options.length > 2 && (
                  <button
                    type="button"
                    onClick={removeOption}
                    title={`Hapus opsi ${idx + 1}`}
                    className="text-destructive hover:bg-destructive/10 rounded-lg p-1.5 text-xs font-bold transition shrink-0"
                  >
                    ✕
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

