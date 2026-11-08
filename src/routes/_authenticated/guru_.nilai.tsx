import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { SUBJECTS, finalScore } from "@/lib/exam";

export const Route = createFileRoute("/_authenticated/guru_/nilai")({
  head: () => ({
    meta: [
      { title: "Penilaian — Ujian Ceria Cilik" },
      { name: "description", content: "Guru menilai jawaban esai murid dan melihat nilai akhir." },
      { property: "og:title", content: "Penilaian — Ujian Ceria Cilik" },
      { property: "og:description", content: "Nilai jawaban esai murid." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NilaiPage,
});

type Essay = { question_id?: string; question: string; answer: string; score: number | null };

function NilaiPage() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<"belum" | "semua">("belum");
  const { data = [], isLoading } = useQuery({
    queryKey: ["submissions", filter],
    queryFn: async () => {
      let q = supabase.from("submissions").select("*").order("created_at", { ascending: false }).limit(200);
      if (filter === "belum") q = q.is("final_score", null);
      const { data, error } = await q;
      if (error) throw error;
      return data;
    },
  });

  return (
    <main className="mx-auto max-w-3xl space-y-5 px-4 py-6">
      <div>
        <Link to="/guru" className="text-sm font-semibold text-primary">← Kelola soal</Link>
        <h1 className="text-3xl font-bold">Penilaian</h1>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {(["belum", "semua"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`rounded-xl border-2 px-3 py-2 text-sm font-semibold ${filter === f ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`}>
            {f === "belum" ? "Perlu dinilai" : "Semua hasil"}
          </button>
        ))}
      </div>
      {isLoading ? <p className="text-muted-foreground">Memuat…</p> : data.length === 0 ? (
        <p className="rounded-2xl bg-muted p-4 text-muted-foreground">Belum ada hasil ujian di sini.</p>
      ) : data.map((s) => <SubmissionCard key={s.id} s={s} onSaved={() => qc.invalidateQueries({ queryKey: ["submissions"] })} />)}
    </main>
  );
}

function SubmissionCard({ s, onSaved }: { s: { id: string; student_name: string; student_no: string; grade: number; subject: string; mc_correct: number; mc_total: number; essays: unknown; final_score: number | null; created_at: string }; onSaved: () => void }) {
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
          <p className="text-sm text-muted-foreground">No. {s.student_no} · Kelas {s.grade} · {SUBJECTS.find((x) => x.id === s.subject)?.name ?? s.subject}</p>
          <p className="text-xs text-muted-foreground">{new Date(s.created_at).toLocaleString("id-ID")}</p>
        </div>
        <div className="shrink-0 rounded-2xl bg-secondary px-3 py-2 text-center text-secondary-foreground">
          <p className="text-xs">Nilai akhir</p>
          <p className="text-2xl font-bold">{s.final_score ?? "—"}</p>
        </div>
      </div>
      <p className="text-sm font-semibold">Pilihan ganda: benar {s.mc_correct} dari {s.mc_total}</p>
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
