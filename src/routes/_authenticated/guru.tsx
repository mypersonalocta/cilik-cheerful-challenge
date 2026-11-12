import { createFileRoute, Link, useNavigate, redirect } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { WordImport } from "@/components/WordImport";
import { showSuccess, showError, showDeleteConfirm } from "@/lib/swal";

export const Route = createFileRoute("/_authenticated/guru")({
  beforeLoad: async ({ context }: any) => {
    // Pegawai / Pengawas tidak boleh mengakses portal guru
    if (context.role === "pegawai") {
      throw redirect({ to: "/pengawas" });
    }
  },
  head: () => ({
    meta: [
      { title: "Kelola Soal — Portal Guru" },
      { name: "description", content: "Guru kelas mengunggah dan mengelola soal ujian untuk semua mata pelajaran." },
    ],
  }),
  component: GuruPage,
});

const input = "mt-1 w-full rounded-xl border-2 border-input bg-background px-4 py-3 outline-none focus:border-ring";
const chip = (on: boolean) =>
  `rounded-xl border-2 px-3 py-2 text-sm font-semibold transition ${
    on ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-card hover:border-primary"
  }`;

export function GuruPage() {
  const { user } = Route.useRouteContext() as { user: any };
  const qc = useQueryClient();
  const navigate = useNavigate();

  // 1. Ambil daftar kelas yang diampu oleh guru ini
  const { data: allClasses = [], isLoading: loadingClasses } = useQuery({
    queryKey: ["classes"],
    queryFn: async () => {
      const { data, error } = await supabase.from("classes").select("*").order("grade").order("section");
      if (error) throw error;
      return data || [];
    },
  });

  // Filter kelas khusus guru ini jika ada penugasan homeroom_teacher_id
  const assignedClasses = allClasses.filter((c) => c.homeroom_teacher_id === user?.id);
  // Jika ditugaskan, hanya tampilkan kelas miliknya; jika belum diplot atau admin, tampilkan semua
  const classes = assignedClasses.length > 0 ? assignedClasses : allClasses;

  // 2. Ambil daftar mata pelajaran (Semua Mapel)
  const { data: subjects = [] } = useQuery({
    queryKey: ["subjects"],
    queryFn: async () => {
      const { data, error } = await supabase.from("subjects").select("*").order("sort_order");
      if (error) throw error;
      return data || [];
    },
  });

  // State Pilihan Kelas & Mapel
  const [selectedClassId, setSelectedClassId] = useState<string>("");
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("");

  // Default ke kelas & mapel yang ditugaskan
  const activeClass = classes.find((c) => c.id === selectedClassId) || classes[0] || null;
  const activeSubject = subjects.find((s) => s.id === selectedSubjectId) || subjects[0] || null;

  // Form State Tambah Manual
  const [kind, setKind] = useState<"pg" | "esai">("pg");
  const [qText, setQText] = useState("");
  const [opts, setOpts] = useState(["", "", "", ""]);
  const [answer, setAnswer] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // 3. Query Soal sesuai kelas dan mapel terpilih
  const queryKey = ["questions", activeClass?.id, activeSubject?.id];
  const { data: questionList = [], isLoading } = useQuery({
    queryKey,
    enabled: !!activeClass?.id && !!activeSubject?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("questions")
        .select("*")
        .eq("class_id", activeClass!.id)
        .eq("subject_id", activeSubject!.id)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data || [];
    },
  });

  // Simpan Soal Manual
  const handleAddQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClass || !activeSubject) return;
    setErr(null);

    if (!qText.trim()) return setErr("Tuliskan pertanyaan soal.");
    if (kind === "pg" && opts.some((o) => !o.trim())) return setErr("Lengkapi semua opsi pilihan jawaban.");

    setSaving(true);
    const { error } = await supabase.from("questions").insert(
      kind === "pg"
        ? {
            class_id: activeClass.id,
            subject_id: activeSubject.id,
            kind: "pg",
            question: qText.trim(),
            options: opts.map((o) => o.trim()),
            answer,
          }
        : {
            class_id: activeClass.id,
            subject_id: activeSubject.id,
            kind: "esai",
            question: qText.trim(),
            options: null,
            answer: null,
          }
    );
    setSaving(false);

    if (error) {
      console.error(error);
      return setErr("Gagal menyimpan soal. Pastikan Anda memiliki hak akses.");
    }

    setQText("");
    setOpts(["", "", "", ""]);
    setAnswer(0);
    qc.invalidateQueries({ queryKey });
  };

  // Hapus Soal
  const handleRemove = async (id: string) => {
    const confirmed = await showDeleteConfirm("soal ujian ini");
    if (!confirmed) return;
    const { error } = await supabase.from("questions").delete().eq("id", id);
    if (error) {
      showError("Gagal menghapus soal", error.message);
    } else {
      showSuccess("Soal Berhasil Dihapus");
      qc.invalidateQueries({ queryKey });
    }
  };

  const signOut = async () => {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-6">
      {/* Header Guru */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <span className="inline-block rounded-full bg-primary/10 text-primary px-3 py-1 text-xs font-bold mb-1">
            PORTAL GURU KELAS
          </span>
          <h1 className="text-2xl md:text-3xl font-bold">Kelola Soal Ujian</h1>
          <p className="text-xs text-muted-foreground">{user?.email}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/guru/nilai" className="rounded-xl bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground">
            Rekap Nilai & Export
          </Link>
          <button onClick={signOut} className="rounded-xl border-2 border-border bg-card px-3 py-2 text-sm font-semibold">
            Keluar
          </button>
        </div>
      </header>

      {/* Pemilihan Kelas (IV A-D, V A-D, VI A-D) */}
      <section className="space-y-3 rounded-3xl border-2 border-border bg-card p-5 shadow-pop">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-lg">Pilih Kelas yang Diampu</h2>
          {activeClass?.homeroom_name && (
            <span className="text-xs text-muted-foreground">
              Wali Kelas: <b>{activeClass.homeroom_name}</b>
            </span>
          )}
        </div>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
          {classes.map((c) => (
            <button
              key={c.id}
              onClick={() => setSelectedClassId(c.id)}
              className={chip((activeClass?.id || "") === c.id)}
            >
              {c.name}
            </button>
          ))}
        </div>

        {/* Pemilihan Mata Pelajaran */}
        <h2 className="font-bold text-lg pt-3">Pilih Mata Pelajaran</h2>
        <div className="flex flex-wrap gap-2">
          {subjects.map((s) => (
            <button
              key={s.id}
              onClick={() => setSelectedSubjectId(s.id)}
              className={chip((activeSubject?.id || "") === s.id)}
            >
              {s.name}
            </button>
          ))}
        </div>
      </section>

      {/* Komponen Unggah Soal Word (AI Extraction) */}
      {activeClass && activeSubject && (
        <WordImport
          classId={activeClass.id}
          className={activeClass.name}
          subjectId={activeSubject.id}
          subjectName={activeSubject.name}
          onSaved={() => qc.invalidateQueries({ queryKey })}
        />
      )}

      {/* Form Tambah Soal Manual */}
      {activeClass && activeSubject && (
        <form onSubmit={handleAddQuestion} className="space-y-4 rounded-3xl border-2 border-border bg-card p-5 shadow-pop">
          <h2 className="text-xl font-bold">
            Tambah Soal Manual · {activeClass.name} ({activeSubject.name})
          </h2>

          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setKind("pg")} className={chip(kind === "pg")}>
              Pilihan Ganda
            </button>
            <button type="button" onClick={() => setKind("esai")} className={chip(kind === "esai")}>
              Esai / Uraian
            </button>
          </div>

          <label className="block font-semibold">
            Pertanyaan
            <textarea
              rows={3}
              required
              value={qText}
              onChange={(e) => setQText(e.target.value)}
              placeholder="Tuliskan teks pertanyaan soal…"
              className={input}
            />
          </label>

          {kind === "esai" ? (
            <p className="text-sm text-muted-foreground bg-muted p-3 rounded-xl">
              Jawaban esai murid akan Anda periksa dan beri nilai di halaman <b>Rekap Nilai</b>.
            </p>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">Klik huruf untuk menentukan kunci jawaban yang benar:</p>
              {opts.map((opt, i) => (
                <div key={i} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAnswer(i)}
                    className={`h-11 w-11 shrink-0 rounded-full border-2 font-bold transition ${
                      answer === i ? "border-emerald-600 bg-emerald-600 text-white" : "border-border bg-card"
                    }`}
                  >
                    {String.fromCharCode(65 + i)}
                  </button>
                  <input
                    value={opt}
                    onChange={(e) => setOpts(opts.map((v, j) => (j === i ? e.target.value : v)))}
                    placeholder={`Pilihan ${String.fromCharCode(65 + i)}`}
                    className={`${input} mt-0`}
                  />
                </div>
              ))}
            </div>
          )}

          {err && <p className="text-sm font-semibold text-destructive">{err}</p>}

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-2xl bg-accent px-6 py-3 font-bold text-accent-foreground shadow-pop disabled:opacity-60"
          >
            {saving ? "Menyimpan Soal…" : "Simpan Soal"}
          </button>
        </form>
      )}

      {/* Daftar Soal yang Tersedia */}
      <section className="space-y-3">
        <h2 className="text-xl font-bold">
          Daftar Soal {activeClass?.name} ({questionList.length})
        </h2>

        {isLoading ? (
          <p className="text-muted-foreground">Memuat soal…</p>
        ) : questionList.length === 0 ? (
          <div className="rounded-2xl bg-muted p-5 text-center text-muted-foreground">
            Belum ada soal untuk {activeClass?.name} pada mata pelajaran ini. Silakan unggah file Word atau tambahkan manual di atas.
          </div>
        ) : (
          questionList.map((it, n) => (
            <div key={it.id} className="rounded-2xl border-2 border-border bg-card p-4 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <p className="font-semibold text-base">
                  {n + 1}. {it.question}
                  {it.kind === "esai" && (
                    <span className="ml-2 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-bold text-secondary-foreground">
                      Esai
                    </span>
                  )}
                </p>
                <button
                  onClick={() => handleRemove(it.id)}
                  className="shrink-0 text-sm font-semibold text-destructive hover:underline"
                >
                  Hapus
                </button>
              </div>

              {it.kind === "pg" && it.options && (
                <ul className="grid gap-1 text-sm sm:grid-cols-2 pt-1">
                  {it.options.map((o: string, i: number) => {
                    const isCorrect = i === it.answer;
                    return (
                      <li key={i} className={`p-1.5 rounded-lg ${isCorrect ? "font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/30" : ""}`}>
                        {String.fromCharCode(65 + i)}. {o} {isCorrect && "✓ (Kunci)"}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ))
        )}
      </section>
    </main>
  );
}
