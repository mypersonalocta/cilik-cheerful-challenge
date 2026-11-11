// Client-safe helpers for turning AI-extracted questions from a Word file into
// clean drafts the teacher reviews before saving.

export type ImportKind = "pg" | "mcma";

/** answers = indeks jawaban benar. PG biasa tepat satu, MCMA satu atau lebih. */
export type RawQuestion = { question: string; options: string[]; answers: number[] };

/** image / optionImages = alamat gambar di penyimpanan ("" = tanpa gambar), ditambahkan guru saat memeriksa. */
export type DraftQuestion = { question: string; options: string[]; answers: number[]; image?: string | null; optionImages?: string[] };

export type ImportResult = { questions: DraftQuestion[]; error: string | null };

export const MAX_OPTIONS = 6;
export const MAX_DOC_CHARS = 120_000;
export const MAX_PDF_BYTES = 8 * 1024 * 1024;

/** Clean AI output: trim text, drop empty items, keep 2–6 options, and leave the
 *  answer key empty when the file had no valid key (PG needs exactly one). */
/** Invisible text-direction marks (common in Arabic copied from PDFs) break editing and display. */
const BIDI_MARKS = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const clean = (t: string | null | undefined) => (t ?? "").replace(BIDI_MARKS, "").replace(/\s+/g, " ").trim();

export function normalizeQuestions(raw: RawQuestion[], kind: ImportKind): DraftQuestion[] {
  const out: DraftQuestion[] = [];
  for (const r of raw ?? []) {
    const question = clean(r?.question);
    if (!question) continue;
    const options = (r.options ?? []).map(clean).filter(Boolean).slice(0, MAX_OPTIONS);
    if (options.length < 2) continue;
    const valid = [...new Set((r.answers ?? []).filter((a) => Number.isInteger(a) && a >= 0 && a < options.length))].sort((a, b) => a - b);
    const answers = kind === "pg" && valid.length !== 1 ? [] : valid;
    out.push({ question, options, answers });
  }
  return out;
}

/** A draft can be saved only when it is complete. A choice may be a picture without text. */
export function isDraftReady(d: DraftQuestion, kind: ImportKind): boolean {
  if (!d.question.trim() && !d.image) return false;
  if (d.options.length < 2 || !d.options.every((o, i) => o.trim() || d.optionImages?.[i])) return false;
  if (d.answers.some((a) => a < 0 || a >= d.options.length)) return false;
  return kind === "pg" ? d.answers.length === 1 : d.answers.length >= 1;
}

/** Reduce Word HTML to compact text that keeps list numbering and bold/underline marks
 *  (teachers often mark the correct answer that way). Images are dropped. */
export function htmlToMarkedText(html: string): string {
  return html
    .replace(/<img[^>]*>/gi, "")
    .replace(/<(strong|b)>/gi, "**").replace(/<\/(strong|b)>/gi, "**")
    .replace(/<u>/gi, "__").replace(/<\/u>/gi, "__")
    .replace(/<li>/gi, "\n- ")
    .replace(/<\/(p|li|h\d|tr)>/gi, "\n")
    .replace(/<(td|th)[^>]*>/gi, " | ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\*\*\s*\*\*/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}
