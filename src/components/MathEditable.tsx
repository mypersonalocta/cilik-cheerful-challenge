import { useEffect, useRef, useState } from "react";
import { MathRenderer } from "@/components/MathRenderer";

/**
 * Field teks yang langsung menampilkan rumus matematika (KaTeX).
 * Klik untuk mengedit teks mentah, klik di luar untuk kembali ke tampilan rumus.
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
  const ref = useRef<HTMLTextAreaElement & HTMLInputElement>(null);

  useEffect(() => {
    if (editing) ref.current?.focus();
  }, [editing]);

  if (editing) {
    return multiline ? (
      <textarea
        ref={ref}
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => setEditing(false)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={className}
      />
    ) : (
      <input
        ref={ref}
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

