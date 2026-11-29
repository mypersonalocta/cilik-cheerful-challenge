import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { showSuccess, showError, showWarning, showDeleteConfirm } from "@/lib/swal";
import { getSessionQuestionsReviewFn, getSessionsScoreBreakdownsFn } from "@/lib/guru.functions";
import type { ScoreBreakdown } from "@/lib/score-breakdown";
import { formatIdDateTime } from "@/lib/date-format";
import { generateStudentReportHtml, printPdfDocument } from "@/lib/pdf-export";
import { MathRenderer } from "@/components/MathRenderer";
import { AppLoader } from "@/components/AppLoader";

export const Route = createFileRoute("/_authenticated/guru_/nilai")({
  beforeLoad: async ({ context }: any) => {
    // Hanya Guru Pengampu dan Administrator yang boleh melihat riwayat & rekap ujian siswa (bukan Pengawas murni)
    if (context.role !== "guru" && context.role !== "admin") {
      if (context.role === "pegawai" || Boolean(context.profile?.is_proctor)) {
        throw redirect({ to: "/pengawas" });
      }
      throw redirect({ to: "/auth" });
    }
  },
  head: () => ({
    meta: [
      { title: "Riwayat & Rekap Ujian Siswa" },
      { name: "description", content: "Penilaian esai murid, rekap nilai ujian per kelas, review pekerjaan siswa, dan export ke Excel / PDF." },
    ],
  }),
  component: NilaiPage,
});

const chip = (on: boolean) =>
  `rounded-xl border-2 px-3 py-2 text-sm font-semibold transition ${on ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-card hover:border-primary"
  }`;

function NilaiPage() {
  const { user, profile, role } = Route.useRouteContext() as { user: any; profile: any; role?: string };
  const isAdmin = role === "admin" || profile?.role === "admin";
  const qc = useQueryClient();

  // 1. Ambil daftar kelas & mata pelajaran untuk dropdown filter
  const { data: allClasses = [] } = useQuery<any[]>({
    queryKey: ["classes"],
    queryFn: async () => {
      const { data } = await supabase.from("classes").select("*").order("grade").order("section");
      return data || [];
    },
  });

  const { data: allSubjects = [] } = useQuery<any[]>({
    queryKey: ["subjects"],
    queryFn: async () => {
      const { data } = await supabase.from("subjects").select("*").order("sort_order");
      return data || [];
    },
  });

  // Query penugasan ketat (class_id, subject_id) untuk guru ini (satu-satunya sumber kebenaran akses guru)
  const { data: teacherAssignments = [], isLoading: loadingAssignments } = useQuery<any[]>({
    queryKey: ["guru-teacher-assignments", user?.id],
    enabled: !isAdmin && !!user?.id,
    queryFn: async () => {
      const { data, error } = await (supabase.from("teacher_assignments") as any)
        .select("class_id, subject_id")
        .eq("teacher_id", user?.id);
      if (error) {
        console.warn("Gagal load teacher_assignments:", error);
        return [];
      }
      return data || [];
    },
  });

  // Pengaturan Global Aplikasi (Cek apakah soal esai diaktifkan atau dinonaktifkan)
  const { data: appSettings = {} } = useQuery({
    queryKey: ["app_settings"],
    queryFn: async () => {
      const { data, error } = await supabase.from("app_settings").select("*");
      if (error) {
        console.warn("app_settings query error:", error);
        return { essay_enabled: true };
      }
      const map: Record<string, any> = {};
      (data || []).forEach((row: any) => {
        map[row.key] = row.value;
      });
      return map;
    },
  });
  const essayEnabled = appSettings["essay_enabled"] !== false;

  // Filter Kelas, Mapel, Pencarian & Status
  const [selectedClassId, setSelectedClassId] = useState<string>("all");
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<"belum" | "semua">("semua");
  const [searchQuery, setSearchQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(20);

  // Kelas yang dapat dilihat: Admin melihat semua kelas;
  // Guru HANYA kelas di teacher_assignments (dan jika mapel spesifik dipilih, HANYA kelas pada mapel tersebut!)
  const assignedClasses = useMemo(() => {
    if (isAdmin) return allClasses;
    const filteredAssigns =
      selectedSubjectId !== "all"
        ? teacherAssignments.filter((r: any) => r.subject_id === selectedSubjectId)
        : teacherAssignments;
    const allowedIds = new Set<string>(filteredAssigns.map((r: any) => r.class_id));
    if (allowedIds.size > 0) {
      return allClasses.filter((c: any) => allowedIds.has(c.id));
    }
    return [];
  }, [isAdmin, allClasses, teacherAssignments, selectedSubjectId]);

  // Mata pelajaran yang dapat dilihat: Admin melihat semua mapel;
  // Guru HANYA mapel yang dipetakan (dan jika kelas spesifik dipilih, HANYA mapel pada kelas tersebut!)
  const visibleSubjects = useMemo(() => {
    if (isAdmin) return allSubjects;
    const filteredAssigns =
      selectedClassId !== "all"
        ? teacherAssignments.filter((r: any) => r.class_id === selectedClassId)
        : teacherAssignments;
    const allowedIds = new Set<string>(filteredAssigns.map((r: any) => r.subject_id));
    if (allowedIds.size > 0) {
      return allSubjects.filter((s: any) => allowedIds.has(s.id));
    }
    return [];
  }, [isAdmin, allSubjects, teacherAssignments, selectedClassId]);

  const classes = assignedClasses;

  // 2. Ambil data sesi ujian / nilai siswa (tanpa menarik kolom berat question_ids; filter ketat di server & klien)
  const { data: sessions = [], isLoading } = useQuery<any[]>({
    queryKey: [
      "submissions-guru",
      isAdmin,
      selectedClassId,
      selectedSubjectId,
      filterStatus,
      teacherAssignments,
    ],
    enabled: isAdmin || !loadingAssignments,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      if (!isAdmin && teacherAssignments.length === 0) {
        return [];
      }

      let q = (supabase.from("exam_sessions") as any)
        .select(`
          id, student_id, schedule_id, class_id, subject_id, student_name_snapshot, student_nis_snapshot, class_name_snapshot, subject_name_snapshot, status, mc_correct, mc_total, essay_scores, final_score, score_breakdown, graded_at, finished_at,
          students (id, nis, name, class_id, classes (id, name, grade)),
          exam_schedules (id, subject_id, subjects (id, name), class_id)
        `)
        .eq("status", "finished")
        .order("finished_at", { ascending: false })
        .limit(500);

      if (filterStatus === "belum") {
        q = q.is("final_score", null);
      }
      if (selectedSubjectId !== "all") {
        q = q.eq("subject_id", selectedSubjectId);
      }
      if (selectedClassId !== "all") {
        q = q.eq("class_id", selectedClassId);
      }

      const { data, error } = await q;
      if (error) throw error;
      let res = data || [];

      // Untuk Guru: saring KETAT hanya pasangan (class_id, subject_id) yang persis ada di teacher_assignments
      if (!isAdmin) {
        const allowedPairs = new Set<string>(
          teacherAssignments.map((r: any) => `${r.class_id}::${r.subject_id}`)
        );

        res = res.filter((s: any) => {
          const cid = s.class_id || s.students?.class_id || s.exam_schedules?.class_id;
          const sid = s.subject_id || s.exam_schedules?.subject_id;
          if (!cid || !sid) return false;
          return allowedPairs.has(`${cid}::${sid}`);
        });
      }

      return res;
    },
  });

  // Filter pencarian lokal (nama / NIS — mendukung snapshot jika akun siswa sudah dihapus)
  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s: any) => {
      const name = (s.students?.name || s.student_name_snapshot || "").toLowerCase();
      const nis = (s.students?.nis || s.student_nis_snapshot || "").toLowerCase();
      return name.includes(q) || nis.includes(q);
    });
  }, [sessions, searchQuery]);

  // Hapus Massal History Ujian sesuai filter Kelas / Mapel / Pencarian aktif
  const [deletingBulkHistory, setDeletingBulkHistory] = useState(false);
  const handleDeleteBulkHistory = async () => {
    if (filteredSessions.length === 0) return;

    const classNameLabel =
      selectedClassId === "all"
        ? "Semua Kelas"
        : `Kelas ${classes.find((c: any) => c.id === selectedClassId)?.name || "-"}`;
    const subjectNameLabel =
      selectedSubjectId === "all"
        ? "Semua Mata Pelajaran"
        : `Mapel ${visibleSubjects.find((s: any) => s.id === selectedSubjectId)?.name || allSubjects.find((s: any) => s.id === selectedSubjectId)?.name || "-"}`;

    const confirmed = await showDeleteConfirm(
      `SEMUA, ${filteredSessions.length} riwayat ujian (${classNameLabel} · ${subjectNameLabel})`
    );
    if (!confirmed) return;

    setDeletingBulkHistory(true);
    try {
      const ids = filteredSessions.map((s: any) => s.id as string);
      for (let i = 0; i < ids.length; i += 100) {
        const batch = ids.slice(i, i + 100);
        const { error } = await supabase.from("exam_sessions").delete().in("id", batch);
        if (error) throw error;
      }
      qc.invalidateQueries({ queryKey: ["submissions-guru"] });
      showSuccess(
        "Riwayat Dihapus",
        `${ids.length} riwayat ujian (${classNameLabel} · ${subjectNameLabel}) berhasil dihapus.`
      );
    } catch (e: any) {
      showError("Gagal Menghapus Riwayat", e.message || "Terjadi kesalahan saat menghapus riwayat ujian.");
    } finally {
      setDeletingBulkHistory(false);
    }
  };

  const displayedSessions = useMemo(
    () => filteredSessions.slice(0, visibleCount),
    [filteredSessions, visibleCount]
  );

  // Batch hitung rincian nilai per jenis soal untuk sesi lama yang belum punya kolom score_breakdown
  const missingBreakdownIds = useMemo(
    () => displayedSessions.filter((s: any) => !s.score_breakdown).map((s: any) => s.id),
    [displayedSessions]
  );

  const { data: batchBreakdowns = {} } = useQuery<Record<string, ScoreBreakdown>>({
    queryKey: ["sessions-score-breakdowns", missingBreakdownIds],
    enabled: missingBreakdownIds.length > 0,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const { data: authData } = await supabase.auth.getSession();
      const token = authData?.session?.access_token;
      return await (getSessionsScoreBreakdownsFn as any)({
        data: { sessionIds: missingBreakdownIds },
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
    },
  });

  // 3. Export Data ke Format Asli Excel (.xlsx) dengan Rincian Nilai per Jenis Soal
  const handleExportExcel = async () => {
    if (filteredSessions.length === 0) {
      showWarning("Data Kosong", "Tidak ada data riwayat ujian untuk diekspor.");
      return;
    }

    try {
      const XLSX = await import("xlsx");

      // Pastikan semua sesi yang akan diekspor memiliki rincian nilai per jenis soal
      let breakdownMap: Record<string, ScoreBreakdown> = { ...batchBreakdowns };
      const stillMissingIds = filteredSessions
        .filter((s: any) => !s.score_breakdown && !breakdownMap[s.id])
        .map((s: any) => s.id);

      if (stillMissingIds.length > 0) {
        const { data: authData } = await supabase.auth.getSession();
        const token = authData?.session?.access_token;
        const extra = await (getSessionsScoreBreakdownsFn as any)({
          data: { sessionIds: stillMissingIds },
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        breakdownMap = { ...breakdownMap, ...(extra || {}) };
      }

      const exportData = filteredSessions.map((s: any, idx: number) => {
        const student = s.students;
        const sched = s.exam_schedules;
        const bd: ScoreBreakdown | undefined = s.score_breakdown || breakdownMap[s.id];
        const statusPenilaian = s.final_score != null
          ? "Selesai Dinilai"
          : essayEnabled
            ? "Menunggu Penilaian Esai"
            : "Selesai";
        const waktu = formatIdDateTime(s.finished_at);

        return {
          "No": idx + 1,
          "NIS": student?.nis || s.student_nis_snapshot || "",
          "Nama Siswa": student?.name || s.student_name_snapshot || "Siswa Dihapus",
          "Kelas": student?.classes?.name || s.class_name_snapshot || "",
          "Mata Pelajaran": sched?.subjects?.name || sched?.subject_id || s.subject_name_snapshot || s.subject_id || "",
          "Poin PG": bd?.pg ? `${bd.pg.correct}/${bd.pg.total}` : "-",
          "Nilai PG": bd?.pg ? (bd.pg.score ?? "-") : "-",
          "Poin PGK": bd?.mc ? `${bd.mc.correct}/${bd.mc.total}` : "-",
          "Nilai PGK": bd?.mc ? (bd.mc.score ?? "-") : "-",
          "Poin Kategori": bd?.kategori ? `${bd.kategori.correct}/${bd.kategori.total}` : "-",
          "Nilai Kategori": bd?.kategori ? (bd.kategori.score ?? "-") : "-",
          "Nilai Esai": bd?.esai ? (bd.esai.score != null ? bd.esai.score : "Menunggu") : "-",
          "Total Poin Objektif": `${s.mc_correct ?? 0}/${s.mc_total ?? 0}`,
          "Nilai Akhir": s.final_score ?? "Belum ada",
          "Status Penilaian": statusPenilaian,
          "Waktu Selesai": waktu,
        };
      });

      const worksheet = XLSX.utils.json_to_sheet(exportData);

      // Atur lebar kolom agar rapi saat dibuka di Excel
      worksheet["!cols"] = [
        { wch: 5 },  // No
        { wch: 15 }, // NIS
        { wch: 28 }, // Nama Siswa
        { wch: 12 }, // Kelas
        { wch: 22 }, // Mata Pelajaran
        { wch: 11 }, // Poin PG
        { wch: 10 }, // Nilai PG
        { wch: 11 }, // Poin PGK
        { wch: 10 }, // Nilai PGK
        { wch: 13 }, // Poin Kategori
        { wch: 13 }, // Nilai Kategori
        { wch: 12 }, // Nilai Esai
        { wch: 18 }, // Total Poin Objektif
        { wch: 12 }, // Nilai Akhir
        { wch: 24 }, // Status Penilaian
        { wch: 22 }, // Waktu Selesai
      ];

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Rekap Nilai");

      const classNameText = classes.find((c) => c.id === selectedClassId)?.name || "Semua_Kelas";
      const fileName = `Rekap_Nilai_Ujian_${classNameText}_${new Date().toISOString().slice(0, 10)}.xlsx`;

      XLSX.writeFile(workbook, fileName);
      showSuccess("Export Berhasil", `File ${fileName} berhasil diunduh dalam format Excel (.xlsx)!`);
    } catch (e: any) {
      showError("Gagal Export Excel", e.message || "Terjadi kesalahan saat memproses file Excel.");
    }
  };

  // 4. Export Riwayat Pekerjaan Seluruh Siswa di Kelas Terpilih ke PDF
  const [exportingPdfClass, setExportingPdfClass] = useState(false);
  const handleExportClassPdf = async () => {
    if (sessions.length === 0) {
      showWarning("Data Kosong", "Tidak ada riwayat pekerjaan siswa pada kelas ini untuk diekspor ke PDF.");
      return;
    }

    setExportingPdfClass(true);
    try {
      const activeClassName = classes.find((c) => c.id === selectedClassId)?.name || "Semua_Kelas";
      let fullHtmlPages = "";

      for (let i = 0; i < sessions.length; i++) {
        const sess = sessions[i];
        if (!sess) continue;
        try {
          const res = await getSessionQuestionsReviewFn({
            data: { sessionId: sess.id },
          });

          const pageHtml = generateStudentReportHtml({
            session: sess,
            questions: res.questions || [],
            answers: res.answers || sess.answers || {},
            essayScores: res.essayScores || sess.essay_scores || {},
          });

          fullHtmlPages += pageHtml;
        } catch (fetchErr) {
          console.warn(`Gagal memuat detail pekerjaan siswa ${sess.students?.name}:`, fetchErr);
        }
      }

      if (!fullHtmlPages) {
        showError("Gagal Export PDF", "Tidak ada butir soal yang berhasil dimuat untuk diekspor.");
        return;
      }

      printPdfDocument(
        `Riwayat_Pekerjaan_Siswa_Kelas_${activeClassName}`,
        fullHtmlPages
      );
    } catch (err: any) {
      showError("Gagal Export PDF", err.message || "Terjadi kendala saat menyusun dokumen PDF.");
    } finally {
      setExportingPdfClass(false);
    }
  };

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <Link to={isAdmin ? "/admin" : "/guru"} className="text-sm font-semibold text-primary hover:underline">
            {isAdmin ? "← Kembali ke Dashboard Admin" : "← Kembali ke Kelola Soal"}
          </Link>
          <h1 className="text-2xl md:text-3xl font-bold mt-1">
            {isAdmin ? "Riwayat & Rekap Ujian (Semua Kelas)" : "Riwayat & Rekap Nilai Siswa"}
          </h1>
          <p className="text-xs text-muted-foreground">
            {isAdmin
              ? "Administrator dapat memeriksa seluruh riwayat pekerjaan siswa, menilai esai, dan mengunduh rekap nilai semua kelas & mapel."
              : essayEnabled
                ? "Periksa lembar jawaban siswa pada kelas & mapel yang Anda ampu, nilai soal esai, dan unduh laporan hasil ujian."
                : "Periksa lembar jawaban siswa pada kelas & mapel yang Anda ampu dan unduh laporan hasil ujian."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleExportClassPdf}
            disabled={exportingPdfClass}
            className="rounded-xl border-2 border-primary bg-primary/10 px-4 py-2.5 font-bold text-primary shadow-sm hover:bg-primary/20 transition disabled:opacity-60 flex items-center gap-1.5"
            title="Unduh seluruh lembar jawaban siswa kelas ini dalam format PDF"
          >
            <span>{exportingPdfClass ? "Menyiapkan PDF..." : "Unduh PDF Kelas"}</span>
          </button>
          <button
            onClick={handleExportExcel}
            className="rounded-xl bg-emerald-600 px-4 py-2.5 font-bold text-white shadow-sm hover:bg-emerald-700 transition"
          >
            Unduh Excel (.xlsx)
          </button>
        </div>
      </div>

      {/* Filter Kelas, Mapel & Status */}
      <section className="space-y-3 rounded-3xl border-2 border-border bg-card p-5 shadow-pop">
        <h2 className="font-bold text-sm text-muted-foreground">Pilih Kelas:</h2>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => {
              setSelectedClassId("all");
              setVisibleCount(20);
            }}
            className={chip(selectedClassId === "all")}
          >
            Semua Kelas
          </button>
          {classes.map((c) => (
            <button
              key={c.id}
              onClick={() => {
                setSelectedClassId(c.id);
                if (!isAdmin && selectedSubjectId !== "all") {
                  const valid = teacherAssignments.some(
                    (r: any) => r.class_id === c.id && r.subject_id === selectedSubjectId
                  );
                  if (!valid) setSelectedSubjectId("all");
                }
                setVisibleCount(20);
              }}
              className={chip(selectedClassId === c.id)}
            >
              {c.name}
            </button>
          ))}
        </div>

        {visibleSubjects.length > 0 && (
          <>
            <h2 className="font-bold text-sm text-muted-foreground pt-2">Pilih Mata Pelajaran:</h2>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => {
                  setSelectedSubjectId("all");
                  setVisibleCount(20);
                }}
                className={chip(selectedSubjectId === "all")}
              >
                Semua Mapel
              </button>
              {visibleSubjects.map((s) => (
                <button
                  key={s.id}
                  onClick={() => {
                    setSelectedSubjectId(s.id);
                    if (!isAdmin && selectedClassId !== "all") {
                      const valid = teacherAssignments.some(
                        (r: any) => r.subject_id === s.id && r.class_id === selectedClassId
                      );
                      if (!valid) setSelectedClassId("all");
                    }
                    setVisibleCount(20);
                  }}
                  className={chip(selectedSubjectId === s.id)}
                >
                  {s.name}
                </button>
              ))}
            </div>
          </>
        )}

        {essayEnabled && (
          <>
            <h2 className="font-bold text-sm text-muted-foreground pt-2">Status Penilaian:</h2>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setFilterStatus("semua")} className={chip(filterStatus === "semua")}>
                Semua Hasil
              </button>
              <button onClick={() => setFilterStatus("belum")} className={chip(filterStatus === "belum")}>
                Perlu Dinilai (Esai)
              </button>
            </div>
          </>
        )}
      </section>

      {/* List Hasil Ujian & Penilaian */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-bold">Hasil Ujian ({filteredSessions.length})</h2>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleCount(20);
              }}
              placeholder="Cari nama atau NIS siswa..."
              className="flex-1 sm:flex-none sm:w-64 rounded-xl border-2 border-input bg-background px-3 py-1.5 text-xs outline-none focus:border-ring"
            />
            {filteredSessions.length > 0 && (
              <button
                type="button"
                onClick={handleDeleteBulkHistory}
                disabled={deletingBulkHistory}
                title="Hapus semua riwayat ujian sesuai filter kelas/mapel yang dipilih"
                className="rounded-xl border-2 border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs font-bold text-destructive hover:bg-destructive hover:text-destructive-foreground disabled:opacity-50 transition shrink-0"
              >
                {deletingBulkHistory ? "Menghapus..." : `Hapus History (${filteredSessions.length})`}
              </button>
            )}
          </div>
        </div>

        {isLoading ? (
          <AppLoader label="Memuat data nilai…" />
        ) : filteredSessions.length === 0 ? (
          <div className="rounded-2xl bg-muted p-6 text-center text-muted-foreground">
            Belum ada hasil ujian yang sesuai dengan filter yang dipilih.
          </div>
        ) : (
          <>
            {displayedSessions.map((sess: any) => (
              <SubmissionCard
                key={sess.id}
                session={sess}
                breakdown={sess.score_breakdown || batchBreakdowns[sess.id] || null}
                essayEnabled={essayEnabled}
                onSaved={() => qc.invalidateQueries({ queryKey: ["submissions-guru"] })}
              />
            ))}
            {filteredSessions.length > visibleCount && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + 20)}
                  className="rounded-2xl border-2 border-primary bg-primary/10 px-6 py-2.5 text-sm font-bold text-primary hover:bg-primary/20 transition"
                >
                  Muat Lebih Banyak ({filteredSessions.length - visibleCount} tersisa)
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </main>
  );
}

function SubmissionCard({
  session,
  breakdown,
  essayEnabled,
  onSaved,
}: {
  session: any;
  breakdown: ScoreBreakdown | null;
  essayEnabled: boolean;
  onSaved: () => void;
}) {
  const student = session.students;
  const sched = session.exam_schedules;
  const studentName = student?.name || session.student_name_snapshot || "Siswa Dihapus";
  const studentNis = student?.nis || session.student_nis_snapshot || "-";
  const className = student?.classes?.name || session.class_name_snapshot || "-";
  const subjectName = sched?.subjects?.name || sched?.subject_id || session.subject_name_snapshot || session.subject_id || "-";
  const essayScores = (session.essay_scores as Record<string, number | null>) || {};
  const [deletingSingle, setDeletingSingle] = useState(false);

  const handleDeleteSingle = async () => {
    const confirmed = await showDeleteConfirm(
      `riwayat ujian ${studentName} (${subjectName} · Kelas ${className})`
    );
    if (!confirmed) return;

    setDeletingSingle(true);
    try {
      const { error } = await supabase.from("exam_sessions").delete().eq("id", session.id);
      if (error) throw error;
      showSuccess("Riwayat Dihapus", `Riwayat ujian ${studentName} berhasil dihapus.`);
      onSaved();
    } catch (e: any) {
      showError("Gagal Menghapus Riwayat", e.message || "Terjadi kesalahan saat menghapus riwayat siswa.");
    } finally {
      setDeletingSingle(false);
    }
  };

  // Ambil daftar ID soal esai (hanya relevan jika fitur esai aktif secara sistem)
  const essayQuestionIds = Object.keys(essayScores);
  const hasEssay = essayEnabled && essayQuestionIds.length > 0;

  // State Accordion untuk melihat detail pekerjaan lengkap siswa
  const [showFullHistory, setShowFullHistory] = useState(false);

  // Query teks soal dan jawaban siswa khusus kartu yang memiliki esai (lazy, hanya untuk kartu terlihat)
  const { data: essayDetail } = useQuery<{ questions: any[]; answers: Record<string, any> }>({
    queryKey: ["essay-questions-detail", session.id],
    enabled: hasEssay,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      if (essayQuestionIds.length === 0) return { questions: [], answers: session.answers || {} };
      const [qRes, aRes] = await Promise.all([
        supabase.from("questions").select("id, question, image_url").in("id", essayQuestionIds),
        session.answers
          ? Promise.resolve({ data: { answers: session.answers } })
          : (supabase.from("exam_sessions") as any).select("answers").eq("id", session.id).maybeSingle(),
      ]);
      let foundQuestions: any[] = qRes.data || [];
      const foundIds = new Set(foundQuestions.map((q: any) => q.id));
      const missingEssayIds = essayQuestionIds.filter((id) => !foundIds.has(id));
      if (missingEssayIds.length > 0) {
        const { data: archivedEssayQs } = await (supabase.from("archived_questions") as any)
          .select("id, question, image_url")
          .in("id", missingEssayIds);
        if (archivedEssayQs && archivedEssayQs.length > 0) {
          foundQuestions = [...foundQuestions, ...archivedEssayQs];
        }
      }
      return {
        questions: foundQuestions,
        answers: (aRes.data?.answers as Record<string, any>) || {},
      };
    },
  });
  const essayQuestions = essayDetail?.questions || [];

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
      const { error } = await (supabase.rpc as any)("grade_session", {
        p_session: session.id,
        p_scores: numericScores,
      });
      if (error) throw error;

      // Sinkronkan rincian nilai esai ke kolom score_breakdown
      const essayVals = Object.values(numericScores);
      if (essayVals.length > 0) {
        const essaySum = essayVals.reduce((a, b) => a + b, 0);
        const nextBreakdown: ScoreBreakdown = {
          ...(breakdown || {}),
          esai: {
            correct: Math.round(essaySum * 100) / 100,
            total: essayVals.length * 100,
            count: essayVals.length,
            score: Math.round(essaySum / essayVals.length),
          },
        };
        await (supabase.from("exam_sessions") as any)
          .update({ score_breakdown: nextBreakdown })
          .eq("id", session.id);
      }

      showSuccess("Nilai Disimpan", "Nilai esai berhasil disimpan dan nilai akhir telah otomatis diperbarui!");
      onSaved();
    } catch (e: any) {
      setErr(`Gagal menyimpan nilai: ${e.message}`);
      showError("Gagal Menyimpan Nilai", e.message);
    } finally {
      setSaving(false);
    }
  };

  const studentAnswers = (essayDetail?.answers || session.answers || {}) as Record<string, any>;

  return (
    <div className="rounded-3xl border-2 border-border bg-card p-5 shadow-pop space-y-4">
      {/* Ringkasan Profil Siswa & Skor */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-lg font-bold">{studentName}</p>
            {!session.student_id && (
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                Akun Siswa Dihapus
              </span>
            )}
            {!session.schedule_id && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                Jadwal Dihapus
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            NIS: <b>{studentNis}</b> · Kelas: <b>{className}</b> · Mapel:{" "}
            <b>{subjectName}</b>
          </p>
          {session.finished_at && (
            <p className="text-[11px] text-muted-foreground">
              Diselesaikan: {formatIdDateTime(session.finished_at)}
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

      {/* Rincian Skor per Jenis Soal & Tombol Buka Riwayat Jawaban */}
      <div className="space-y-2.5">
        {breakdown && (breakdown.pg || breakdown.mc || breakdown.kategori || breakdown.esai) && (
          <div className="flex flex-wrap gap-2">
            {breakdown.pg && (
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/5 px-2.5 py-1 text-xs font-semibold text-primary">
                <span>PG:</span>
                <b>{breakdown.pg.score}</b>
                <span className="opacity-75">({breakdown.pg.correct}/{breakdown.pg.total} poin)</span>
              </span>
            )}
            {breakdown.mc && (
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/5 px-2.5 py-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                <span>PGK:</span>
                <b>{breakdown.mc.score}</b>
                <span className="opacity-75">({breakdown.mc.correct}/{breakdown.mc.total} poin)</span>
              </span>
            )}
            {breakdown.kategori && (
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/5 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:text-amber-300">
                <span>Kategori:</span>
                <b>{breakdown.kategori.score}</b>
                <span className="opacity-75">({breakdown.kategori.correct}/{breakdown.kategori.total} poin)</span>
              </span>
            )}
            {breakdown.esai && (
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <span>Esai:</span>
                <b>{breakdown.esai.score != null ? breakdown.esai.score : "Menunggu"}</b>
                <span className="opacity-75">({breakdown.esai.count} soal)</span>
              </span>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <div className="font-semibold text-muted-foreground">
            Total Poin Objektif: <b className="text-emerald-600">{session.mc_correct ?? 0}</b> dari{" "}
            <b>{session.mc_total ?? 0}</b> poin (
            {session.mc_total ? Math.round(((session.mc_correct ?? 0) / session.mc_total) * 100) : 0}%)
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowFullHistory(!showFullHistory)}
              className={`flex items-center gap-1.5 rounded-xl border-2 px-3.5 py-1.5 text-xs font-bold transition shadow-sm ${showFullHistory
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-foreground hover:border-primary hover:bg-muted"
                }`}
            >
              <span>{showFullHistory ? "Tutup Riwayat Jawaban" : "Lihat Riwayat Pekerjaan Siswa"}</span>
              <span className="text-xs">{showFullHistory ? "▲" : "▼"}</span>
            </button>
            <button
              type="button"
              onClick={handleDeleteSingle}
              disabled={deletingSingle}
              title={`Hapus riwayat ujian ${studentName}`}
              className="rounded-xl border-2 border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs font-bold text-destructive hover:bg-destructive hover:text-destructive-foreground disabled:opacity-50 transition"
            >
              {deletingSingle ? "Menghapus..." : "Hapus"}
            </button>
          </div>
        </div>
      </div>

      {/* Tampilan Riwayat Pekerjaan Lengkap (Soal PG Benar/Salah & Esai) */}
      {showFullHistory && (
        <FullHistoryViewer
          session={session}
          sessionId={session.id}
          fallbackAnswers={studentAnswers}
        />
      )}

      {/* Bagian Input Nilai Esai Murid (Jika Ada Soal Esai) */}
      {hasEssay && (
        <div className="space-y-3 pt-3 border-t">
          <div className="flex items-center justify-between">
            <p className="text-sm font-bold text-amber-700 dark:text-amber-400">
              Penilaian Esai Siswa ({essayQuestionIds.length} Soal)
            </p>
            <span className="text-xs text-muted-foreground">Rentang nilai: 0 - 100</span>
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
                  <div className="text-xs font-medium text-foreground flex items-start gap-1">
                    <b>Pertanyaan:</b>
                    <MathRenderer text={qObj.question} />
                  </div>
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

/**
 * Komponen Penampil Riwayat Seluruh Jawaban Siswa
 * Menampilkan setiap butir soal, opsi yang dipilih siswa, kunci jawaban, dan status benar/salah
 */
function FullHistoryViewer({
  session,
  sessionId,
  fallbackAnswers,
}: {
  session?: any;
  sessionId: string;
  fallbackAnswers: Record<string, any>;
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["session-review", sessionId],
    queryFn: async () => {
      const res = await getSessionQuestionsReviewFn({
        data: { sessionId },
      });
      return res;
    },
  });

  const handleDownloadSinglePdf = () => {
    if (!data || !session) return;
    const student = session.students;
    const sched = session.exam_schedules;
    const studentName = student?.name || session.student_name_snapshot || "Siswa";
    const subjectName = sched?.subjects?.name || session.subject_name_snapshot || "Ujian";

    const html = generateStudentReportHtml({
      session,
      questions: data.questions || [],
      answers: data.answers || fallbackAnswers || {},
      essayScores: data.essayScores || session.essay_scores || {},
    });

    printPdfDocument(`Hasil_Ujian_${studentName}_${subjectName}`, html);
  };

  if (isLoading) {
    return (
      <div className="rounded-2xl border-2 border-dashed border-border bg-muted/20 p-6 text-center text-xs text-muted-foreground">
        <AppLoader label="Memuat riwayat pekerjaan siswa..." className="py-6" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-xs text-destructive">
        Gagal memuat riwayat soal: {(error as any)?.message || "Terjadi kesalahan"}
      </div>
    );
  }

  const questions = data.questions || [];
  const answers = data.answers || fallbackAnswers || {};
  const essayScores = data.essayScores || {};

  if (questions.length === 0) {
    return (
      <div className="rounded-2xl bg-muted/40 p-4 text-center text-xs text-muted-foreground">
        Tidak ada data butir soal yang tercatat pada sesi ini.
      </div>
    );
  }

  // Ringkasan jawaban
  let totalBenar = 0;
  let totalSalah = 0;
  let totalParsial = 0;
  let totalKosong = 0;

  questions.forEach((q: any) => {
    if (q.kind === "pg") {
      const studentAns = answers[q.id];
      if (studentAns === undefined || studentAns === null || studentAns === "") {
        totalKosong++;
      } else if (Number(studentAns) === Number(q.answer)) {
        totalBenar++;
      } else {
        totalSalah++;
      }
    } else if (q.kind === "mc") {
      const studentAns = answers[q.id];
      if (!Array.isArray(studentAns) || studentAns.length === 0) {
        totalKosong++;
      } else if (Array.isArray(q.answers) && q.answers.length > 0) {
        const studentSet = new Set(studentAns.map((n: any) => Number(n)));
        const keySet = new Set(q.answers.map((n: any) => Number(n)));
        let correctPicks = 0;
        let wrongPicks = 0;
        studentSet.forEach((val) => {
          if (keySet.has(val)) {
            correctPicks += 1;
          } else {
            wrongPicks += 1;
          }
        });
        const netPicks = Math.max(0, correctPicks - wrongPicks);
        const earned = netPicks / keySet.size;

        if (earned >= 0.999) {
          totalBenar++;
        } else if (earned > 0) {
          totalParsial++;
        } else {
          totalSalah++;
        }
      } else {
        totalSalah++;
      }
    } else if (q.kind === "kategori") {
      const studentAns = answers[q.id];
      const hasAns = Array.isArray(studentAns) && studentAns.some((x: any) => x !== null && x !== -1 && x !== undefined);
      if (!hasAns) {
        totalKosong++;
      } else if (Array.isArray(q.answers) && q.answers.length > 0) {
        let correctCount = 0;
        for (let i = 0; i < q.answers.length; i++) {
          const choice = studentAns[i];
          if (choice !== undefined && choice !== null && Number(choice) === Number(q.answers[i])) {
            correctCount++;
          }
        }
        if (correctCount === q.answers.length) {
          totalBenar++;
        } else if (correctCount > 0) {
          totalParsial++;
        } else {
          totalSalah++;
        }
      } else {
        totalSalah++;
      }
    }
  });

  return (
    <div className="rounded-2xl border-2 border-border bg-muted/30 p-4 space-y-4 transition">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-3">
          <h3 className="font-bold text-sm text-foreground flex items-center gap-2">
            <span>Lembar Jawaban Siswa ({questions.length} Soal)</span>
          </h3>
          <button
            type="button"
            onClick={handleDownloadSinglePdf}
            className="rounded-lg border border-primary bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary hover:bg-primary/20 transition flex items-center gap-1 shadow-xs cursor-pointer"
            title="Unduh lembar jawaban siswa ini dalam bentuk PDF"
          >
            <span>Unduh PDF</span>
          </button>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 px-2 py-0.5 font-bold">
            Benar: {totalBenar}
          </span>
          {totalParsial > 0 && (
            <span className="rounded-lg bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300 px-2 py-0.5 font-bold">
              Parsial: {totalParsial}
            </span>
          )}
          <span className="rounded-lg bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300 px-2 py-0.5 font-bold">
            Salah: {totalSalah}
          </span>
          {totalKosong > 0 && (
            <span className="rounded-lg bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 px-2 py-0.5 font-bold">
              Kosong: {totalKosong}
            </span>
          )}
        </div>
      </div>

      <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
        {questions.map((q: any, idx: number) => {
          const studentAns = answers[q.id];
          const isPG = q.kind === "pg";
          const isMC = q.kind === "mc";
          const isKategori = q.kind === "kategori";
          const isEsai = q.kind === "esai";

          let isAnswered = false;
          let isCorrect = false;
          let isPartial = false;
          let isWrong = false;
          let isBlank = false;
          let mcEarnedFraction = 0;
          let mcCorrectCount = 0;
          let mcKeyCount = 0;
          let katCorrectCount = 0;
          let katTotalCount = 0;

          if (isPG) {
            isAnswered = studentAns !== undefined && studentAns !== null && studentAns !== "";
            isCorrect = isAnswered && Number(studentAns) === Number(q.answer);
            isWrong = isAnswered && Number(studentAns) !== Number(q.answer);
            isBlank = !isAnswered;
          } else if (isMC) {
            isAnswered = Array.isArray(studentAns) && studentAns.length > 0;
            if (isAnswered && Array.isArray(q.answers) && q.answers.length > 0) {
              const studentSet = new Set(studentAns.map((n: any) => Number(n)));
              const keySet = new Set(q.answers.map((n: any) => Number(n)));
              mcKeyCount = keySet.size;

              let correctPicks = 0;
              let wrongPicks = 0;
              studentSet.forEach((val) => {
                if (keySet.has(val)) {
                  correctPicks += 1;
                } else {
                  wrongPicks += 1;
                }
              });
              mcCorrectCount = correctPicks;
              const netPicks = Math.max(0, correctPicks - wrongPicks);
              mcEarnedFraction = netPicks / keySet.size;

              if (mcEarnedFraction >= 0.999 && studentSet.size === keySet.size) {
                isCorrect = true;
              } else if (mcEarnedFraction > 0) {
                isPartial = true;
              } else {
                isWrong = true;
              }
            } else {
              isWrong = isAnswered;
              isBlank = !isAnswered;
            }
          } else if (isKategori) {
            katTotalCount = Array.isArray(q.options) ? q.options.length : 0;
            const hasAns = Array.isArray(studentAns) && studentAns.some((x: any) => x !== null && x !== -1 && x !== undefined);
            isAnswered = hasAns;
            if (!hasAns) {
              isBlank = true;
            } else if (Array.isArray(q.answers)) {
              for (let i = 0; i < q.answers.length; i++) {
                const choice = studentAns[i];
                if (choice !== undefined && choice !== null && Number(choice) === Number(q.answers[i])) {
                  katCorrectCount++;
                }
              }
              if (katCorrectCount === katTotalCount && katTotalCount > 0) {
                isCorrect = true;
              } else if (katCorrectCount > 0) {
                isPartial = true;
              } else {
                isWrong = true;
              }
            } else {
              isWrong = true;
            }
          }

          return (
            <div
              key={q.id}
              className={`rounded-2xl border p-3.5 text-xs transition ${isPG || isMC || isKategori
                  ? isCorrect
                    ? "border-emerald-500/50 bg-emerald-50/40 dark:bg-emerald-950/20"
                    : isPartial
                      ? "border-sky-500/50 bg-sky-50/40 dark:bg-sky-950/20"
                      : isWrong
                        ? "border-red-500/50 bg-red-50/40 dark:bg-red-950/20"
                        : "border-amber-500/50 bg-amber-50/40 dark:bg-amber-950/20"
                  : "border-border bg-card"
                }`}
            >
              {/* Header Soal */}
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="font-bold text-foreground">
                  Nomor {idx + 1}{" "}
                  <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                    ({isPG ? "Pilihan Ganda" : isMC ? "Multiple Choice" : isKategori ? "Kategori" : "Esai"})
                  </span>
                </span>
                <div>
                  {(isPG || isMC) && (
                    <>
                      {isCorrect && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-0.5 font-bold text-white text-[11px]">
                          ✓ Jawaban Benar
                        </span>
                      )}
                      {isPartial && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2 py-0.5 font-bold text-white text-[11px]">
                          ◑ Poin Parsial ({mcCorrectCount}/{mcKeyCount} opsi = {Math.round(mcEarnedFraction * 100)}%)
                        </span>
                      )}
                      {isWrong && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2 py-0.5 font-bold text-white text-[11px]">
                          ✕ Jawaban Salah
                        </span>
                      )}
                      {isBlank && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-2 py-0.5 font-bold text-white text-[11px]">
                          — Tidak Dijawab
                        </span>
                      )}
                    </>
                  )}
                  {isKategori && (
                    <>
                      {isCorrect && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-0.5 font-bold text-white text-[11px]">
                          ✓ Jawaban Benar ({katCorrectCount}/{katTotalCount} baris)
                        </span>
                      )}
                      {isPartial && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2 py-0.5 font-bold text-white text-[11px]">
                          ◑ Poin Parsial ({katCorrectCount}/{katTotalCount} baris)
                        </span>
                      )}
                      {isWrong && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2 py-0.5 font-bold text-white text-[11px]">
                          ✕ Jawaban Salah ({katCorrectCount}/{katTotalCount} baris)
                        </span>
                      )}
                      {isBlank && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-2 py-0.5 font-bold text-white text-[11px]">
                          — Tidak Dijawab
                        </span>
                      )}
                    </>
                  )}
                  {isEsai && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-secondary text-secondary-foreground px-2 py-0.5 font-bold text-[11px]">
                      Nilai Esai: {essayScores[q.id] != null ? `${essayScores[q.id]} / 100` : "Belum Dinilai"}
                    </span>
                  )}
                </div>
              </div>

              {/* Teks Pertanyaan */}
              <MathRenderer
                text={q.question}
                as="p"
                className="font-medium text-foreground whitespace-pre-wrap mb-2"
              />

              {/* Gambar Soal jika ada */}
              {q.image_url && (
                <div className="overflow-hidden rounded-xl border border-border bg-background p-2 flex justify-center max-h-44 my-2">
                  <img
                    src={q.image_url}
                    alt="Lampiran Soal"
                    className="max-h-44 w-auto object-contain rounded-lg"
                  />
                </div>
              )}

              {/* Opsi Jawaban PG & MC */}
              {(isPG || isMC) && Array.isArray(q.options) && (
                <div className="mt-2 space-y-1.5 pt-1">
                  {q.options.map((optText: string, optIdx: number) => {
                    const optLetter = String.fromCharCode(65 + optIdx);
                    const isSelectedByStudent = isPG
                      ? isAnswered && Number(studentAns) === optIdx
                      : isAnswered && Array.isArray(studentAns) && studentAns.map(Number).includes(optIdx);
                    const isTheKey = isPG
                      ? Number(q.answer) === optIdx
                      : Array.isArray(q.answers) && q.answers.map(Number).includes(optIdx);

                    let optStyle = "border-border bg-background/60 text-muted-foreground";
                    if (isTheKey) {
                      optStyle = "border-emerald-500 bg-emerald-100/70 text-emerald-950 font-bold dark:bg-emerald-900/40 dark:text-emerald-200";
                    } else if (isSelectedByStudent && !isTheKey) {
                      optStyle = "border-red-500 bg-red-100/70 text-red-950 font-semibold line-through dark:bg-red-900/40 dark:text-red-200";
                    }

                    return (
                      <div
                        key={optIdx}
                        className={`flex items-start gap-2.5 rounded-xl border px-3 py-2 ${optStyle}`}
                      >
                        {isMC ? (
                          <div
                            className={`h-5 w-5 rounded-md border-2 flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 ${isSelectedByStudent
                                ? "border-current bg-current/10"
                                : "border-muted-foreground/40"
                              }`}
                          >
                            {isSelectedByStudent ? "✓" : ""}
                          </div>
                        ) : (
                          <span className="font-bold shrink-0">{optLetter}.</span>
                        )}
                        <MathRenderer text={optText} className="flex-1 whitespace-pre-wrap" />
                        <div className="flex items-center gap-1 shrink-0 font-bold text-[10px]">
                          {isSelectedByStudent && (
                            <span className="rounded bg-primary/20 text-primary px-1.5 py-0.5">
                              Pilihan Siswa
                            </span>
                          )}
                          {isTheKey && (
                            <span className="rounded bg-emerald-600 text-white px-1.5 py-0.5">
                              Kunci Jawaban
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Tampilan Soal Kategori Review */}
              {isKategori && Array.isArray(q.options) && (
                <div className="mt-3 overflow-x-auto rounded-xl border border-border">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-border bg-muted/50 font-bold">
                        <th className="p-2 w-8 text-center">No</th>
                        <th className="p-2">Pernyataan</th>
                        <th className="p-2 text-center w-28">Pilihan Siswa</th>
                        <th className="p-2 text-center w-28">Kunci Benar</th>
                        <th className="p-2 text-center w-20">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {q.options.map((stmt: string, sIdx: number) => {
                        const cats = q.categories || ["Benar", "Salah"];
                        const studentChoiceIdx = Array.isArray(studentAns) ? studentAns[sIdx] : -1;
                        const keyChoiceIdx = Array.isArray(q.answers) ? q.answers[sIdx] : -1;
                        const studentChoiceText = studentChoiceIdx >= 0 && studentChoiceIdx < cats.length ? cats[studentChoiceIdx] : "—";
                        const keyChoiceText = keyChoiceIdx >= 0 && keyChoiceIdx < cats.length ? cats[keyChoiceIdx] : "—";
                        const isRowCorrect = studentChoiceIdx !== -1 && studentChoiceIdx === keyChoiceIdx;

                        return (
                          <tr key={sIdx} className={isRowCorrect ? "bg-emerald-50/40 dark:bg-emerald-950/20" : studentChoiceIdx === -1 ? "" : "bg-red-50/40 dark:bg-red-950/20"}>
                            <td className="p-2 text-center text-muted-foreground">{sIdx + 1}</td>
                            <td className="p-2 font-medium">
                              <MathRenderer text={stmt} />
                            </td>
                            <td className={`p-2 text-center font-bold ${studentChoiceIdx === -1 ? "text-muted-foreground" : isRowCorrect ? "text-emerald-700 dark:text-emerald-300" : "text-red-600 dark:text-red-400"}`}>
                              {studentChoiceText}
                            </td>
                            <td className="p-2 text-center font-bold text-emerald-700 dark:text-emerald-300">
                              {keyChoiceText}
                            </td>
                            <td className="p-2 text-center">
                              {studentChoiceIdx === -1 ? (
                                <span className="text-amber-600 font-bold text-[10px]">Kosong</span>
                              ) : isRowCorrect ? (
                                <span className="text-emerald-600 font-bold text-[11px]">✓ Benar</span>
                              ) : (
                                <span className="text-red-600 font-bold text-[11px]">✕ Salah</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Jawaban Esai */}
              {isEsai && (
                <div className="mt-2 rounded-xl border border-border bg-background p-3">
                  <span className="text-[11px] font-bold text-muted-foreground block mb-1">
                    Jawaban Siswa:
                  </span>
                  <p className="font-sans whitespace-pre-wrap text-foreground">
                    {studentAns || <i className="text-muted-foreground">Siswa tidak menjawab</i>}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
