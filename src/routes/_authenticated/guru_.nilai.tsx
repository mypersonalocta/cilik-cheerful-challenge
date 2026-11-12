import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { GRADES, ROOMS, SUBJECTS, finalScore } from "@/lib/exam";
import { TeacherGate } from "@/components/TeacherGate";
import { groupForExport, subjectName, type ExportRow } from "@/lib/export-nilai";

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export const Route = createFileRoute("/_authenticated/guru_/nilai")({
  head: () => ({
    meta: [
      { title: "Hasil Ujian — Ujian Ceria Cilik" },
      { name: "description", content: "Guru melihat nilai akhir hasil ujian murid." },
      { property: "og:title", content: "Hasil Ujian — Ujian Ceria Cilik" },
      { property: "og:description", content: "Daftar nilai hasil ujian murid." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NilaiRoute,
});

function NilaiRoute() {
  return <TeacherGate><NilaiPage /></TeacherGate>;
}

const chip = (on: boolean) => `rounded-xl border-2 px-2 py-2 text-sm font-semibold ${on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`;

type Essay = { question_id?: string; question: string; answer: string; score: number | null };

function NilaiPage() {
  const qc = useQueryClient();
  const [grade, setGrade] = useState<number | null>(null);
  const [room, setRoom] = useState<string | null>(null);
  const [subject, setSubject] = useState<string | null>(null);
  const { data = [], isLoading } = useQuery({
    queryKey: ["submissions", grade, room, subject],
    queryFn: async () => {
      let q = supabase.from("submissions").select("*").order("created_at", { ascending: false }).limit(200);
      if (grade) q = q.eq("grade", grade);
      if (room) q = q.eq("room", room);
      if (subject) q = q.eq("subject", subject);
      const { data, error } = await q;
      if (error) throw error;
      return data;
    },
  });
  const [exporting, setExporting] = useState(false);
  const [exportErr, setExportErr] = useState<string | null>(null);

  const exportExcel = async () => {
    setExporting(true);
    setExportErr(null);
    try {
      const rows: ExportRow[] = [];
      for (let from = 0; ; from += 1000) {
        let q = supabase.from("submissions")
          .select("student_name, student_no, grade, room, subject, mc_correct, mc_total, final_score, created_at")
          .order("created_at").range(from, from + 999);
        if (grade) q = q.eq("grade", grade);
        if (room) q = q.eq("room", room);
        if (subject) q = q.eq("subject", subject);
        const { data, error } = await q;
        if (error) throw error;
        rows.push(...data);
        if (data.length < 1000) break;
      }
      if (!rows.length) return setExportErr("Belum ada hasil ujian untuk diexport.");
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      for (const sheet of groupForExport(rows)) {
        const ws = wb.addWorksheet(sheet.name);
        ws.columns = [
          { header: "No", key: "n", width: 5 },
          { header: "Nama Murid", key: "name", width: 28 },
          { header: "No. Absen", key: "no", width: 10 },
          { header: "Kelas", key: "kelas", width: 8 },
          { header: "Mata Pelajaran", key: "mapel", width: 24 },
          { header: "Benar Penuh", key: "benar", width: 12 },
          { header: "Jumlah Soal", key: "total", width: 12 },
          { header: "Nilai Akhir", key: "nilai", width: 11 },
          { header: "Tanggal", key: "tgl", width: 20 },
        ];
        sheet.rows.forEach((r, i) => ws.addRow({
          n: i + 1, name: r.student_name, no: r.student_no, kelas: `${r.grade}${r.room ?? ""}`,
          mapel: subjectName(r.subject), benar: r.mc_correct, total: r.mc_total, nilai: r.final_score ?? "",
          tgl: new Date(r.created_at).toLocaleString("id-ID"),
        }));
        const head = ws.getRow(1);
        head.font = { bold: true, color: { argb: "FFFFFFFF" } };
        head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF15803D" } };
        ws.views = [{ state: "frozen", ySplit: 1 }];
      }
      const buf = await wb.xlsx.writeBuffer();
      const label = [grade ? `kelas-${grade}${room ?? ""}` : room ? `ruang-${room}` : "semua-kelas", subject ?? ""].filter(Boolean).join("-");
      downloadBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `nilai-${label}.xlsx`);
    } catch (e) {
      console.error(e);
      setExportErr("Gagal membuat file Excel. Coba lagi.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <main className="mx-auto max-w-3xl space-y-5 px-4 py-6">
      <div>
        <Link to="/guru" className="text-sm font-semibold text-primary">← Kelola soal</Link>
        <h1 className="text-3xl font-bold">Hasil Ujian</h1>
        <p className="text-sm text-muted-foreground">Nilai dihitung otomatis. Soal PG kompleks (MCMA) diberi nilai sebagian.</p>
      </div>
      <section className="space-y-3 rounded-3xl border-2 border-border bg-card p-5 shadow-pop">
        <p className="font-semibold">Kelas</p>
        <div className="grid grid-cols-7 gap-2">
          <button onClick={() => setGrade(null)} className={chip(grade === null)}>Semua</button>
          {GRADES.map((k) => <button key={k} onClick={() => setGrade(k)} className={chip(grade === k)}>{k}</button>)}
        </div>
        <p className="font-semibold">Ruang</p>
        <div className="grid grid-cols-5 gap-2">
          <button onClick={() => setRoom(null)} className={chip(room === null)}>Semua</button>
          {ROOMS.map((r) => <button key={r} onClick={() => setRoom(r)} className={chip(room === r)}>{grade ?? ""}{r}</button>)}
        </div>
        <p className="font-semibold">Mata pelajaran</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <button onClick={() => setSubject(null)} className={chip(subject === null)}>Semua</button>
          {SUBJECTS.map((s) => <button key={s.id} onClick={() => setSubject(s.id)} className={chip(subject === s.id)}>{s.name}</button>)}
        </div>
        {!isLoading && <p className="text-sm text-muted-foreground">{data.length} hasil ujian</p>}
        <button disabled={exporting} onClick={exportExcel} className="w-full rounded-2xl bg-primary px-6 py-3 font-bold text-primary-foreground shadow-pop disabled:opacity-50">
          {exporting ? "Menyiapkan file…" : "Export ke Excel"}
        </button>
        <p className="text-xs text-muted-foreground">Satu sheet per kelas, nama murid urut A–Z. Mengikuti pilihan Kelas, Ruang, dan Mapel di atas.</p>
        {exportErr && <p className="text-sm font-semibold text-destructive">{exportErr}</p>}
      </section>
      {isLoading ? <p className="text-muted-foreground">Memuat…</p> : data.length === 0 ? (
        <p className="rounded-2xl bg-muted p-4 text-muted-foreground">Belum ada hasil ujian di sini.</p>
      ) : data.map((s) => <SubmissionCard key={s.id} s={s} onSaved={() => qc.invalidateQueries({ queryKey: ["submissions"] })} />)}
    </main>
  );
}

function SubmissionCard({ s, onSaved }: { s: { id: string; student_name: string; student_no: string; grade: number; room: string | null; subject: string; mc_correct: number; mc_total: number; essays: unknown; final_score: number | null; created_at: string }; onSaved: () => void }) {
  const essays = (Array.isArray(s.essays) ? s.essays : []) as Essay[];
  const [scores, setScores] = useState<string[]>(essays.map((e) => (e.score == null ? "" : String(e.score))));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    const nums = scores.map((v) => Number(v));
    if (scores.some((v) => v === "") || nums.some((n) => !Number.isFinite(n) || n < 0 || n > 100)) return setErr("Isi nilai 0–100 untuk setiap esai.");
    setBusy(true);
    const { error } = await supabase.from("submissions").update({
      essays: essays.map((e, i) => ({ ...e, score: nums[i] })),
      final_score: finalScore(s.mc_correct, s.mc_total, nums),
      graded_at: new Date().toISOString(),
    }).eq("id", s.id);
    setBusy(false);
    if (error) return setErr("Gagal menyimpan nilai.");
    onSaved();
  };

  return (
    <div className="space-y-3 rounded-3xl border-2 border-border bg-card p-5 shadow-pop">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <p className="truncate text-lg font-bold">{s.student_name}</p>
          <p className="text-sm text-muted-foreground">No. {s.student_no} · Kelas {s.grade}{s.room ?? ""} · {SUBJECTS.find((x) => x.id === s.subject)?.name ?? s.subject}</p>
          <p className="text-xs text-muted-foreground">{new Date(s.created_at).toLocaleString("id-ID")}</p>
        </div>
        <div className="shrink-0 rounded-2xl bg-secondary px-3 py-2 text-center text-secondary-foreground">
          <p className="text-xs">Nilai akhir</p>
          <p className="text-2xl font-bold">{s.final_score ?? "—"}</p>
        </div>
      </div>
      <p className="text-sm font-semibold">Benar penuh {s.mc_correct} dari {s.mc_total} soal</p>
      {essays.map((e, i) => (
        <div key={i} className="space-y-2 rounded-2xl bg-muted p-3">
          <p className="font-semibold">Esai {i + 1}. {e.question}</p>
          <p className="whitespace-pre-wrap rounded-xl bg-card p-3 text-sm">{e.answer || <span className="text-muted-foreground">(tidak dijawab)</span>}</p>
          <label className="flex items-center gap-2 text-sm font-semibold">Nilai (0–100)
            <input inputMode="numeric" value={scores[i]} onChange={(ev) => setScores(scores.map((v, j) => (j === i ? ev.target.value : v)))}
              className="w-20 rounded-xl border-2 border-input bg-background px-3 py-2 outline-none focus:border-ring" />
          </label>
        </div>
      ))}
      {err && <p className="text-sm font-semibold text-destructive">{err}</p>}
      {essays.length > 0 && (
        <button disabled={busy} onClick={save} className="w-full rounded-2xl bg-accent px-6 py-3 font-bold text-accent-foreground shadow-pop disabled:opacity-50">
          {s.final_score == null ? "Simpan nilai" : "Perbarui nilai"}
        </button>
      )}
    </div>
  );
}
