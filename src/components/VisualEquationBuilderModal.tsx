import React, { useState } from "react";
import { MathRenderer } from "@/components/MathRenderer";

interface VisualEquationBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInsert: (latexFormula: string) => void;
}

export function VisualEquationBuilderModal({
  isOpen,
  onClose,
  onInsert,
}: VisualEquationBuilderModalProps) {
  // Mode builder: Struktur utama (Pecahan, Pangkat, Akar, Campuran, Custom)
  const [eqType, setEqType] = useState<"fraction" | "power" | "sqrt" | "frac_power" | "subscript" | "custom">("fraction");

  // State parameter rumus visual
  const [num, setNum] = useState("2");
  const [den, setDen] = useState("5");
  const [base, setBase] = useState("x");
  const [exp, setExp] = useState("2");
  const [sub, setSub] = useState("1");
  const [radDeg, setRadDeg] = useState("");
  const [radInside, setRadInside] = useState("16");
  const [customLatex, setCustomLatex] = useState("\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}");

  if (!isOpen) return null;

  // Hitung kode LaTeX secara reaktif berdasarkan input interaktif pengguna
  let generatedLatex = "";
  if (eqType === "fraction") {
    generatedLatex = `\\frac{${num || "a"}}{${den || "b"}}`;
  } else if (eqType === "power") {
    generatedLatex = `${base || "x"}^{${exp || "2"}}`;
  } else if (eqType === "subscript") {
    generatedLatex = `${base || "x"}_{${sub || "1"}}`;
  } else if (eqType === "sqrt") {
    generatedLatex = radDeg.trim() ? `\\sqrt[${radDeg}]{${radInside || "x"}}` : `\\sqrt{${radInside || "x"}}`;
  } else if (eqType === "frac_power") {
    generatedLatex = `\\frac{(${base || "x"}^{${exp || "2"}})}{${den || "y"}}`;
  } else if (eqType === "custom") {
    generatedLatex = customLatex;
  }

  const handleAppendSymbol = (sym: string) => {
    if (eqType === "custom") {
      setCustomLatex((prev) => prev + sym);
    } else if (eqType === "fraction") {
      setNum((prev) => prev + sym);
    } else if (eqType === "sqrt") {
      setRadInside((prev) => prev + sym);
    } else {
      setBase((prev) => prev + sym);
    }
  };

  const handleInsertToEditor = () => {
    const wrapped = `$${generatedLatex}$`;
    onInsert(wrapped);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in">
      <div className="w-full max-w-2xl rounded-3xl border-2 border-border bg-card p-6 shadow-2xl space-y-5">
        {/* Header Modal */}
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary text-primary-foreground font-bold text-lg">
              ∑
            </span>
            <div>
              <h3 className="text-lg font-bold text-foreground">Pembuat Rumus Matematika (Equation Builder)</h3>
              <p className="text-xs text-muted-foreground">Rancang rumus matematika dengan struktur bebas seperti di Microsoft Word.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-muted-foreground hover:bg-muted hover:text-foreground transition"
            title="Tutup"
          >
            ✕
          </button>
        </div>

        {/* Pemilihan Struktur Rumus Utama (Mirip Ribbon Tab Equation di MS Word) */}
        <div>
          <label className="text-xs font-bold text-foreground block mb-1.5">Pilih Struktur Rumus:</label>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            <button
              type="button"
              onClick={() => setEqType("fraction")}
              className={`p-2.5 rounded-2xl border-2 text-center transition flex flex-col items-center justify-center gap-1 ${
                eqType === "fraction" ? "border-primary bg-primary/10 font-bold text-primary shadow-xs" : "border-border hover:bg-muted"
              }`}
            >
              <span className="text-base font-serif">{"$\\frac{a}{b}$"}</span>
              <span className="text-[11px]">Pecahan</span>
            </button>

            <button
              type="button"
              onClick={() => setEqType("power")}
              className={`p-2.5 rounded-2xl border-2 text-center transition flex flex-col items-center justify-center gap-1 ${
                eqType === "power" ? "border-primary bg-primary/10 font-bold text-primary shadow-xs" : "border-border hover:bg-muted"
              }`}
            >
              <span className="text-base font-serif">{"$x^n$"}</span>
              <span className="text-[11px]">Pangkat</span>
            </button>

            <button
              type="button"
              onClick={() => setEqType("sqrt")}
              className={`p-2.5 rounded-2xl border-2 text-center transition flex flex-col items-center justify-center gap-1 ${
                eqType === "sqrt" ? "border-primary bg-primary/10 font-bold text-primary shadow-xs" : "border-border hover:bg-muted"
              }`}
            >
              <span className="text-base font-serif">{"$\\sqrt{x}$"}</span>
              <span className="text-[11px]">Akar</span>
            </button>

            <button
              type="button"
              onClick={() => setEqType("subscript")}
              className={`p-2.5 rounded-2xl border-2 text-center transition flex flex-col items-center justify-center gap-1 ${
                eqType === "subscript" ? "border-primary bg-primary/10 font-bold text-primary shadow-xs" : "border-border hover:bg-muted"
              }`}
            >
              <span className="text-base font-serif">{"$x_i$"}</span>
              <span className="text-[11px]">Indeks</span>
            </button>

            <button
              type="button"
              onClick={() => setEqType("frac_power")}
              className={`p-2.5 rounded-2xl border-2 text-center transition flex flex-col items-center justify-center gap-1 ${
                eqType === "frac_power" ? "border-primary bg-primary/10 font-bold text-primary shadow-xs" : "border-border hover:bg-muted"
              }`}
            >
              <span className="text-base font-serif">{"$\\frac{x^2}{y}$"}</span>
              <span className="text-[11px]">Campuran</span>
            </button>

            <button
              type="button"
              onClick={() => setEqType("custom")}
              className={`p-2.5 rounded-2xl border-2 text-center transition flex flex-col items-center justify-center gap-1 ${
                eqType === "custom" ? "border-primary bg-primary/10 font-bold text-primary shadow-xs" : "border-border hover:bg-muted"
              }`}
            >
              <span className="text-base font-serif">LaTeX</span>
              <span className="text-[11px]">Bebas / Rumus Luas</span>
            </button>
          </div>
        </div>

        {/* Panel Masukan Nilai Struktur (Input interaktif tanpa harus paham LaTeX) */}
        <div className="rounded-2xl border border-border bg-muted/20 p-4 space-y-3">
          <span className="text-xs font-bold text-foreground block">Atur Komponen Rumus:</span>

          {eqType === "fraction" && (
            <div className="flex flex-col items-center gap-2 max-w-xs mx-auto">
              <input
                type="text"
                value={num}
                onChange={(e) => setNum(e.target.value)}
                placeholder="Pembilang (Atas), cth: 2 atau 2a + 3"
                className="w-full text-center rounded-xl border-2 border-input bg-background p-2 font-semibold text-sm outline-none focus:border-primary"
              />
              <div className="w-full h-0.5 bg-foreground/60 rounded-full" />
              <input
                type="text"
                value={den}
                onChange={(e) => setDen(e.target.value)}
                placeholder="Penyebut (Bawah), cth: 5 atau 4a^2"
                className="w-full text-center rounded-xl border-2 border-input bg-background p-2 font-semibold text-sm outline-none focus:border-primary"
              />
            </div>
          )}

          {eqType === "power" && (
            <div className="flex items-center justify-center gap-2">
              <input
                type="text"
                value={base}
                onChange={(e) => setBase(e.target.value)}
                placeholder="Basis, cth: x atau (2a + b)"
                className="w-48 text-center rounded-xl border-2 border-input bg-background p-2 font-semibold text-sm outline-none focus:border-primary"
              />
              <span className="text-lg font-bold">^</span>
              <input
                type="text"
                value={exp}
                onChange={(e) => setExp(e.target.value)}
                placeholder="Pangkat, cth: 2 atau -3"
                className="w-28 text-center rounded-xl border-2 border-input bg-background p-2 font-semibold text-sm outline-none focus:border-primary"
              />
            </div>
          )}

          {eqType === "subscript" && (
            <div className="flex items-center justify-center gap-2">
              <input
                type="text"
                value={base}
                onChange={(e) => setBase(e.target.value)}
                placeholder="Variabel, cth: x"
                className="w-48 text-center rounded-xl border-2 border-input bg-background p-2 font-semibold text-sm outline-none focus:border-primary"
              />
              <span className="text-lg font-bold">_</span>
              <input
                type="text"
                value={sub}
                onChange={(e) => setSub(e.target.value)}
                placeholder="Indeks bawah, cth: 1 atau n+1"
                className="w-28 text-center rounded-xl border-2 border-input bg-background p-2 font-semibold text-sm outline-none focus:border-primary"
              />
            </div>
          )}

          {eqType === "sqrt" && (
            <div className="flex items-center justify-center gap-2">
              <input
                type="text"
                value={radDeg}
                onChange={(e) => setRadDeg(e.target.value)}
                placeholder="Derajat (opsional, cth: 3)"
                className="w-36 text-center rounded-xl border-2 border-input bg-background p-2 font-semibold text-sm outline-none focus:border-primary"
              />
              <span className="text-2xl font-serif">√</span>
              <input
                type="text"
                value={radInside}
                onChange={(e) => setRadInside(e.target.value)}
                placeholder="Angka / Persamaan di dalam akar, cth: b^2 - 4ac"
                className="w-64 text-center rounded-xl border-2 border-input bg-background p-2 font-semibold text-sm outline-none focus:border-primary"
              />
            </div>
          )}

          {eqType === "frac_power" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md mx-auto">
              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-muted-foreground">Pembilang (Basis & Pangkat):</span>
                <div className="flex gap-1">
                  <input
                    type="text"
                    value={base}
                    onChange={(e) => setBase(e.target.value)}
                    placeholder="Basis, cth: 2a^3b"
                    className="w-2/3 text-center rounded-xl border-2 border-input bg-background p-1.5 text-xs font-semibold outline-none focus:border-primary"
                  />
                  <input
                    type="text"
                    value={exp}
                    onChange={(e) => setExp(e.target.value)}
                    placeholder="Pkt, cth: 2"
                    className="w-1/3 text-center rounded-xl border-2 border-input bg-background p-1.5 text-xs font-semibold outline-none focus:border-primary"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-muted-foreground">Penyebut (Bawah):</span>
                <input
                  type="text"
                  value={den}
                  onChange={(e) => setDen(e.target.value)}
                  placeholder="Penyebut, cth: 4a^{-1}b^3"
                  className="w-full text-center rounded-xl border-2 border-input bg-background p-1.5 text-xs font-semibold outline-none focus:border-primary"
                />
              </div>
            </div>
          )}

          {eqType === "custom" && (
            <div className="space-y-2">
              <textarea
                rows={2}
                value={customLatex}
                onChange={(e) => setCustomLatex(e.target.value)}
                placeholder="Tuliskan persamaan bebas di sini, cth: \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}"
                className="w-full rounded-xl border-2 border-input bg-background p-2 font-mono text-xs outline-none focus:border-primary"
              />
              <div className="flex flex-wrap gap-1">
                <span className="text-[11px] font-bold text-muted-foreground mr-1">Sisip Simbol Cepat:</span>
                {["\\pm", "\\times", "\\div", "\\le", "\\ge", "\\neq", "\\approx", "\\pi", "\\alpha", "\\beta", "\\theta", "\\infty", "\\int", "\\sum"].map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => handleAppendSymbol(` ${sym} `)}
                    className="px-2 py-0.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-mono"
                  >
                    {sym}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Kotak Pratinjau Visual Hasil Rumus */}
        <div className="rounded-2xl border-2 border-emerald-500/30 bg-emerald-500/5 p-4 text-center space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 block">
            Hasil Visual Rumus yang Dihasilkan:
          </span>
          <div className="min-h-[50px] flex items-center justify-center text-xl text-foreground">
            <MathRenderer text={`$${generatedLatex}$`} />
          </div>
          <span className="text-[10px] font-mono text-muted-foreground block truncate">
            Kode: ${generatedLatex}$
          </span>
        </div>

        {/* Tombol Aksi */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-input px-4 py-2 text-xs font-bold hover:bg-muted transition"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleInsertToEditor}
            className="rounded-xl bg-primary px-5 py-2 text-xs font-bold text-primary-foreground shadow-sm hover:opacity-90 transition active:scale-95"
          >
            + Sisipkan Rumus ke Soal
          </button>
        </div>
      </div>
    </div>
  );
}

