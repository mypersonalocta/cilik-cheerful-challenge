import { describe, expect, it } from "vitest";
import { groupForExport, type ExportRow } from "./export-nilai";

const row = (student_name: string, grade: number, room: string | null, subject = "bindo"): ExportRow => ({
  student_name, student_no: "1", grade, room, subject, mc_correct: 1, mc_total: 1, final_score: 100, created_at: "2026-11-10T00:00:00Z",
});

describe("groupForExport", () => {
  it("makes one sheet per class, ordered by grade then room", () => {
    const sheets = groupForExport([row("A", 4, "B"), row("B", 1, "A"), row("C", 4, "A")]);
    expect(sheets.map((s) => s.name)).toEqual(["Kelas 1A", "Kelas 4A", "Kelas 4B"]);
  });

  it("sorts students A–Z inside a sheet, ignoring letter case", () => {
    const sheets = groupForExport([row("zahra", 4, "A"), row("Budi", 4, "A"), row("aisyah", 4, "A")]);
    expect(sheets[0]?.rows.map((r) => r.student_name)).toEqual(["aisyah", "Budi", "zahra"]);
  });
});
