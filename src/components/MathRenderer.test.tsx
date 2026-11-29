import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { MathRenderer } from "@/components/MathRenderer";

describe("MathRenderer", () => {
  it("merender pecahan angka dan aljabar sebagai KaTeX", () => {
    for (const expr of ["3/4", "3/2a", "2x/5", "3a/2b", "1/x", "x/2", "(3/2a)", "(x+1/x-1)"]) {
      const { container } = render(<MathRenderer text={`Nilai dari ${expr} adalah`} />);
      expect(container.querySelector(".katex"), `Expected KaTeX for "${expr}"`).not.toBeNull();
      expect(container.querySelector(".mfrac"), `Expected fraction (.mfrac) for "${expr}"`).not.toBeNull();
    }
  });

  it("tidak mengubah teks 'atau', satuan, dan tanggal menjadi pecahan KaTeX", () => {
    const plainCases = [
      "Pilih Benar/Salah pada pernyataan berikut",
      "Kategori (Benar/Salah)",
      "Jawab (Ya/Tidak)",
      "Bapak dan/atau ibu guru",
      "Kecepatan mobil 60 km/jam",
      "Percepatan 10 m/s",
      "Hari kemerdekaan 17/08/1945",
    ];
    for (const text of plainCases) {
      const { container } = render(<MathRenderer text={text} />);
      expect(container.querySelector(".katex"), `Should NOT render KaTeX for "${text}"`).toBeNull();
      expect(container.textContent).toContain(text);
    }
  });

  it("merender LaTeX eksplisit dengan benar", () => {
    const { container } = render(<MathRenderer text={"Hitung $\\frac{3}{2a}$ dan \\sqrt{16}"} />);
    expect(container.querySelectorAll(".katex").length).toBeGreaterThanOrEqual(2);
    expect(container.querySelector(".mfrac")).not.toBeNull();
  });

  it("merender format teks bold, italic, dan underline", () => {
    const { container } = render(
      <MathRenderer text="Kata **tebal**, *miring*, dan __garis bawah__" />
    );
    expect(container.querySelector("strong")?.textContent).toBe("tebal");
    expect(container.querySelector("em")?.textContent).toBe("miring");
    expect(container.querySelector("u")?.textContent).toBe("garis bawah");
  });
});

