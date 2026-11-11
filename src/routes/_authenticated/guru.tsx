import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { SUBJECTS, type Subject } from "@/lib/exam";
import { WordImport } from "@/components/WordImport";

export const Route = createFileRoute("/_authenticated/guru")({
  head: () => ({
    meta: [
      { title: "Kelola Soal — Ujian Ceria Cilik" },
      { name: "description", content: "Guru menambah dan menghapus soal ujian per kelas dan mapel." },
      { property: "og:title", content: "Kelola Soal — Ujian Ceria Cilik" },
      { property: "og:description", content: "Halaman guru untuk mengelola soal ujian." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: GuruPage,
});

const input = "mt-1 w-full rounded-xl border-2 border-input bg-background px-4 py-3 outline-none focus:border-ring";
const chip = (on: boolean) => `rounded-xl border-2 px-3 py-2 text-sm font-semibold ${on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`;

function GuruPage() {
  const { user } = Route.useRouteContext();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [grade, setGrade] = useState(1);
  const [subject, setSubject] = useState<Subject>("bindo");
  const [q, setQ] = useState("");
  const [opts, setOpts] = useState(["", "", "", ""]);
  const [answer, setAnswer] = useState(0);
  const [kind, setKind] = useState<"pg" | "esai">("pg");
  const [err, setErr] = useState<string | null>(null);

  const key = ["questions", grade, subject];
  const { data: list = [], isLoading } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await supabase.from("questions").select("*").eq("grade", grade).eq("subject", subject).order("created_at");
      if (error) throw error;
      return data;
    },
  });

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!q.trim()) return setErr("Isi pertanyaannya dulu.");
    if (kind === "pg" && opts.some((o) => !o.trim())) return setErr("Isi keempat pilihan jawaban.");
    const { error } = await supabase.from("questions").insert(
      kind === "pg"
        ? { grade, subject, kind, question: q.trim(), options: opts.map((o) => o.trim()), answer }
        : { grade, subject, kind, question: q.trim(), options: null, answer: null },
    );
    if (error) return setErr("Gagal menyimpan soal.");
    setQ(""); setOpts(["", "", "", ""]); setAnswer(0);
    qc.invalidateQueries({ queryKey: key });
  };

  const remove = async (id: string) => {
    if (!confirm("Hapus soal ini?")) return;
    await supabase.from("questions").delete().eq("id", id);
    qc.invalidateQueries({ queryKey: key });
  };

  const signOut = async () => {
    await qc.cancelQueries(); qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-6">
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0">
          <Link to="/" className="text-sm font-semibold text-primary">← Halaman ujian</Link>
          <h1 className="text-3xl font-bold">Kelola Soal</h1>
          <p className="truncate text-sm text-muted-foreground">{user.email}</p>
        </div>
        <div className="flex flex-col gap-2">
        <Link to="/guru/nilai" className="rounded-xl bg-primary px-3 py-2 text-center text-sm font-semibold text-primary-foreground">Penilaian</Link>
        <button onClick={signOut} className="rounded-xl border-2 border-border bg-card px-3 py-2 text-sm font-semibold">Keluar</button>
        </div>
      </header>

      <section className="space-y-3 rounded-3xl border-2 border-border bg-card p-5 shadow-pop">
        <p className="font-semibold">Kelas</p>
        <div className="grid grid-cols-6 gap-2">
          {[1, 2, 3, 4, 5, 6].map((k) => <button key={k} onClick={() => setGrade(k)} className={chip(grade === k)}>{k}</button>)}
        </div>
        <p className="font-semibold">Mata pelajaran</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {SUBJECTS.map((s) => <button key={s.id} onClick={() => setSubject(s.id)} className={chip(subject === s.id)}>{s.name}</button>)}
        </div>
      </section>

      <WordImport grade={grade} subject={subject} onSaved={() => qc.invalidateQueries({ queryKey: key })} />

      <form onSubmit={add} className="space-y-4 rounded-3xl border-2 border-border bg-card p-5 shadow-pop">
        <h2 className="text-xl font-bold">Tambah soal · Kelas {grade}</h2>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setKind("pg")} className={chip(kind === "pg")}>Pilihan ganda</button>
          <button type="button" onClick={() => setKind("esai")} className={chip(kind === "esai")}>Esai</button>
        </div>
        <label className="block font-semibold">Pertanyaan<textarea rows={3} value={q} onChange={(e) => setQ(e.target.value)} className={input} /></label>
        {kind === "esai" ? <p className="text-sm text-muted-foreground">Jawaban esai murid akan Anda nilai di halaman Penilaian.</p> : <div className="space-y-2">
          <p className="text-sm text-muted-foreground">Ketuk huruf untuk menandai jawaban benar.</p>
          {opts.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <button type="button" onClick={() => setAnswer(i)} aria-label={`Jawaban benar ${String.fromCharCode(65 + i)}`}
                className={`h-11 w-11 shrink-0 rounded-full border-2 font-bold ${answer === i ? "border-success bg-success text-primary-foreground" : "border-border"}`}>
                {String.fromCharCode(65 + i)}
              </button>
              <input value={o} onChange={(e) => setOpts(opts.map((v, j) => (j === i ? e.target.value : v)))} placeholder={`Pilihan ${String.fromCharCode(65 + i)}`} className={`${input} mt-0`} />
            </div>
          ))}
        </div>}
        {err && <p className="text-sm font-semibold text-destructive">{err}</p>}
        <button className="w-full rounded-2xl bg-accent px-6 py-3 font-bold text-accent-foreground shadow-pop">Simpan soal</button>
      </form>

      <section className="space-y-3">
        <h2 className="text-xl font-bold">Daftar soal ({list.length})</h2>
        {isLoading ? <p className="text-muted-foreground">Memuat…</p> : list.length === 0 ? (
          <p className="rounded-2xl bg-muted p-4 text-muted-foreground">Belum ada soal. Murid akan memakai soal contoh sampai Anda menambahkan soal.</p>
        ) : list.map((it, n) => (
          <div key={it.id} className="rounded-2xl border-2 border-border bg-card p-4">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
              <p className="font-semibold">{n + 1}. {it.question} {it.kind === "esai" && <span className="ml-1 rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">Esai</span>}</p>
              {it.created_by === user.id && <button onClick={() => remove(it.id)} className="text-sm font-semibold text-destructive">Hapus</button>}
            </div>
            <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
              {(it.options ?? []).map((o, i) => <li key={i} className={i === it.answer ? "font-bold text-success" : ""}>{String.fromCharCode(65 + i)}. {o}{i === it.answer && " ✓"}</li>)}
            </ul>
          </div>
        ))}
      </section>
    </main>
  );
}
