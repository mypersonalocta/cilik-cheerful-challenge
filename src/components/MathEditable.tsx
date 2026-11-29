import { useRef, useLayoutEffect } from "react";
import { MathRenderer } from "@/components/MathRenderer";

/** Deteksi apakah teks mengandung rumus matematika (LaTeX, pecahan, pangkat, akar, tabel) atau format sorotan */
function hasRichFormatting(text: string): boolean {
  if (!text) return false;
  return (
    /\$|\\[a-zA-Z()[\]]|[\^_]|√|[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ₀₁₂₃₄₅₆₇₈₉]|(?:\d+[a-zA-Z]?|[a-zA-Z])\s*\/\s*(?:\d+[a-zA-Z]?|[a-zA-Z])|\*\*[^*]+\*\*|\*[^*\n]+\*|\|[^|\n]+\|/.test(
      text
    )
  );
}

/**
 * Field teks dengan dukungan format sorotan (B/I/U) dan pratinjau langsung rumus matematika (KaTeX).
 * Selalu merender textarea/input asli (tanpa toggle blur/focus) sehingga kursor selalu stabil,
 * tidak berkedip buka-tutup, dan nyaman dipakai di desktop maupun layar sentuh.
 */
export function MathEditable({
  value,
  onChange,
  className = "",
  multiline = false,
  rows = 2,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  multiline?: boolean;
  rows?: number;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Auto-resize textarea agar tingginya pas dengan konten teks
  const adjustTextareaHeight = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(el.scrollHeight, rows * 24)}px`;
  };

  useLayoutEffect(() => {
    if (multiline) {
      adjustTextareaHeight();
    }
  }, [multiline, value, rows]);

  // Bungkus teks yang diseleksi dengan penanda markdown (**bold**, *italic*, __underline__)
  const wrapSelection = (marker: "**" | "*" | "__") => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const selected = value.slice(start, end) || "kata";
    const next = `${value.slice(0, start)}${marker}${selected}${marker}${value.slice(end)}`;
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + marker.length, start + marker.length + selected.length);
      adjustTextareaHeight();
    });
  };

  // Sisipkan atau ubah teks terseleksi (mis. "3/2a") menjadi pecahan LaTeX eksplisit $\frac{...}{...}$
  const insertFraction = () => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const selected = value.slice(start, end).trim();
    let snippet: string;
    let selStartOffset: number;
    let selEndOffset: number;

    if (selected.includes("/")) {
      const [num, ...rest] = selected.split("/");
      const den = rest.join("/").trim() || "b";
      snippet = `$\\frac{${(num || "a").trim()}}{${den}}$`;
      selStartOffset = snippet.length;
      selEndOffset = snippet.length;
    } else if (selected) {
      snippet = `$\\frac{${selected}}{b}$`;
      selStartOffset = snippet.length - 3;
      selEndOffset = snippet.length - 2;
    } else {
      snippet = `$\\frac{a}{b}$`;
      selStartOffset = 7;
      selEndOffset = 8;
    }

    const next = `${value.slice(0, start)}${snippet}${value.slice(end)}`;
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + selStartOffset, start + selEndOffset);
      adjustTextareaHeight();
    });
  };

  const showPreview = hasRichFormatting(value);

  if (multiline) {
    return (
      <div className="space-y-1.5 w-full">
        <div className="flex flex-wrap items-center gap-1 text-[11px]">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => wrapSelection("**")}
            title="Tebal (Ctrl+B)"
            className="rounded-md border border-border bg-muted/60 px-2 py-0.5 font-extrabold hover:bg-muted transition"
          >
            B
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => wrapSelection("*")}
            title="Miring (Ctrl+I)"
            className="rounded-md border border-border bg-muted/60 px-2 py-0.5 italic font-semibold hover:bg-muted transition"
          >
            I
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => wrapSelection("__")}
            title="Garis Bawah (Ctrl+U)"
            className="rounded-md border border-border bg-muted/60 px-2 py-0.5 underline font-semibold hover:bg-muted transition"
          >
            U
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={insertFraction}
            title="Sisipkan pecahan LaTeX (atau blok misal 3/2a lalu klik)"
            className="rounded-md border border-border bg-muted/60 px-2 py-0.5 font-semibold hover:bg-muted transition"
          >
            a/b
          </button>
          <span className="text-[10px] text-muted-foreground ml-1">
            Blok kata lalu klik B/I/U/a/b · Pecahan khusus: $\frac&#123;3&#125;&#123;2a&#125;$
          </span>
        </div>

        <textarea
          ref={textareaRef}
          rows={rows}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            adjustTextareaHeight();
          }}
          onKeyDown={(e) => {
            if (e.ctrlKey || e.metaKey) {
              const k = e.key.toLowerCase();
              if (k === "b") {
                e.preventDefault();
                wrapSelection("**");
              } else if (k === "i") {
                e.preventDefault();
                wrapSelection("*");
              } else if (k === "u") {
                e.preventDefault();
                wrapSelection("__");
              }
            }
          }}
          placeholder={placeholder}
          aria-label={ariaLabel}
          className={`${className} overflow-hidden resize-none`}
          style={{ minHeight: `${rows * 1.5}rem` }}
        />

        {showPreview && (
          <div className="rounded-xl border border-border/70 bg-muted/30 px-3 py-2 text-xs">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">
              Pratinjau Tampilan
            </div>
            <div className="text-sm font-normal whitespace-pre-wrap break-words text-foreground">
              <MathRenderer text={value} />
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex-1 min-w-0 space-y-1">
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.preventDefault();
        }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={className}
      />
      {showPreview && (
        <div className="rounded-lg border border-border/70 bg-muted/30 px-2.5 py-1 text-xs font-normal whitespace-pre-wrap break-words text-foreground">
          <MathRenderer text={value} />
        </div>
      )}
    </div>
  );
}
