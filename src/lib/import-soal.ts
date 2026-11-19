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
    } else if (r.image_ref && !imageMap) {
      // Tanpa imageMap (resolusi dilakukan di klien): simpan id referensinya
      resolvedImage = r.image_ref.trim();
    }
    const tagMatch = question.match(/\[GAMBAR:\s*([^\]]+)\]/i);
    if (tagMatch) {
      const ref = tagMatch[1]?.trim();
      if (ref && imageMap && imageMap[ref]) {
        resolvedImage = imageMap[ref] ?? null;
      } else if (ref && !imageMap) {
        resolvedImage = ref;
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
type XNode = { tag: string; children: XNode[]; text: string; attrs: string };

function parseXmlFragment(xml: string): XNode {
  const root: XNode = { tag: "#root", children: [], text: "", attrs: "" };
  const stack: XNode[] = [root];
  const re = /<(\/?)([\w:.-]+)([^>]*?)(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1]!;
    if (m[5] !== undefined) {
      top.children.push({ tag: "#text", children: [], text: m[5], attrs: "" });
    } else if (m[1]) {
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i]!.tag === m[2]) { stack.length = i; break; }
      }
    } else {
      const node: XNode = { tag: m[2]!, children: [], text: "", attrs: m[3] || "" };
      top.children.push(node);
      if (!m[4] && !m[2]!.startsWith("?")) stack.push(node);
    }
  }
  return root;
}

function decodeXml(t: string): string {
  return t
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

const LATEX_SYMBOLS: Record<string, string> = {
  "×": "\\times ", "÷": "\\div ", "±": "\\pm ", "∓": "\\mp ", "≤": "\\le ", "≥": "\\ge ",
  "≠": "\\neq ", "≈": "\\approx ", "π": "\\pi ", "°": "^{\\circ}", "∞": "\\infty ",
  "α": "\\alpha ", "β": "\\beta ", "γ": "\\gamma ", "θ": "\\theta ", "Δ": "\\Delta ",
  "∑": "\\sum ", "∫": "\\int ", "·": "\\cdot ", "−": "-", "∠": "\\angle ",
  "%": "\\%", "#": "\\#", "&": "\\&", "{": "\\{", "}": "\\}",
};

function ommlToLatex(node: XNode): string {
  const kids = (n: XNode) => n.children.filter((c) => c.tag !== "#text");
  const child = (n: XNode, tag: string) => kids(n).find((c) => c.tag === tag);
  const all = (n: XNode | undefined): string => (n ? n.children.map(ommlToLatex).join("") : "");
  const g = (n: XNode | undefined) => `{${all(n)}}`;
  const chrVal = (n: XNode | undefined, prTag: string, valTag: string): string | null => {
    const pr = n && child(n, prTag);
    const c = pr && child(pr, valTag);
    if (!c) return null;
    const mm = c.attrs.match(/m:val="([^"]*)"/);
    return mm ? decodeXml(mm[1]!) : "";
  };

  switch (node.tag) {
    case "#text": return "";
    case "m:t": {
      const raw = decodeXml(node.children.map((c) => c.text).join(""));
      return Array.from(raw).map((ch) => LATEX_SYMBOLS[ch] ?? ch).join("");
    }
    case "m:f": {
      const type = chrVal(node, "m:fPr", "m:type");
      const num = child(node, "m:num"), den = child(node, "m:den");
      if (type === "lin") return `${all(num)}/${all(den)}`;
      if (type === "noBar") return `\\binom${g(num)}${g(den)}`;
      return `\\frac${g(num)}${g(den)}`;
    }
    case "m:sSup": return `{${all(child(node, "m:e"))}}^${g(child(node, "m:sup"))}`;
    case "m:sSub": return `{${all(child(node, "m:e"))}}_${g(child(node, "m:sub"))}`;
    case "m:sSubSup":
      return `{${all(child(node, "m:e"))}}_${g(child(node, "m:sub"))}^${g(child(node, "m:sup"))}`;
    case "m:sPre":
      return `{}_${g(child(node, "m:sub"))}^${g(child(node, "m:sup"))}${all(child(node, "m:e"))}`;
    case "m:rad": {
      const deg = all(child(node, "m:deg")).trim();
      const e = g(child(node, "m:e"));
      return deg ? `\\sqrt[${deg}]${e}` : `\\sqrt${e}`;
    }
    case "m:d": {
      const beg = chrVal(node, "m:dPr", "m:begChr");
      const end = chrVal(node, "m:dPr", "m:endChr");
      const sep = chrVal(node, "m:dPr", "m:sepChr") ?? ",";
      const esc = (c: string) => (c === "{" ? "\\{" : c === "}" ? "\\}" : c === "" ? "." : c);
      const es = kids(node).filter((c) => c.tag === "m:e").map((e) => all(e));
      return `\\left${esc(beg ?? "(")}${es.join(sep)}\\right${esc(end ?? ")")}`;
    }
    case "m:nary": {
      const chr = chrVal(node, "m:naryPr", "m:chr") ?? "∫";
      const op = ({ "∑": "\\sum", "∏": "\\prod", "∫": "\\int", "∬": "\\iint", "∮": "\\oint" } as Record<string, string>)[chr] ?? chr;
      const sub = all(child(node, "m:sub")), sup = all(child(node, "m:sup"));
      return `${op}${sub ? `_{${sub}}` : ""}${sup ? `^{${sup}}` : ""}${all(child(node, "m:e"))}`;
    }
    case "m:func": return `${all(child(node, "m:fName"))} ${all(child(node, "m:e"))}`;
    case "m:limLow": return `${all(child(node, "m:e"))}_${g(child(node, "m:lim"))}`;
    case "m:limUpp": return `${all(child(node, "m:e"))}^${g(child(node, "m:lim"))}`;
    case "m:bar": return `\\overline${g(child(node, "m:e"))}`;
    case "m:acc": {
      const c = chrVal(node, "m:accPr", "m:chr") ?? "̂";
      const cmd = c === "̄" ? "\\bar" : c === "⃗" || c === "→" ? "\\vec" : c === "̇" ? "\\dot" : "\\hat";
      return `${cmd}${g(child(node, "m:e"))}`;
    }
    case "m:m": {
      const rows = kids(node).filter((c) => c.tag === "m:mr")
        .map((r) => kids(r).filter((c) => c.tag === "m:e").map((e) => all(e)).join(" & "));
      return `\\begin{matrix}${rows.join(" \\\\ ")}\\end{matrix}`;
    }
    case "m:eqArr":
      return `\\begin{aligned}${kids(node).filter((c) => c.tag === "m:e").map((e) => all(e)).join(" \\\\ ")}\\end{aligned}`;
    default:
      if (/Pr$/.test(node.tag) || node.tag === "w:rPr") return "";
      return all(node);
  }
}

/**
 * Helper untuk mengonversi tag rumus/equation Word (Office Math Markup Language / OMML)
 * menjadi notasi LaTeX ($...$) yang dapat dirender KaTeX di frontend.
 */
export function convertDocxOmmlToText(xmlContent: string): string {
  return xmlContent.replace(
    /<m:oMathPara[\s>][\s\S]*?<\/m:oMathPara>|<m:oMath[\s>][\s\S]*?<\/m:oMath>/gi,
    (mathBlock) => {
      let latex: string;
      try {
        latex = ommlToLatex(parseXmlFragment(mathBlock)).replace(/\s+/g, " ").trim();
      } catch {
        latex = mathBlock.replace(/<[^>]+>/g, "").trim();
      }
      if (!latex) return "";
      const safe = latex.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      return `<w:r><w:t xml:space="preserve"> $${safe}$ </w:t></w:r>`;
    },
  );
}

/** Reduce Word HTML to compact text that keeps list numbering and bold/underline marks
 *  (teachers often mark the correct answer that way).
 *  If preserveImages is true, <img data-img-id="..."> will be converted to [GAMBAR: id]. */
export function htmlToMarkedText(html: string, preserveImages = false): string {
  let processed = html;

  // Konversi tabel HTML (Word Table) menjadi format Markdown Table yang terstruktur rapi
  processed = processed.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_, tableContent) => {
    const rows: string[][] = [];
    const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let trMatch: RegExpExecArray | null;
    while ((trMatch = trRegex.exec(tableContent))) {
      const cells: string[] = [];
      const rowContent = trMatch[1] || "";
      const cellRegex = /<(?:td|th)[^>]*>([\s\S]*?)<\/(?:td|th)>/gi;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellRegex.exec(rowContent))) {
        // Ambil isi teks sel (tetap pertahankan tag img jika ada gambar di dalam tabel)
        const cellRaw = cellMatch[1] || "";
        let cellText = cellRaw
          .replace(/<img[^>]*data-img-id=["']([^"']+)["'][^>]*>/gi, " [GAMBAR: $1] ")
          .replace(/<img[^>]*src=["'](img_[^"']+)["'][^>]*>/gi, " [GAMBAR: $1] ")
          .replace(/<[^>]+>/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        cells.push(cellText || "-");
      }
      if (cells.length > 0) rows.push(cells);
    }
    if (rows.length === 0) return "";

    const maxCols = Math.max(...rows.map((r) => r.length));
    const padRows = rows.map((r) => {
      while (r.length < maxCols) r.push("-");
      return "| " + r.join(" | ") + " |";
    });

    const headerDivider = "| " + Array(maxCols).fill("---").join(" | ") + " |";
    if (padRows.length >= 2) {
      return "\n\n" + padRows[0] + "\n" + headerDivider + "\n" + padRows.slice(1).join("\n") + "\n\n";
    }
    return "\n\n" + padRows.join("\n") + "\n\n";
  });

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
    // Superscript/subscript teks biasa Word (bukan Equation): 3<sup>2</sup> -> $3^{2}$
    .replace(/([A-Za-z0-9)]*)<sup[^>]*>([\s\S]*?)<\/sup>/gi, (_m: string, base: string, sup: string) => {
      const t = sup.replace(/<[^>]+>/g, "").trim();
      return t ? `$${base}^{${t}}$` : base;
    })
    .replace(/([A-Za-z0-9)]*)<sub[^>]*>([\s\S]*?)<\/sub>/gi, (_m: string, base: string, sub: string) => {
      const t = sub.replace(/<[^>]+>/g, "").trim();
      return t ? `$${base}_{${t}}$` : base;
    })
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

/**
 * Normalisasi teks ekstraksi PDF / Word untuk bahasa Arab:
 * Menggabungkan huruf Arab yang terpisah dengan harakatnya akibat parsing PDF font spacing.
 */
export function normalizeExtractedArabicText(text: string): string {
  if (!text) return "";
  // 1. Hubungkan huruf Arab dengan harakat yang terpisah spasi (contoh: َصبَا ُح -> صَبَاحُ)
  let res = text.replace(/([\u0600-\u06FF])\s+([\u064B-\u065F\u0670])/gu, "$1$2");
  // 2. Hubungkan harakat yang berdiri sendiri di awal kata dengan huruf sebelumnya bila spasi tipis
  res = res.replace(/([\u064B-\u065F\u0670])\s+([\u0600-\u06FF])/gu, "$1$2");
  // 3. Normalisasi kesalahan umum ekstraksi tanwin (fathah ganda / fathatain) pada PDF font encoding:
  // Catatan: regex harus tanpa \b standar ASCII karena batas kata Arab memerlukan lookaround/spasi
  res = res.replace(/([\u0600-\u06FF])\s*ارا(?=[\s.,!?:;()[\]{}"'\/\\]|$)/gu, "$1رًا");
  res = res.replace(/([\u0600-\u06FF])\s*اوا(?=[\s.,!?:;()[\]{}"'\/\\]|$)/gu, "$1وًا");
  res = res.replace(/([\u0600-\u06FF])\s*اا(?=[\s.,!?:;()[\]{}"'\/\\]|$)/gu, "$1ًا");
  return res;
}
