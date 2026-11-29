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

  if (editing) {
    return multiline ? (
      <textarea
        ref={textareaRef}
        rows={rows}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          adjustTextareaHeight();
        }}
        onBlur={() => setEditing(false)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={`${className} overflow-hidden resize-none transition-[height] duration-75`}
        style={{ minHeight: `${rows * 1.5}rem` }}
      />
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
