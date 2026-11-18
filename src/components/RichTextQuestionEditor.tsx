import React, { useRef, useState, useId } from "react";
import { MathRenderer } from "@/components/MathRenderer";
import { VisualEquationBuilderModal } from "@/components/VisualEquationBuilderModal";

interface RichTextQuestionEditorProps {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
  rows?: number;
  label?: string;
}

export function RichTextQuestionEditor({
  value,
  onChange,
  placeholder = "Ketik teks soal, narasi, atau gunakan tombol bantuan di atas...",
  className = "",
  rows = 4,
  label,
}: RichTextQuestionEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [activeTab, setActiveTab] = useState<"math" | "arabic" | "format" | "preview">("math");
  const [direction, setDirection] = useState<"ltr" | "rtl">("ltr");
  const [isEquationModalOpen, setIsEquationModalOpen] = useState(false);
  const textareaId = useId();

  // Fungsi menyisipkan teks atau template di posisi kursor
  const insertText = (before: string, after: string = "", defaultText: string = "") => {
    const el = textareaRef.current;
    if (!el) {
      onChange(value + before + defaultText + after);
      return;
    }

    const start = el.selectionStart;
    const end = el.selectionEnd;
    const currentVal = el.value;
    const selected = currentVal.substring(start, end) || defaultText;

    const replacement = before + selected + after;
    const newVal = currentVal.substring(0, start) + replacement + currentVal.substring(end);
    onChange(newVal);

    setTimeout(() => {
      el.focus();
      const cursorTarget = start + before.length + selected.length;
      el.setSelectionRange(cursorTarget, cursorTarget);
    }, 10);
  };

  // Preset Template Rumus Matematika (Equation)
  const mathTemplates = [
    { label: "Pecahan a/b", template: "$\\frac{a}{b}$", tooltip: "Pecahan biasa" },
    { label: "Pangkat x²", template: "$x^{2}$", tooltip: "Pangkat / Eksponen" },
    { label: "Indeks x₁", template: "$x_{1}$", tooltip: "Subskrip / Indeks bawah" },
    { label: "Akar √x", template: "$\\sqrt{x}$", tooltip: "Akar kuadrat" },
    { label: "Akar n ⁿ√x", template: "$\\sqrt[3]{x}$", tooltip: "Akar pangkat n" },
    { label: "Rumus ABC", template: "$\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$", tooltip: "Rumus Kuadratik ABC" },
    { label: "Pecahan Bertingkat", template: "$\\frac{(2a^3b^{-2})^2}{4a^{-1}b^3}$", tooltip: "Pecahan eksponen bertingkat" },
    { label: "Sigma ∑", template: "$\\sum_{i=1}^{n} x_i$", tooltip: "Notasi Sigma Penjumlahan" },
    { label: "Integral ∫", template: "$\\int_{a}^{b} f(x) \\, dx$", tooltip: "Integral tentu" },
    { label: "Derajat °", template: "$90^{\\circ}$", tooltip: "Simbol Derajat Sudut / Suhu" },
    { label: "Persen %", template: "$50\\%$", tooltip: "Simbol Persen" },
    { label: "Simbol × ÷ ± ≤ ≥", template: "$\\times$ $\\div$ $\\pm$ $\\le$ $\\ge$ $\\neq$", tooltip: "Operator Perbandingan & Hitung" },
  ];

  // Preset Karakter & Harakat Bahasa Arab Lengkap
  const arabicTemplates = [
    { label: "Fathah ( َ )", char: "\u064E", tooltip: "Tanda Harakat Fathah" },
    { label: "Kasrah ( ِ )", char: "\u0650", tooltip: "Tanda Harakat Kasrah" },
    { label: "Dhammah ( ُ )", char: "\u064F", tooltip: "Tanda Harakat Dhammah" },
    { label: "Sukun ( ْ )", char: "\u0652", tooltip: "Tanda Harakat Sukun" },
    { label: "Tasydid ( ّ )", char: "\u0651", tooltip: "Tanda Harakat Tasydid" },
    { label: "Tanwin Fathah ( ً )", char: "\u064B", tooltip: "Tanwin Fathah / Fathatain" },
    { label: "Tanwin Kasrah ( ٍ )", char: "\u064D", tooltip: "Tanwin Kasrah / Kasratain" },
    { label: "Tanwin Dhammah ( ٌ )", char: "\u064C", tooltip: "Tanwin Dhammah / Dhammatain" },
    { label: "Alif Khonjariah ( ٰ )", char: "\u0670", tooltip: "Alif Tegak Kecil" },
  ];

  const arabicPhrases = [
    { label: "أَهْلًا وَسَهْلًا", text: "أَهْلًا وَسَهْلًا" },
    { label: "صَبَاحُ الخَيْرِ", text: "صَبَاحُ الخَيْرِ" },
    { label: "صَبَاحُ النُّورِ", text: "صَبَاحُ النُّورِ" },
    { label: "شُكْرًا", text: "شُكْرًا" },
    { label: "عَفْوًا", text: "عَفْوًا" },
    { label: "كَيْفَ حَالُكَ؟", text: "كَيْفَ حَالُكَ؟" },
    { label: "إِلَى اللِّقَاءِ", text: "إِلَى اللِّقَاءِ" },
    { label: "مَعَ السَّلَامَةِ", text: "مَعَ السَّلَامَةِ" },
  ];

  const isArabicContent = /[\u0600-\u06FF]/.test(value || "");

  return (
    <div className="rounded-2xl border-2 border-border bg-card overflow-hidden shadow-sm transition focus-within:border-primary/70">
      {/* Header Toolbar Mirip Word */}
      <div className="border-b border-border bg-muted/40 p-2 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {label && (
            <label htmlFor={textareaId} className="text-xs font-bold text-foreground flex items-center gap-1.5 cursor-pointer">
              <span>{label}</span>
            </label>
          )}

          {/* Kategori Tab Toolbar */}
          <div className="flex items-center gap-1 bg-background/80 p-0.5 rounded-xl border border-border text-xs">
            <button
              type="button"
              onClick={() => setActiveTab("math")}
              className={`px-2.5 py-1 rounded-lg font-bold transition flex items-center gap-1 ${
                activeTab === "math"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>∑ Equation MTK</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("arabic")}
              className={`px-2.5 py-1 rounded-lg font-bold transition flex items-center gap-1 ${
                activeTab === "arabic"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>ع Bahasa Arab</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("format")}
              className={`px-2.5 py-1 rounded-lg font-bold transition flex items-center gap-1 ${
                activeTab === "format"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>Format Teks</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("preview")}
              className={`px-2.5 py-1 rounded-lg font-bold transition flex items-center gap-1 ${
                activeTab === "preview"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>👁 Pratinjau</span>
            </button>
          </div>

          {/* Tombol Arah RTL/LTR */}
          <div className="flex items-center gap-1 text-xs">
            <button
              type="button"
              onClick={() => setDirection("ltr")}
              title="Rata Kiri (LTR)"
              className={`px-2 py-1 rounded-lg border font-bold transition ${
                direction === "ltr" ? "bg-muted text-foreground border-border" : "border-transparent text-muted-foreground"
              }`}
            >
              LTR ➡
            </button>
            <button
              type="button"
              onClick={() => setDirection("rtl")}
              title="Rata Kanan Arab (RTL)"
              className={`px-2 py-1 rounded-lg border font-bold transition ${
                direction === "rtl" ? "bg-muted text-foreground border-border" : "border-transparent text-muted-foreground"
              }`}
            >
              ⬅ RTL
            </button>
          </div>
        </div>

        {/* Isi Toolbar Berdasarkan Tab Aktif */}
        {activeTab === "math" && (
          <div className="space-y-1.5 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsEquationModalOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold shadow-xs hover:opacity-90 transition flex items-center gap-1.5 active:scale-95"
              >
                <span>➕ Rancang Rumus Bebas (Word Equation)</span>
              </button>
              <span className="text-[11px] text-muted-foreground font-semibold">
                *Klik untuk memasukkan pecahan, pangkat, atau akar dengan angka bebas secara visual
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5 border-t border-border/40">
              <span className="text-[11px] font-bold text-muted-foreground mr-1">Sisip Simbol & Cepat:</span>
              {mathTemplates.map((t, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => insertText(t.template, "", "")}
                  title={t.tooltip}
                  className="px-2 py-0.5 rounded-lg border border-border bg-card hover:bg-primary/10 hover:border-primary/50 text-xs font-semibold text-foreground transition"
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTab === "arabic" && (
          <div className="space-y-1.5 pt-1">
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[11px] font-bold text-muted-foreground mr-1">Sisip Harakat:</span>
              {arabicTemplates.map((t, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => insertText(t.char, "", "")}
                  title={t.tooltip}
                  className="px-2 py-1 rounded-lg border border-border bg-card hover:bg-emerald-500/10 hover:border-emerald-500 text-sm font-arabic font-bold text-foreground transition"
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[11px] font-bold text-muted-foreground mr-1">Frasa Populer:</span>
              {arabicPhrases.map((p, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => insertText(p.text, " ", "")}
                  className="px-2 py-0.5 rounded-lg border border-border bg-card hover:bg-emerald-500/10 hover:border-emerald-500 text-xs font-arabic text-foreground transition"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTab === "format" && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => insertText("**", "**", "teks tebal")}
              title="Tebal (Bold)"
              className="px-2.5 py-1 rounded-lg border border-border bg-card hover:bg-muted text-xs font-bold"
            >
              <b>B</b> Tebal
            </button>
            <button
              type="button"
              onClick={() => insertText("*", "*", "teks miring")}
              title="Miring (Italic)"
              className="px-2.5 py-1 rounded-lg border border-border bg-card hover:bg-muted text-xs italic"
            >
              <i>I</i> Miring
            </button>
            <button
              type="button"
              onClick={() => insertText("__", "__", "garis bawah")}
              title="Garis Bawah (Underline)"
              className="px-2.5 py-1 rounded-lg border border-border bg-card hover:bg-muted text-xs underline"
            >
              <u>U</u> Garis Bawah
            </button>
            <button
              type="button"
              onClick={() => insertText("$", "$", "x^2")}
              title="Bungkus Formula Matematika ($...$)"
              className="px-2.5 py-1 rounded-lg border border-border bg-card hover:bg-muted text-xs font-bold text-primary"
            >
              $ Formula Matematika $
            </button>
          </div>
        )}
      </div>

      {/* Area Edit / Pratinjau */}
      {activeTab === "preview" ? (
        <div className="p-4 bg-muted/20 min-h-[120px] max-h-[300px] overflow-y-auto">
          <div className="text-[11px] font-bold text-muted-foreground mb-1 uppercase tracking-wider">
            Hasil Tampilan Visual yang Dilihat Siswa:
          </div>
          {value ? (
            <div className="p-3 bg-background rounded-xl border border-border text-foreground">
              <MathRenderer text={value} />
            </div>
          ) : (
            <div className="text-sm text-muted-foreground italic">Belum ada teks yang ditulis.</div>
          )}
        </div>
      ) : (
        <div className="relative">
          <textarea
            id={textareaId}
            ref={textareaRef}
            rows={rows}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            dir={direction === "rtl" || isArabicContent ? "rtl" : "ltr"}
            className={`w-full bg-background px-3.5 py-2.5 outline-none resize-y text-foreground text-sm placeholder:text-muted-foreground/60 ${
              isArabicContent ? "font-arabic leading-loose text-base" : ""
            } ${className}`}
          />
        </div>
      )}

      {/* Mini Preview Bar di Bagian Bawah */}
      {activeTab !== "preview" && value && (
        <div className="border-t border-border/60 bg-muted/30 px-3 py-1.5 flex items-center justify-between gap-2 text-xs">
          <span className="text-[11px] font-semibold text-muted-foreground shrink-0">Pratinjau Langsung:</span>
          <div className="truncate flex-1 text-foreground">
            <MathRenderer text={value} />
          </div>
          <button
            type="button"
            onClick={() => setActiveTab("preview")}
            className="text-[11px] text-primary font-bold hover:underline shrink-0"
          >
            Lihat Lengkap ↗
          </button>
        </div>
      )}

      {/* Modal Dialog Equation Builder Visual (MS Word Style) */}
      <VisualEquationBuilderModal
        isOpen={isEquationModalOpen}
        onClose={() => setIsEquationModalOpen(false)}
        onInsert={(latex) => insertText(latex, " ", "")}
      />
    </div>
  );
}

