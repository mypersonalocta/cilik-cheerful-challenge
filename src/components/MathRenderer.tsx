import React, { useMemo } from "react";
import katex from "katex";

interface MathRendererProps {
  text?: string | null;
  className?: string;
  as?: "span" | "div" | "p";
}

/**
 * Komponen untuk merender teks yang mengandung notasi matematika / Equation / LaTeX
 * Mendukung format:
 * 1. $...$ (Inline math LaTeX)
 * 2. $$...$$ (Display block math LaTeX)
 * 3. \(...\) atau \[...\]
 * 4. Notasi umum hasil ekstraksi docx: x^2, a_1, √(x), dsb.
 */
export function MathRenderer({
  text = "",
  className = "",
  as = "span",
}: MathRendererProps) {
  const renderedHtml = useMemo(() => {
    if (!text || typeof text !== "string") return "";

    const UNICODE_SUP_MAP: Record<string, string> = {
      "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4",
      "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
      "⁺": "+", "⁻": "-", "ⁿ": "n"
    };

    // Bersihkan karakter escape yang rusak, misalnya \f (form-feed ASCII 0x0c) menjadi \f
    let content = text
      .replace(/\x0crac/g, "\\frac")
      .replace(/(^|[^\\])\bfrac\{/g, "$1\\frac{")
      .replace(/(^|[^\\])\bdfrac\{/g, "$1\\dfrac{");

    // Bungkus LaTeX "telanjang" yang tidak diapit tanda dollar (sering dihasilkan LLM)
    // Contoh: \frac{a}{b} -> $\frac{a}{b}$, \sqrt{x} -> $\sqrt{x}$
    content = content.replace(
      /(^|[^\$])(\\frac\{[^{}]+\}\{[^{}]+\}|\\dfrac\{[^{}]+\}\{[^{}]+\}|\\sqrt(?:\[[^\]]+\])?\{[^{}]+\})/g,
      "$1$$$2$$"
    );

    // Tangani karakter unicode superscript seperti 3² atau x³ jika LLM menulisnya demikian
    content = content.replace(/([a-zA-Z0-9)]+)([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ]+)/g, (_, base, sup) => {
      const normalSup = [...sup].map((c) => UNICODE_SUP_MAP[c] || c).join("");
      return `$${base}^{${normalSup}}$`;
    });

    // Fungsi pembersih notasi matematika sebelum dioper ke katex
    const cleanMath = (m: string) => {
      return m
        .trim()
        .replace(/\x0crac/g, "\\frac")
        .replace(/(^|[^\\])\bfrac\{/g, "$1\\frac{")
        .replace(/(^|[^\\])\bdfrac\{/g, "$1\\dfrac{");
    };

    // 1. Cek apakah ada notasi LaTeX eksplisit ($$, $, \(, \[, \frac, \sqrt)
    const hasExplicitLatex = /\$\$|(?:\$[^$\n]+\$)|\\\(|\\\[|\\frac|\\sqrt/i.test(content);

    if (hasExplicitLatex) {
      // Display Math $$...$$
      content = content.replace(/\$\$([\s\S]+?)\$\$/g, (_, math) => {
        try {
          return katex.renderToString(cleanMath(math), { displayMode: true, throwOnError: false });
        } catch {
          return _;
        }
      });

      // Display Math \[...\]
      content = content.replace(/\\\[([\s\S]+?)\\\]/g, (_, math) => {
        try {
          return katex.renderToString(cleanMath(math), { displayMode: true, throwOnError: false });
        } catch {
          return _;
        }
      });

      // Inline Math \(...\)
      content = content.replace(/\\\(([\s\S]+?)\\\)/g, (_, math) => {
        try {
          return katex.renderToString(cleanMath(math), { displayMode: false, throwOnError: false });
        } catch {
          return _;
        }
      });

      // Inline Math $...$
      content = content.replace(/\$([^\$\n]+?)\$/g, (_, math) => {
        try {
          return katex.renderToString(cleanMath(math), { displayMode: false, throwOnError: false });
        } catch {
          return _;
        }
      });

      return content;
    }

    // 2. Tidak ada LaTeX eksplisit: ubah notasi teks biasa (data lama) menjadi $LaTeX$ lalu render
    const toLatex = (m: string) => `$${m}$`;
    // Terapkan regex hanya di luar segmen $...$ yang sudah terbentuk
    const outside = (src: string, re: RegExp, fn: (...a: any[]) => string) =>
      src.split(/(\$[^$\n]*\$)/g).map((seg) => (seg.startsWith("$") && seg.endsWith("$") && seg.length > 1 ? seg : seg.replace(re, fn as any))).join("");
    // Pecahan dalam kurung: (1/2), (x+1/x-1)
    content = outside(content, /\(([^()\/\n]+)\/([^()\/\n]+)\)/g, (_, a, b) => toLatex(`\\frac{${a.trim()}}{${b.trim()}}`));
    // Pecahan angka: 3/4
    content = outside(content, /(^|[^\w$])(\d+)\/(\d+)(?![\w])/g, (_, pre, a, b) => pre + toLatex(`\\frac{${a}}{${b}}`));
    // Akar: 3√(8), √(16), √16
    content = outside(content, /(\d*)√\(([^()]+)\)|(\d*)√([a-zA-Z0-9]+)/g, (_, d1, i1, d2, i2) => {
      const d = d1 || d2, inside = i1 || i2;
      return toLatex(d ? `\\sqrt[${d}]{${inside}}` : `\\sqrt{${inside}}`);
    });
    // Pangkat: x^2, (x+1)^3, 2^(n+1)
    content = outside(content, /([a-zA-Z0-9]+|\([^()]+\))\^(\([^()]+\)|-?[a-zA-Z0-9]+)/g, (_, base, exp) => {
      const e = exp.startsWith("(") ? exp.slice(1, -1) : exp;
      return toLatex(`{${base}}^{${e}}`);
    });
    // Subskrip: a_1
    content = outside(content, /\b([a-zA-Z])_([a-zA-Z0-9]+)\b/g, (_, b, sub) => toLatex(`${b}_{${sub}}`));

    content = content.replace(/\$([^\$\n]+?)\$/g, (m, math) => {
      try {
        return katex.renderToString(cleanMath(math), { displayMode: false, throwOnError: false });
      } catch {
        return m;
      }
    });

    // 3. Render tabel markdown menjadi HTML table jika ada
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

    return content;
  }, [text]);

  const Tag = as;
  const isArabic = useMemo(() => /[\u0600-\u06FF]/.test(text || ""), [text]);

  return (
    <Tag
      className={`${className} ${isArabic ? "font-arabic leading-loose tracking-normal" : ""}`}
      dir={isArabic ? "auto" : undefined}
      dangerouslySetInnerHTML={{ __html: renderedHtml }}
    />
  );
}

