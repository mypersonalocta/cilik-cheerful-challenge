// Client-safe helpers for turning AI-extracted questions from a Word file into
// clean drafts the teacher reviews before saving.

export type ImportKind = "pg" | "esai" | "mc";

export type RawQuestion = {
  question: string;
  options: string[];
  answer: number | null;
  answers?: number[] | null;
  image_url?: string | null;
  option_images?: (string | null)[] | null;
};

export type DraftQuestion = {
  question: string;
  options: string[];
  answer: number | null;
  answers?: number[] | null;
  image_url?: string | null;
  option_images?: (string | null)[] | null;
};

export type ImportResult = { questions: DraftQuestion[]; error: string | null };

export const MAX_OPTIONS = 6;
export const MAX_DOC_CHARS = 120_000;

/** Clean AI output: trim text, drop empty items, keep 2–6 options for PG & MC, and
 *  set the answer/answers to null when the file had no valid answer key for it. */
export function normalizeQuestions(raw: RawQuestion[], kind: ImportKind): DraftQuestion[] {
  const out: DraftQuestion[] = [];
  for (const r of raw ?? []) {
    const question = (r?.question ?? "").trim();
    if (!question) continue;
    if (kind === "esai") {
      out.push({ question, options: [], answer: null, answers: null, image_url: r.image_url || null, option_images: null });
      continue;
    }
    const options = (r.options ?? []).map((o) => (o ?? "").trim()).filter(Boolean).slice(0, MAX_OPTIONS);
    if (options.length < 2) continue;

    if (kind === "mc") {
      // Multiple choice (jawaban benar lebih dari satu)
      const rawAnsList = Array.isArray(r.answers)
        ? r.answers
        : r.answer !== null && r.answer !== undefined
        ? [r.answer]
        : [];
      const validAnswers = rawAnsList
        .filter((a): a is number => typeof a === "number" && Number.isInteger(a) && a >= 0 && a < options.length);
      const uniqueSorted = Array.from(new Set(validAnswers)).sort((a, b) => a - b);

      out.push({
        question,
        options,
        answer: null,
        answers: uniqueSorted.length > 0 ? uniqueSorted : null,
        image_url: r.image_url || null,
        option_images: Array.isArray(r.option_images) ? r.option_images : null,
      });
      continue;
    }

    // Default: PG biasa (jawaban tunggal)
    const a = r.answer;
    const answer = typeof a === "number" && Number.isInteger(a) && a >= 0 && a < options.length ? a : null;
    out.push({
      question,
      options,
      answer,
      answers: null,
      image_url: r.image_url || null,
      option_images: Array.isArray(r.option_images) ? r.option_images : null,
    });
  }
  return out;
}

/** A draft can be saved only when it is complete. */
export function isDraftReady(d: DraftQuestion, kind: ImportKind): boolean {
  if (!d.question.trim()) return false;
  if (kind === "esai") return true;
  if (kind === "mc") {
    return (
      d.options.length >= 2 &&
      d.options.every((o) => o.trim()) &&
      Array.isArray(d.answers) &&
      d.answers.length >= 1 &&
      d.answers.every((ans) => ans >= 0 && ans < d.options.length)
    );
  }
  return d.options.length >= 2 && d.options.every((o) => o.trim()) && d.answer !== null && d.answer < d.options.length;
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
