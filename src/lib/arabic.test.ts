import { describe, expect, it } from "vitest";
import { hasArabic, splitArabic } from "./arabic";

describe("splitArabic", () => {
  it("keeps an Arabic phrase with spaces as one run", () => {
    expect(splitArabic("أهلاً وسهلاً")).toEqual([{ text: "أهلاً وسهلاً", arabic: true }]);
  });
  it("separates Arabic inside an Indonesian sentence", () => {
    expect(splitArabic("Jika ada yang mengucapkan (شُكْرًا), kita ucapkan")).toEqual([
      { text: "Jika ada yang mengucapkan (", arabic: false },
      { text: "شُكْرًا", arabic: true },
      { text: "), kita ucapkan", arabic: false },
    ]);
  });
  it("plain Indonesian text has no Arabic", () => {
    expect(hasArabic("Selamat pagi")).toBe(false);
    expect(splitArabic("Selamat pagi")).toEqual([{ text: "Selamat pagi", arabic: false }]);
  });
});
