import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { showSuccess, showError, showWarning } from "@/lib/swal";

export const Route = createFileRoute("/_authenticated/guru_/nilai")({
  beforeLoad: async ({ context }: any) => {
    // Pegawai / Pengawas tidak boleh mengakses rekap nilai guru
    if (context.role === "pegawai") {
      throw redirect({ to: "/pengawas" });
    }
  },
  head: () => ({
    meta: [
      { title: "Rekap Nilai Siswa — Portal Guru" },
      { name: "description", content: "Penilaian esai murid, rekap nilai ujian per kelas dan export ke Excel / CSV." },
    ],
  }),
  component: NilaiPage,
});

const chip = (on: boolean) =>
  `rounded-xl border-2 px-3 py-2 text-sm font-semibold transition ${
    on ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-card hover:border-primary"
  }`;

function NilaiPage() {
  const { user } = Route.useRouteContext() as { user: any };
  const qc = useQueryClient();

  // 1. Ambil daftar kelas untuk dropdown filter
  const { data: allClasses = [] } = useQuery({
    queryKey: ["classes"],
    queryFn: async () => {
      const { data } = await supabase.from("classes").select("*").order("grade").order("section");
      return data || [];
    },
  });

  // Filter kelas khusus guru ini jika ada pemetaan
  const assignedClasses = allClasses.filter((c) => c.homeroom_teacher_id === user?.id);
  const classes = assignedClasses.length > 0 ? assignedClasses : allClasses;

  // Filter Kelas & Status
  const [selectedClassId, setSelectedClassId] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<"belum" | "semua">("semua");

  // 2. Ambil data sesi ujian / nilai siswa
  const { data: sessions = [], isLoading } = useQuery({
    queryKey: ["submissions-guru", selectedClassId, filterStatus, assignedClasses.length],
    queryFn: async () => {
      let q = supabase
        .from("exam_sessions")
        .select(`
          id, student_id, schedule_id, status, mc_correct, mc_total, essay_scores, final_score, graded_at, finished_at, answers, question_ids,
          students (id, nis, name, class_id, classes (id, name, grade)),
          exam_schedules (id, subject_id, subjects (id, name), class_id)
        `)
        .eq("status", "finished")
        .order("finished_at", { ascending: false });

      if (filterStatus === "belum") {
        q = q.is("final_score", null);
      }

      const { data, error } = await q;
      if (error) throw error;
      let res = data || [];

      // Jika guru memiliki kelas binaan, batasi hanya murid di kelasnya
      if (assignedClasses.length > 0) {
        const allowedClassIds = new Set(assignedClasses.map((c) => c.id));
        res = res.filter((s: any) => allowedClassIds.has(s.students?.class_id));
      }

      // Filter lokal berdasarkan class_id jika dropdown dipilih spesifik
      if (selectedClassId !== "all") {
        res = res.filter((s: any) => s.students?.class_id === selectedClassId);
      }
      return res;
    },
  });

  // 3. Export Data ke Format Excel (.xls / CSV)
  const handleExportExcel = () => {
    if (sessions.length === 0) {
      showWarning("Data Kosong", "Tidak ada data riwayat ujian untuk diekspor.");
      return;
    }

    const headers = [
      "No",
      "NIS",
      "Nama Siswa",
      "Kelas",
      "Mata Pelajaran",
      "Benar PG",
      "Total PG",
      "Skor PG (%)",
      "Nilai Akhir",
      "Status Penilaian",
      "Waktu Selesai",
    ];

    const rows = sessions.map((s: any, idx: number) => {
      const student = s.students;
      const sched = s.exam_schedules;
      const mcPercent = s.mc_total ? Math.round((s.mc_correct / s.mc_total) * 100) : 0;
      const statusPenilaian = s.final_score != null ? "Selesai Dinilai" : "Menunggu Penilaian Esai";
      const waktu = s.finished_at ? new Date(s.finished_at).toLocaleString("id-ID") : "-";

      return [
        idx + 1,
        `"${student?.nis || ""}"`,
        `"${student?.name || ""}"`,
        `"${student?.classes?.name || ""}"`,
        `"${sched?.subjects?.name || sched?.subject_id || ""}"`,
        s.mc_correct ?? 0,
        s.mc_total ?? 0,
        mcPercent,
        s.final_score ?? "Belum ada",
        `"${statusPenilaian}"`,
        `"${waktu}"`,
      ].join(",");
    });

    // Tambahkan UTF-8 BOM agar Excel membaca karakter khusus dengan benar
    const csvContent = "\uFEFF" + [headers.join(","), ...rows].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    const classNameText = classes.find((c) => c.id === selectedClassId)?.name || "Semua_Kelas";
    link.setAttribute("href", url);
    link.setAttribute("download", `Rekap_Nilai_Ujian_${classNameText}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <Link to="/guru" className="text-sm font-semibold text-primary hover:underline">
            ← Kembali ke Kelola Soal
          </Link>
          <h1 className="text-2xl md:text-3xl font-bold mt-1">Rekap Nilai Siswa</h1>
          <p className="text-xs text-muted-foreground">Periksa jawaban esai murid dan export rekap nilai ujian.</p>
        </div>
        <button
          onClick={handleExportExcel}
          className="rounded-xl bg-emerald-600 px-4 py-2.5 font-bold text-white shadow-sm hover:bg-emerald-700 transition"
        >
          Export Excel (.csv)
        </button>
      </div>

      {/* Filter Kelas & Status */}
      <section className="space-y-3 rounded-3xl border-2 border-border bg-card p-5 shadow-pop">
        <h2 className="font-bold text-sm text-muted-foreground">Filter Berdasarkan Kelas:</h2>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setSelectedClassId("all")} className={chip(selectedClassId === "all")}>
            Semua Kelas
          </button>
          {classes.map((c) => (
            <button key={c.id} onClick={() => setSelectedClassId(c.id)} className={chip(selectedClassId === c.id)}>
              {c.name}
            </button>
          ))}
        </div>

        <h2 className="font-bold text-sm text-muted-foreground pt-2">Status Nilai:</h2>
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => setFilterStatus("semua")} className={chip(filterStatus === "semua")}>
            Semua Siswa Selesai
          </button>
          <button onClick={() => setFilterStatus("belum")} className={chip(filterStatus === "belum")}>
            Perlu Dinilai (Ada Esai)
          </button>
        </div>
      </section>

      {/* List Hasil Ujian & Penilaian */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold">Daftar Hasil Ujian ({sessions.length})</h2>
          <span className="text-xs text-muted-foreground">Klik simpan nilai untuk memperbarui nilai akhir</span>
        </div>

        {isLoading ? (
          <p className="text-muted-foreground">Memuat data nilai…</p>
        ) : sessions.length === 0 ? (
          <div className="rounded-2xl bg-muted p-6 text-center text-muted-foreground">
            Belum ada hasil ujian yang sesuai dengan filter yang dipilih.
          </div>
        ) : (
          sessions.map((sess: any) => (
            <SubmissionCard
              key={sess.id}
              session={sess}
              onSaved={() => qc.invalidateQueries({ queryKey: ["submissions-guru"] })}
            />
          ))
        )}
      </section>
    </main>
  );
}

function SubmissionCard({ session, onSaved }: { session: any; onSaved: () => void }) {
  const student = session.students;
  const sched = session.exam_schedules;
  const essayScores = (session.essay_scores as Record<string, number | null>) || {};

  // Ambil daftar ID soal esai
  const essayQuestionIds = Object.keys(essayScores);
  const hasEssay = essayQuestionIds.length > 0;

  // Query teks soal dan jawaban siswa untuk soal esai
  const { data: essayQuestions = [] } = useQuery({
    queryKey: ["essay-questions-detail", session.id],
    enabled: hasEssay,
    queryFn: async () => {
      if (essayQuestionIds.length === 0) return [];
      const { data } = await supabase
        .from("questions")
        .select("id, question, image_url")
        .in("id", essayQuestionIds);
      return data || [];
    },
  });

  // Form input nilai esai per nomor soal esai
  const [scores, setScores] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const [k, v] of Object.entries(essayScores)) {
      initial[k] = v != null ? String(v) : "";
    }
    return initial;
  });

  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Simpan nilai esai dan hitung rata-rata nilai akhir
  const handleSaveGrade = async () => {
    setErr(null);
    const numericScores: Record<string, number> = {};

    for (const [qid, val] of Object.entries(scores)) {
      if (val === "" || val == null) {
        return setErr("Semua soal esai wajib dinilai (antara 0 hingga 100).");
      }
      const n = Number(val);
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        return setErr("Nilai esai harus berupa angka antara 0 hingga 100.");
      }
      numericScores[qid] = n;
    }

    setSaving(true);
    try {
      const { error } = await supabase.rpc("grade_session", {
        p_session: session.id,
        p_scores: numericScores,
      });
      if (error) throw error;
      showSuccess("Nilai Disimpan", "Nilai esai berhasil disimpan dan nilai akhir telah otomatis diperbarui!");
      onSaved();
    } catch (e: any) {
      setErr(`Gagal menyimpan nilai: ${e.message}`);
      showError("Gagal Menyimpan Nilai", e.message);
    } finally {
      setSaving(false);
    }
  };

  const studentAnswers = (session.answers as Record<string, any>) || {};

  return (
    <div className="rounded-3xl border-2 border-border bg-card p-5 shadow-pop space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
        <div>
          <p className="text-lg font-bold">{student?.name || "Nama Siswa"}</p>
          <p className="text-xs text-muted-foreground">
            NIS: <b>{student?.nis}</b> · Kelas: <b>{student?.classes?.name}</b> · Mapel:{" "}
            <b>{sched?.subjects?.name || sched?.subject_id}</b>
          </p>
          {session.finished_at && (
            <p className="text-[11px] text-muted-foreground">
              Diselesaikan: {new Date(session.finished_at).toLocaleString("id-ID")}
            </p>
          )}
        </div>
        <div className="rounded-2xl bg-secondary px-4 py-2 text-center text-secondary-foreground">
          <p className="text-xs font-semibold">Nilai Akhir</p>
          <p className="text-3xl font-extrabold">{session.final_score != null ? session.final_score : "—"}</p>
          {session.final_score == null && hasEssay && (
            <span className="text-[10px] text-amber-600 font-bold block">Menunggu Nilai Esai</span>
          )}
        </div>
      </div>

      <div className="text-sm font-semibold text-muted-foreground">
        Pilihan Ganda: Benar <b>{session.mc_correct ?? 0}</b> dari <b>{session.mc_total ?? 0}</b> soal (
        {session.mc_total ? Math.round(((session.mc_correct ?? 0) / session.mc_total) * 100) : 0}%)
      </div>

      {/* Bagian Input Nilai Esai Murid */}
      {hasEssay && (
        <div className="space-y-3 pt-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold">Penilaian Esai Murid ({essayQuestionIds.length} Soal):</p>
            <span className="text-xs text-muted-foreground">Beri nilai 0 - 100 untuk tiap jawaban</span>
          </div>

          {essayQuestionIds.map((qid, idx) => {
            const qObj = essayQuestions.find((q: any) => q.id === qid);
            const studentAnswerText = studentAnswers[qid];

            return (
              <div key={qid} className="rounded-2xl border bg-muted/40 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2 border-b pb-2">
                  <span className="text-xs font-bold text-primary">Soal Esai #{idx + 1}</span>
                  <label className="flex items-center gap-2 text-xs font-semibold">
                    Nilai (0–100):
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={scores[qid] ?? ""}
                      onChange={(e) => setScores({ ...scores, [qid]: e.target.value })}
                      placeholder="0-100"
                      className="w-20 rounded-xl border-2 border-input bg-background px-3 py-1.5 text-center font-bold text-sm outline-none focus:border-ring"
                    />
                  </label>
                </div>

                {qObj && (
                  <p className="text-xs font-medium text-foreground">
                    <b>Pertanyaan:</b> {qObj.question}
                  </p>
                )}

                {qObj?.image_url && (
                  <div className="overflow-hidden rounded-xl border border-border bg-card p-2 flex justify-center max-h-48 my-1">
                    <img src={qObj.image_url} alt="Gambar Soal" className="max-h-48 w-auto object-contain rounded-lg" />
                  </div>
                )}

                <div className="rounded-xl bg-background p-3 text-xs border border-border">
                  <span className="text-[11px] text-muted-foreground block font-bold mb-1">Jawaban Siswa:</span>
                  <p className="font-sans whitespace-pre-wrap text-foreground">
                    {studentAnswerText || <i className="text-muted-foreground">Siswa tidak menjawab</i>}
                  </p>
                </div>
              </div>
            );
          })}

          {err && <p className="text-xs font-semibold text-destructive">{err}</p>}

          <button
            onClick={handleSaveGrade}
            disabled={saving}
            className="w-full rounded-2xl bg-primary px-4 py-2.5 font-bold text-primary-foreground shadow-pop disabled:opacity-50 text-sm hover:bg-primary/90 transition"
          >
            {saving ? "Menyimpan Nilai…" : "Simpan & Hitung Ulang Nilai Akhir"}
          </button>
        </div>
      )}
    </div>
  );
}
