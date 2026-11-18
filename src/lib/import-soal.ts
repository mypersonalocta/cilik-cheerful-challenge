// Client-safe helpers for turning AI-extracted questions from a Word file into
// clean drafts the teacher reviews before saving.

export type ImportKind = "pg" | "esai" | "mc" | "kategori";

export type RawQuestion = {
  question: string;
  options: string[];
  categories?: string[] | null | undefined;
  answer?: number | null | undefined;
  answers?: number[] | null | undefined;
  image_url?: string | null | undefined;
  image_ref?: string | null | undefined;
  option_images?: (string | null)[] | null | undefined;
};

export type DraftQuestion = {
  question: string;
  options: string[];
  categories?: string[] | null;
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
export function normalizeQuestions(
  raw: RawQuestion[],
  kind: ImportKind,
  imageMap?: Record<string, string>,
): DraftQuestion[] {
  const out: DraftQuestion[] = [];
  for (const r of raw ?? []) {
    let question = (r?.question ?? "").trim();
    if (!question) continue;

    // Bersihkan tag [GAMBAR: ...] jika masih tersisa di teks pertanyaan
    let resolvedImage: string | null = r.image_url || null;
    if (r.image_ref && imageMap && imageMap[r.image_ref]) {
      resolvedImage = imageMap[r.image_ref] ?? null;
    }
    const tagMatch = question.match(/\[GAMBAR:\s*([^\]]+)\]/i);
    if (tagMatch) {
      const ref = tagMatch[1]?.trim();
      if (ref && imageMap && imageMap[ref]) {
        resolvedImage = imageMap[ref] ?? null;
      }
      question = question
        .replace(/\[GAMBAR:\s*[^\]]+\]/gi, "")
        .replace(/\n\s*\n+/g, "\n")
        .trim();
    }

    if (kind === "esai") {
      out.push({ question, options: [], answer: null, answers: null, image_url: resolvedImage, option_images: null });
      continue;
    }

    if (kind === "kategori") {
      const cats = Array.isArray(r.categories) && r.categories.length >= 2 ? r.categories : ["Benar", "Salah"];
      const statements = (r.options ?? []).map((o) => (o ?? "").trim()).filter(Boolean);
      if (statements.length < 2) continue;

      const rawAnswers = Array.isArray(r.answers) ? r.answers : [];
      const catAnswers = statements.map((_, idx) => {
        const ans = rawAnswers[idx];
        if (typeof ans === "number" && Number.isInteger(ans) && ans >= 0 && ans < cats.length) {
          return ans;
        }
        return 0; // Default ke kategori 0 (misal Benar) jika tidak tertera
      });

      out.push({
        question,
        options: statements,
        categories: cats,
        answer: null,
        answers: catAnswers,
        image_url: resolvedImage,
        option_images: null,
      });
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
        image_url: resolvedImage,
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
      image_url: resolvedImage,
      option_images: Array.isArray(r.option_images) ? r.option_images : null,
    });
  }
  return out;
}

/** A draft can be saved only when it is complete. */
export function isDraftReady(d: DraftQuestion, kind: ImportKind): boolean {
  if (!d.question.trim()) return false;
  if (kind === "esai") return true;
  if (kind === "kategori") {
    return (
      d.options.length >= 2 &&
      d.options.every((o) => o.trim()) &&
      Array.isArray(d.answers) &&
      d.answers.length === d.options.length &&
      d.answers.every((ans) => typeof ans === "number" && ans >= 0)
    );
  }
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

/**
 * Helper untuk mengonversi tag rumus/equation Word (Office Math Markup Language / OMML)
 * menjadi teks notasi matematika yang dapat dibaca oleh parser dan AI.
 */
export function convertDocxOmmlToText(xmlContent: string): string {
  function nodeToMathText(s: string): string {
    let prev: string;
    do {
      prev = s;
      // Pecahan: <m:f>...<m:num>...</m:num>...<m:den>...</m:den>...</m:f> -> (num/den)
      s = s.replace(
        /<m:f[\s>][\s\S]*?<m:num[\s>]([\s\S]*?)<\/m:num>[\s\S]*?<m:den[\s>]([\s\S]*?)<\/m:den>[\s\S]*?<\/m:f>/gi,
        (_, num, den) => "(" + nodeToMathText(num).trim() + "/" + nodeToMathText(den).trim() + ")",
      );
      // Pangkat / Superscript: <m:sSup>...<m:e>...</m:e>...<m:sup>...</m:sup>...</m:sSup> -> e^sup
      s = s.replace(
        /<m:sSup[\s>][\s\S]*?<m:e[\s>]([\s\S]*?)<\/m:e>[\s\S]*?<m:sup[\s>]([\s\S]*?)<\/m:sup>[\s\S]*?<\/m:sSup>/gi,
        (_, e, sup) => nodeToMathText(e).trim() + "^" + nodeToMathText(sup).trim(),
      );
      // Subscript: <m:sSub>...<m:e>...</m:e>...<m:sub>...</m:sub>...</m:sSub> -> e_sub
      s = s.replace(
        /<m:sSub[\s>][\s\S]*?<m:e[\s>]([\s\S]*?)<\/m:e>[\s\S]*?<m:sub[\s>]([\s\S]*?)<\/m:sub>[\s\S]*?<\/m:sSub>/gi,
        (_, e, sub) => nodeToMathText(e).trim() + "_" + nodeToMathText(sub).trim(),
      );
      // Sub-Superscript: <m:sSubSup>... -> e_sub^sup
      s = s.replace(
        /<m:sSubSup[\s>][\s\S]*?<m:e[\s>]([\s\S]*?)<\/m:e>[\s\S]*?<m:sub[\s>]([\s\S]*?)<\/m:sub>[\s\S]*?<m:sup[\s>]([\s\S]*?)<\/m:sup>[\s\S]*?<\/m:sSubSup>/gi,
        (_, e, sub, sup) =>
          nodeToMathText(e).trim() + "_" + nodeToMathText(sub).trim() + "^" + nodeToMathText(sup).trim(),
      );
      // Bentuk Akar: <m:rad>... -> √(e) atau deg√(e)
      s = s.replace(
        /<m:rad[\s>][\s\S]*?<m:deg[\s>]([\s\S]*?)<\/m:deg>[\s\S]*?<m:e[\s>]([\s\S]*?)<\/m:e>[\s\S]*?<\/m:rad>/gi,
        (_, deg, e) => {
          const d = nodeToMathText(deg).trim();
          return (d ? d + "√" : "√") + "(" + nodeToMathText(e).trim() + ")";
        },
      );
      s = s.replace(
        /<m:rad[\s>][\s\S]*?<m:e[\s>]([\s\S]*?)<\/m:e>[\s\S]*?<\/m:rad>/gi,
        (_, e) => "√(" + nodeToMathText(e).trim() + ")",
      );
      // Delimiter / tanda kurung: <m:d>...<m:e>...</m:e>...</m:d> -> (e)
      s = s.replace(
        /<m:d[\s>][\s\S]*?<m:e[\s>]([\s\S]*?)<\/m:e>[\s\S]*?<\/m:d>/gi,
        (_, e) => "(" + nodeToMathText(e).trim() + ")",
      );
    } while (s !== prev);

    // Ambil semua teks dari <m:t> atau <w:t>
    return s.replace(/<[mw]:t[^>]*>([\s\S]*?)<\/[mw]:t>/gi, "$1").replace(/<[^>]+>/g, "");
  }

  // Ganti seluruh tag math blok <m:oMathPara> atau <m:oMath> menjadi elemen run teks Word biasa <w:r><w:t>
  return xmlContent.replace(
    /<m:oMathPara[\s>][\s\S]*?<\/m:oMathPara>|<m:oMath[\s>][\s\S]*?<\/m:oMath>/gi,
    (mathBlock) => {
      const textMath = nodeToMathText(mathBlock).replace(/\s+/g, " ").trim();
      return `<w:r><w:t xml:space="preserve"> ${textMath} </w:t></w:r>`;
    },
  );
}

/** Reduce Word HTML to compact text that keeps list numbering and bold/underline marks
 *  (teachers often mark the correct answer that way).
 *  If preserveImages is true, <img data-img-id="..."> will be converted to [GAMBAR: id]. */
export function htmlToMarkedText(html: string, preserveImages = false): string {
  let processed = html;
  if (preserveImages) {
    // Tangkap data-img-id atau id atau alt
    processed = processed.replace(/<img[^>]*data-img-id=["']([^"']+)["'][^>]*>/gi, "\n[GAMBAR: $1]\n");
    // Tangkap jika ada src="img_..."
    processed = processed.replace(/<img[^>]*src=["'](img_[^"']+)["'][^>]*>/gi, "\n[GAMBAR: $1]\n");
    // Hapus sisa tag img lain yang tidak memiliki id
    processed = processed.replace(/<img[^>]*>/gi, "");
  } else {
    processed = processed.replace(/<img[^>]*>/gi, "");
  }

  return processed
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
