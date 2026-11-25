import { useEffect, useRef, useState, useLayoutEffect } from "react";
import { MathRenderer } from "@/components/MathRenderer";

/**
 * Field teks yang langsung menampilkan rumus matematika (KaTeX).
 * Klik untuk mengedit teks mentah, klik di luar untuk kembali ke tampilan rumus.
 * Saat diedit, tinggi textarea otomatis menyesuaikan isi teks (auto-expanding)
 * agar teks panjang tidak tertutup atau terpotong.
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
  const [editing, setEditing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-resize textarea agar tingginya pas dengan konten teks
  const adjustTextareaHeight = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(el.scrollHeight, rows * 24)}px`;
  };

  useLayoutEffect(() => {
    if (editing && multiline) {
      adjustTextareaHeight();
    }
  }, [editing, multiline, value]);

  useEffect(() => {
    if (editing) {
      if (multiline) {
        textareaRef.current?.focus();
        adjustTextareaHeight();
      } else {
        inputRef.current?.focus();
      }
    }
  }, [editing, multiline]);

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

  if (editing) {
    return multiline ? (
      <div className="space-y-1">
        <div className="flex items-center gap-1 text-[11px]">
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
          <span className="text-[10px] text-muted-foreground ml-1">
            Blok kata lalu klik B/I/U untuk menyorot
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
          onBlur={() => setEditing(false)}
          placeholder={placeholder}
          aria-label={ariaLabel}
          className={`${className} overflow-hidden resize-none transition-[height] duration-75`}
          style={{ minHeight: `${rows * 1.5}rem` }}
        />
      </div>
    ) : (
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => e.key === "Enter" && setEditing(false)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={className}
      />
    );
  }

  return (
    <div
      role="textbox"
      tabIndex={0}
      aria-label={ariaLabel}
      title="Klik untuk mengedit"
      onClick={() => setEditing(true)}
      onFocus={() => setEditing(true)}
      className={`${className} cursor-text whitespace-pre-wrap break-words ${multiline ? "min-h-[3.5rem]" : "min-h-[2.75rem]"}`}
    >
      {value ? (
        <MathRenderer text={value} />
      ) : (
        <span className="text-muted-foreground">{placeholder || "Klik untuk mengisi..."}</span>
      )}
    </div>
  );
}
