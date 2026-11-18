import { describe, expect, it } from "vitest";
import { splitMath } from "./math";

describe("splitMath", () => {
  it("separates $...$ formulas from text", () => {
    expect(splitMath("Hasil $\\frac{2}{5}$ adalah")).toEqual([
      { text: "Hasil ", math: false }, { text: "\\frac{2}{5}", math: true }, { text: " adalah", math: false },
    ]);
  });
  it("keeps a lone $ as text", () => {
    expect(splitMath("Harga $5")).toEqual([{ text: "Harga $5", math: false }]);
  });
});
