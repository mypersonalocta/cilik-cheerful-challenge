import React, { useMemo } from "react";
import katex from "katex";

interface MathRendererProps {
  text?: string | null;
  className?: string;
  as?: "span" | "div" | "p";
}

const UNICODE_SUP_MAP: Record<string, string> = {
  "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4",
  "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
  "⁺": "+", "⁻": "-", "ⁿ": "n",
};

const UNICODE_SUB_MAP: Record<string, string> = {
  "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4",
  "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9",
  "₊": "+", "₋": "-",
};

/** Perbaiki karakter escape LaTeX yang sering rusak saat disalin dari JSON / AI */
function repairEscapedLatex(s: string): string {
  return s
    .replace(/\x0crac\b/g, "\\frac")
    .replace(/\x09imes\b/g, "\\times")
    .replace(/\x09ext\b/g, "\\text")
    .replace(/\x09heta\b/g, "\\theta")
    .replace(/\x09an\b/g, "\\tan")
    .replace(/\x09riangle\b/g, "\\triangle")
    .replace(/\x09frac\b/g, "\\tfrac")
    .replace(/\x08eta\b/g, "\\beta")
    .replace(/\x08inom\b/g, "\\binom")
    .replace(/\x08egin\b/g, "\\begin")
    .replace(/\x0dight\b/g, "\\right")
    .replace(/(^|[^\\])\b(d?frac|tfrac)\{/g, "$1\\$2{");
}

function cleanMath(m: string): string {
  return repairEscapedLatex(m)
    .trim()
    .replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ]+)/g, (sup) => `^{${[...sup].map((c) => UNICODE_SUP_MAP[c] || c).join("")}}`)
    .replace(/([₀₁₂₃₄₅₆₇₈₉₊₋]+)/g, (sub) => `_{${[...sub].map((c) => UNICODE_SUB_MAP[c] || c).join("")}}`);
}

function renderKatex(math: string, displayMode: boolean, fallback: string): string {
  try {
    return katex.renderToString(cleanMath(math), {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: true,
    });
  } catch {
    return fallback;
  }
}

/**
 * Bungkus perintah LaTeX "telanjang" (tanpa tanda $) di teks biasa,
 * mendukung kurung kurawal bersarang seperti \frac{\sqrt{2}}{3}, pangkat/subskrip
 * kompleks seperti e^{-i\omega t}, perintah diikuti angka seperti \int2, dan
 * menggabungkan segmen rumus yang berdekatan (dipisahkan +, -, =, \ , dll.)
 * menjadi satu ekspresi KaTeX utuh.
 */
function wrapBareLatexCommands(src: string): string {
  const readBalanced = (str: string, start: number, open: string, close: string): number => {
    if (str[start] !== open) return start;
    let depth = 0;
    for (let k = start; k < str.length; k++) {
      if (str[k] === "\\") { k++; continue; }
      if (str[k] === open) depth++;
      else if (str[k] === close) {
        depth--;
        if (depth === 0) return k + 1;
      }
    }
    return start;
  };

  // 1. Bungkus perintah dengan argumen kurung kurawal: \frac{...}{...}, \sqrt[3]{...}, dll.
  const cmdRe = /\\(d?frac|tfrac|binom|sqrt|vec|overline|underline|hat|bar|tilde|text|mathrm|mathbf|mathbb|mathcal|operatorname)\b/g;
  let out = "";
  let i = 0;

  while (i < src.length) {
    cmdRe.lastIndex = i;
    const m = cmdRe.exec(src);
    if (!m) {
      out += src.slice(i);
      break;
    }
    out += src.slice(i, m.index);
    const cmd = m[1]!;
    let end = m.index + m[0].length;
    while (end < src.length && src[end] === " ") end++;

    if (src[end] === "[") {
      const next = readBalanced(src, end, "[", "]");
      if (next > end) end = next;
    }
    const arg1End = readBalanced(src, end, "{", "}");
    if (arg1End > end) {
      end = arg1End;
      if (cmd === "frac" || cmd === "dfrac" || cmd === "tfrac" || cmd === "binom") {
        let tmp = end;
        while (tmp < src.length && src[tmp] === " ") tmp++;
        const arg2End = readBalanced(src, tmp, "{", "}");
        if (arg2End > tmp) end = arg2End;
      }
      out += `$${src.slice(m.index, end)}$`;
      i = end;
    } else {
      out += m[0];
      i = m.index + m[0].length;
    }
  }

  // 2. Bungkus pangkat/subskrip dengan kurung kurawal: e^{-i\omega t}, x^{2n+1}, a_{i+1}
  const wrapScriptOutside = (input: string): string =>
    input
      .split(/(\$[^$\n]+\$|\u0000MATH_\d+\u0000)/g)
      .map((seg) => {
        if ((seg.startsWith("$") && seg.endsWith("$") && seg.length > 1) || seg.startsWith("\u0000MATH_")) {
          return seg;
        }
        let res = "";
        let pos = 0;
        const scriptRe = /([a-zA-Z0-9)]+)(\^|_)\{/g;
        while (pos < seg.length) {
          scriptRe.lastIndex = pos;
          const sm = scriptRe.exec(seg);
          if (!sm) {
            res += seg.slice(pos);
            break;
          }
          res += seg.slice(pos, sm.index);
          const braceStart = sm.index + sm[0].length - 1;
          const braceEnd = readBalanced(seg, braceStart, "{", "}");
          if (braceEnd > braceStart) {
            // Cek jika langsung diikuti _ atau ^ lagi (misal x_{1}^{2})
            let end = braceEnd;
            if ((seg[end] === "^" || seg[end] === "_") && seg[end + 1] === "{") {
              const secondEnd = readBalanced(seg, end + 1, "{", "}");
              if (secondEnd > end + 1) end = secondEnd;
            }
            res += `$${seg.slice(sm.index, end)}$`;
            pos = end;
          } else {
            res += sm[0];
            pos = sm.index + sm[0].length;
          }
        }
        return res;
      })
      .join("");

  out = wrapScriptOutside(out);

  // 3. Simbol LaTeX mandiri (termasuk yang langsung diikuti angka seperti \int2 atau \sin0)
  const standaloneSymRe =
    /\\(times|div|pm|mp|cdot|leq?|geq?|neq|approx|equiv|infty|pi|alpha|beta|gamma|delta|theta|lambda|mu|sigma|omega|Delta|Sigma|Omega|angle|triangle|perp|parallel|circ|degree|in|notin|subset|subseteq|cup|cap|forall|exists|rightarrow|leftarrow|Rightarrow|Leftarrow|Leftrightarrow|sum|prod|iint|iiint|oint|int|lim|sin|cos|tan|cot|sec|csc|log|ln)(?![a-zA-Z])/g;

  out = out
    .split(/(\$[^$\n]+\$|\u0000MATH_\d+\u0000)/g)
    .map((seg) =>
      (seg.startsWith("$") && seg.endsWith("$") && seg.length > 1) || seg.startsWith("\u0000MATH_")
        ? seg
        : seg.replace(standaloneSymRe, (sym) => `$${sym}$`)
    )
    .join("");

  // 4. Gabungkan segmen $...$ yang berdekatan jika hanya dipisahkan operator/spasi LaTeX (\ , +, -, =, angka, variabel tunggal)
  let prev = "";
  while (prev !== out) {
    prev = out;
    out = out.replace(
      /\$([^$\n]+)\$([\s\\+\-=<>*/,:;()0-9]+|\s+[a-zA-Z]\s+)\$/g,
      "$$$1$2"
    );
  }
  // Ikut sertakan angka/variabel pendek tepat setelah simbol seperti $\int$2 -> $\int 2$
  out = out.replace(/\$([^$\n]+)\$(\d+)/g, "$$$1 $2$$");

  return out;
}

/**
 * Komponen untuk merender teks yang mengandung notasi matematika / Equation / LaTeX
 * Mendukung:
 * 1. $$...$$ dan \[...\] (Display block math LaTeX)
 * 2. $...$ dan \(...\) (Inline math LaTeX)
 * 3. \begin{...}...\end{...} (Environment LaTeX: matrix, cases, align, dll.)
 * 4. Perintah LaTeX tanpa delimiter ($): \frac{a}{b}, \sqrt{x}, \times, \pi, dll.
 * 5. Notasi teks biasa & unicode: x^2, a_1, 3/4, √16, 3², H₂O, serta tabel Markdown.
 */
export function MathRenderer({
  text = "",
  className = "",
  as = "span",
}: MathRendererProps) {
  const renderedHtml = useMemo(() => {
    if (!text || typeof text !== "string") return "";

    const raw = repairEscapedLatex(text);

    // 1. Pisahkan dan lindungi blok LaTeX eksplisit terlebih dahulu agar tidak rusak oleh regex teks biasa
    const placeholders: string[] = [];
    const stash = (html: string) => {
      const idx = placeholders.length;
      placeholders.push(html);
      return `\u0000MATH_${idx}\u0000`;
    };

    let content = raw;

    // Display Math: $$...$$
    content = content.replace(/\$\$([\s\S]+?)\$\$/g, (m, math) =>
      stash(renderKatex(math, true, m))
    );

    // Display Math: \[...\]
    content = content.replace(/\\\[([\s\S]+?)\\\]/g, (m, math) =>
      stash(renderKatex(math, true, m))
    );

    // LaTeX environment: \begin{...}...\end{...}
    content = content.replace(/\\begin\{([a-zA-Z*]+)\}[\s\S]*?\\end\{\1\}/g, (m) =>
      stash(renderKatex(m, true, m))
    );

    // Inline Math: \(...\)
    content = content.replace(/\\\(([\s\S]+?)\\\)/g, (m, math) =>
      stash(renderKatex(math, false, m))
    );

    // Inline Math: $...$
    content = content.replace(/\$([^\$\n]+?)\$/g, (m, math) =>
      stash(renderKatex(math, false, m))
    );

    // 2. Tangani perintah LaTeX "telanjang" & notasi teks matematika pada segmen non-placeholder
    content = wrapBareLatexCommands(content);

    const toLatex = (m: string) => `$${m}$`;
    const outside = (src: string, re: RegExp, fn: (...a: any[]) => string) =>
      src
        .split(/(\$[^$\n]*\$|\u0000MATH_\d+\u0000)/g)
        .map((seg) =>
          (seg.startsWith("$") && seg.endsWith("$") && seg.length > 1) || seg.startsWith("\u0000MATH_")
            ? seg
            : seg.replace(re, fn as any)
        )
        .join("");

    // Unicode superscript (3², x³) dan subscript (H₂O)
    content = outside(content, /([a-zA-Z0-9)]+)([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ]+)/g, (_, base, sup) => {
      const normalSup = [...sup].map((c) => UNICODE_SUP_MAP[c] || c).join("");
      return toLatex(`${base}^{${normalSup}}`);
    });
    content = outside(content, /([a-zA-Z0-9)]+)([₀₁₂₃₄₅₆₇₈₉₊₋]+)/g, (_, base, sub) => {
      const normalSub = [...sub].map((c) => UNICODE_SUB_MAP[c] || c).join("");
      return toLatex(`${base}_{${normalSub}}`);
    });

    // Pecahan dalam kurung: (1/2), (3/2a), (x+1/x-1) — tolak kata "atau" seperti (Benar/Salah) atau (Ya/Tidak)
    const isMathTerm = (s: string) => {
      const t = s.trim();
      if (!t || t.length > 30) return false;
      // Tolak kata bahasa biasa (2+ huruf berurutan seperti Benar, Salah, Ya, Tidak, km, jam)
      if (/[a-zA-Z]{2,}/.test(t)) return false;
      return /^[a-zA-Z0-9+\-*^_.\s]+$/.test(t);
    };
    content = outside(content, /\(([^()\/\n]+)\/([^()\/\n]+)\)/g, (m, a, b) => {
      if (!isMathTerm(a) || !isMathTerm(b)) return m;
      return toLatex(`\\frac{${a.trim()}}{${b.trim()}}`);
    });
    // Pecahan angka & aljabar: 3/4, 3/2a, 2x/5, 3a/2b, 1/x, x/2
    // Tidak menangkap tanggal (17/08/1945), satuan (km/jam, m/s), atau kata "atau" (Benar/Salah, dan/atau)
    content = outside(
      content,
      /(^|[^\w$\/])(\d+[a-zA-Z]?|[a-zA-Z])\/(\d+[a-zA-Z]?|[a-zA-Z])(?![\w\/])/g,
      (m, pre, a, b) => {
        // Minimal salah satu sisi harus mengandung angka agar "m/s" atau "a/b" biasa tidak tertukar dengan satuan/atau
        if (!/\d/.test(a) && !/\d/.test(b)) return m;
        return pre + toLatex(`\\frac{${a}}{${b}}`);
      }
    );
    // Akar: 3√(8), √(16), √16
    content = outside(content, /(\d*)√\(([^()]+)\)|(\d*)√([a-zA-Z0-9]+)/g, (_, d1, i1, d2, i2) => {
      const d = d1 || d2;
      const inside = i1 || i2;
      return toLatex(d ? `\\sqrt[${d}]{${inside}}` : `\\sqrt{${inside}}`);
    });
    // Pangkat: x^2, (x+1)^3, 2^(n+1)
    content = outside(content, /([a-zA-Z0-9]+|\([^()]+\))\^(\([^()]+\)|-?[a-zA-Z0-9]+)/g, (_, base, exp) => {
      const e = exp.startsWith("(") ? exp.slice(1, -1) : exp;
      return toLatex(`{${base}}^{${e}}`);
    });
    // Subskrip: a_1
    content = outside(content, /\b([a-zA-Z])_([a-zA-Z0-9]+)\b/g, (_, b, sub) =>
      toLatex(`${b}_{${sub}}`)
    );

    // Render seluruh segmen $...$ yang baru terbentuk
    content = content.replace(/\$([^\$\n]+?)\$/g, (m, math) =>
      renderKatex(math, false, m)
    );

    // 3. Kembalikan semua placeholder LaTeX eksplisit
    content = content.replace(/\u0000MATH_(\d+)\u0000/g, (_, idx) => placeholders[Number(idx)] ?? "");

    // 4. Render tabel markdown menjadi HTML table jika ada (tetap jalan meski ada LaTeX)
    const tableRegex = /(?:(?:^|\n)\|[^\n]+\|\n\|(?:\s*[-:]+[-| :]*)\|\n(?:\|[^\n]+\|\n?)+)/g;
    content = content.replace(tableRegex, (match) => {
      const lines = match.trim().split("\n").map((l) => l.trim()).filter(Boolean);
      if (lines.length < 2 || !lines[0]) return match;
      const headerCells = lines[0].slice(1, -1).split("|").map((c) => c.trim());
      const dataLines = lines.slice(2);

      let html = `<div class="my-3 overflow-x-auto rounded-xl border border-border"><table class="w-full border-collapse text-left text-xs sm:text-sm"><thead><tr class="bg-muted/60 border-b border-border">`;
      for (const h of headerCells) {
        html += `<th class="p-2.5 font-bold">${h}</th>`;
      }
      html += `</tr></thead><tbody class="divide-y divide-border">`;
      for (const row of dataLines) {
        const cells = row.slice(1, -1).split("|").map((c) => c.trim());
        html += `<tr class="hover:bg-muted/30">`;
        for (const cell of cells) {
          html += `<td class="p-2.5">${cell}</td>`;
        }
        html += `</tr>`;
      }
      html += `</tbody></table></div>`;
      return html;
    });

    // 5. Render format teks inline (**bold**, *italic*, __underline__) dan bungkus teks Arab di luar tag HTML/KaTeX
    const arabicSegRe =
      /([\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+(?:[\s\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF\u060C\u061B\u061F\u0640\u0660-\u0669،؛؟]*[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]+)?)/g;
    let inKatexDepth = 0;
    content = content
      .split(/(<[^>]+>)/g)
      .map((part) => {
        if (part.startsWith("<") && part.endsWith(">")) {
          if (/^<span\b[^>]*class="[^"]*\bkatex\b/.test(part)) {
            inKatexDepth++;
          } else if (inKatexDepth > 0 && /^<span\b/.test(part)) {
            inKatexDepth++;
          } else if (inKatexDepth > 0 && /^<\/span>/.test(part)) {
            inKatexDepth--;
          }
          return part;
        }
        if (inKatexDepth > 0) return part;

        // Bersihkan spasi horizontal berlebih (dari copy-paste Word/PDF) dan format penekanan kata
        let formatted = part
          .replace(/[ \t\u00A0]{2,}/g, " ")
          .replace(/\*\*\*([^\s*](?:[^*\n]*?[^\s*])?)\*\*\*/g, '<strong class="font-extrabold"><em class="italic">$1</em></strong>')
          .replace(/\*\*([^\s*](?:[^*\n]*?[^\s*])?)\*\*/g, '<strong class="font-extrabold">$1</strong>')
          .replace(/__([^\s_](?:[^_\n]*?[^\s_])?)__/g, '<u class="underline decoration-2 underline-offset-2">$1</u>')
          .replace(/(^|[\s(\["'“‘])\*([^\s*](?:[^*\n]*?[^\s*])?)\*(?=[\s).,!?:;\]"'”’]|$)/g, '$1<em class="italic">$2</em>');

        // Bungkus segmen teks Bahasa Arab di luar tag HTML yang baru terbentuk
        formatted = formatted
          .split(/(<[^>]+>)/g)
          .map((sub) => {
            if (sub.startsWith("<") && sub.endsWith(">")) return sub;
            return sub.replace(arabicSegRe, '<span class="arabic-text" dir="rtl">$1</span>');
          })
          .join("");

        return formatted;
      })
      .join("");

    return content;
  }, [text]);

  const Tag = as;
  const isArabic = useMemo(() => /[\u0600-\u06FF]/.test(text || ""), [text]);

  return (
    <Tag
      className={`${className} ${isArabic ? "leading-loose tracking-normal" : ""}`}
      dir={isArabic ? "auto" : undefined}
      dangerouslySetInnerHTML={{ __html: renderedHtml }}
    />
  );
}
