import { SUBJECTS } from "@/lib/exam";

export type ExportRow = {
  student_name: string;
  student_no: string;
  grade: number;
  room: string | null;
  subject: string;
  mc_correct: number;
  mc_total: number;
  final_score: number | null;
  created_at: string;
};

export type ExportSheet = { name: string; rows: ExportRow[] };

const byName = (a: string, b: string) => a.trim().localeCompare(b.trim(), "id", { sensitivity: "base" });

/** Nama sheet per kelas: "Kelas 4A"; hasil lama tanpa ruang jadi "Kelas 4". */
export function sheetName(grade: number, room: string | null) {
  return `Kelas ${grade}${room ?? ""}`;
}

export function subjectName(id: string) {
  return SUBJECTS.find((s) => s.id === id)?.name ?? id;
}

/** Satu sheet per kelas (urut 1A, 1B, … 6D), murid di dalamnya urut nama A–Z, lalu mapel, lalu waktu. */
export function groupForExport(rows: ExportRow[]): ExportSheet[] {
  const groups = new Map<string, { grade: number; room: string; rows: ExportRow[] }>();
  for (const r of rows) {
    const name = sheetName(r.grade, r.room);
    if (!groups.has(name)) groups.set(name, { grade: r.grade, room: r.room ?? "", rows: [] });
    groups.get(name)!.rows.push(r);
  }
  return [...groups.entries()]
    .sort(([, a], [, b]) => a.grade - b.grade || a.room.localeCompare(b.room))
    .map(([name, g]) => ({
      name,
      rows: [...g.rows].sort(
        (a, b) =>
          byName(a.student_name, b.student_name) ||
          byName(subjectName(a.subject), subjectName(b.subject)) ||
          a.created_at.localeCompare(b.created_at),
      ),
    }));
}
