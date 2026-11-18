import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { GRADES, ROOMS, SUBJECTS, type Room, type Subject } from "@/lib/exam";
import { WordImport } from "@/components/WordImport";
import { ImagePicker } from "@/components/ImagePicker";
import { MathPreview, RichText } from "@/components/RichText";
import { hasArabic } from "@/lib/arabic";
import { optionImagesColumn, useImageUrl } from "@/lib/question-images";
import { TeacherGate } from "@/components/TeacherGate";
import { useMyAccess, usePendingCount } from "@/lib/roles";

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
  component: GuruRoute,
});

function GuruRoute() {
  return <TeacherGate><GuruPage /></TeacherGate>;
}

const input = "mt-1 w-full rounded-xl border-2 border-input bg-background px-4 py-3 outline-none focus:border-ring";
const chip = (on: boolean) => `rounded-xl border-2 px-3 py-2 text-sm font-semibold ${on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`;

function GuruPage() {
  const { user } = Route.useRouteContext();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [grade, setGrade] = useState(1);
  const [room, setRoom] = useState<Room>("A");
  const [subject, setSubject] = useState<Subject>("bindo");
  const [q, setQ] = useState("");
  const [opts, setOpts] = useState(["", "", "", ""]);
  const [answer, setAnswer] = useState(0);
  const [multi, setMulti] = useState<number[]>([]);
  const [kind, setKind] = useState<"pg" | "mcma">("pg");
  const [image, setImage] = useState<string | null>(null);
  const [optImgs, setOptImgs] = useState(["", "", "", ""]);
  const [err, setErr] = useState<string | null>(null);
  const { data: access } = useMyAccess(user.id);
  const { data: pending = 0 } = usePendingCount(!!access?.isAdmin);

  const key = ["questions", grade, room, subject];
  const { data: list = [], isLoading } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await supabase.from("questions").select("*").eq("grade", grade).eq("room", room).eq("subject", subject).order("created_at");
      if (error) throw error;
      return data;
    },
  });

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!q.trim() && !image) return setErr("Isi pertanyaannya atau tambahkan gambar dulu.");
    if (opts.some((o, i) => !o.trim() && !optImgs[i])) return setErr("Isi keempat pilihan jawaban (teks atau gambar).");
    if (kind === "mcma" && multi.length === 0) return setErr("Tandai minimal satu jawaban benar.");
    const subjectName = SUBJECTS.find((s) => s.id === subject)?.name ?? subject;
    if (!confirm(`Simpan soal ini ke Kelas ${grade}${room} · ${subjectName}?\n\nJika kelas atau mapel salah, tekan Batal lalu ganti pilihan di atas.`)) return;
    const options = opts.map((o) => o.trim());
    const pics = { image_url: image, option_images: optionImagesColumn(optImgs, options.length) };
    const { error } = await supabase.from("questions").insert(
      kind === "pg"
        ? { grade, room, subject, kind, question: q.trim(), options, answer, ...pics }
        : { grade, room, subject, kind, question: q.trim(), options, answer: null, answers: [...multi].sort((a, b) => a - b), ...pics },
    );
    if (error) return setErr("Gagal menyimpan soal.");
    setQ(""); setOpts(["", "", "", ""]); setAnswer(0); setMulti([]); setImage(null); setOptImgs(["", "", "", ""]);
    qc.invalidateQueries({ queryKey: key });
  };

  const setPictures = async (id: string, patch: { image_url?: string | null; option_images?: string[] | null }) => {
    const { error } = await supabase.from("questions").update(patch).eq("id", id);
    if (error) { console.error(error); alert("Gambar gagal disimpan. Coba lagi."); }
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
        <Link to="/guru/nilai" className="rounded-xl bg-primary px-3 py-2 text-center text-sm font-semibold text-primary-foreground">Hasil ujian</Link>
        {access?.isAdmin && (
          <Link to="/guru/akun" className="rounded-xl bg-secondary px-3 py-2 text-center text-sm font-semibold text-secondary-foreground">
            Akun guru{pending > 0 && <span className="ml-1 rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground">{pending}</span>}
          </Link>
        )}
        <button onClick={signOut} className="rounded-xl border-2 border-border bg-card px-3 py-2 text-sm font-semibold">Keluar</button>
        </div>
      </header>

      <section className="space-y-3 rounded-3xl border-2 border-border bg-card p-5 shadow-pop">
        <p className="font-semibold">Kelas</p>
        <div className="grid grid-cols-6 gap-2">
          {GRADES.map((k) => <button key={k} onClick={() => setGrade(k)} className={chip(grade === k)}>{k}</button>)}
        </div>
        <p className="font-semibold">Ruang</p>
        <div className="grid grid-cols-4 gap-2">
          {ROOMS.map((r) => <button key={r} onClick={() => setRoom(r)} className={chip(room === r)}>{grade}{r}</button>)}
        </div>
        <p className="font-semibold">Mata pelajaran</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {SUBJECTS.map((s) => <button key={s.id} onClick={() => setSubject(s.id)} className={chip(subject === s.id)}>{s.name}</button>)}
        </div>
      </section>

      <WordImport grade={grade} room={room} subject={subject} userId={user.id} onSaved={() => qc.invalidateQueries({ queryKey: key })} />

      <form onSubmit={add} className="space-y-4 rounded-3xl border-2 border-border bg-card p-5 shadow-pop">
        <h2 className="text-xl font-bold">Tambah soal · Kelas {grade}{room}</h2>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setKind("pg")} className={chip(kind === "pg")}>Pilihan ganda</button>
          <button type="button" onClick={() => setKind("mcma")} className={chip(kind === "mcma")}>PG kompleks (MCMA)</button>
        </div>
        <label className="block font-semibold">Pertanyaan<textarea rows={3} dir="auto" value={q} onChange={(e) => setQ(e.target.value)} className={`${input} ${hasArabic(q) ? "font-arabic text-lg" : ""}`} /></label>
        <MathPreview text={q} />
        <p className="text-xs text-muted-foreground">Rumus: tulis di antara tanda $, mis. $\\frac{2}{5}$ (pecahan), $x^2$ (pangkat), $\\sqrt{9}$ (akar).</p>
        <ImagePicker path={image} onChange={setImage} userId={user.id} label="gambar soal" />
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">{kind === "pg" ? "Ketuk huruf untuk menandai jawaban benar." : "Ketuk semua huruf yang benar (bisa lebih dari satu). Nilai murid dihitung sebagian."}</p>
          {opts.map((o, i) => {
            const on = kind === "pg" ? answer === i : multi.includes(i);
            return (
            <div key={i} className="flex items-center gap-2">
              <button type="button" onClick={() => kind === "pg" ? setAnswer(i) : setMulti(on ? multi.filter((x) => x !== i) : [...multi, i])} aria-label={`Jawaban benar ${String.fromCharCode(65 + i)}`} aria-pressed={on}
                className={`h-11 w-11 shrink-0 ${kind === "pg" ? "rounded-full" : "rounded-lg"} border-2 font-bold ${on ? "border-success bg-success text-primary-foreground" : "border-border"}`}>
                {String.fromCharCode(65 + i)}
              </button>
              <input dir="auto" value={o} onChange={(e) => setOpts(opts.map((v, j) => (j === i ? e.target.value : v)))} placeholder={`Pilihan ${String.fromCharCode(65 + i)}`} className={`${input} mt-0 ${hasArabic(o) ? "font-arabic text-lg" : ""}`} />
              <ImagePicker small path={optImgs[i] || null} onChange={(p) => setOptImgs(optImgs.map((v, j) => (j === i ? p ?? "" : v)))} userId={user.id} label={`gambar pilihan ${String.fromCharCode(65 + i)}`} />
            </div>
            );
          })}
        </div>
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
              <p className="font-semibold">{n + 1}. <RichText text={it.question} /> {it.kind === "mcma" && <span className="ml-1 rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">MCMA</span>}{it.kind === "esai" && <span className="ml-1 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Esai · tidak dipakai lagi</span>}</p>
              {it.created_by === user.id && <button onClick={() => remove(it.id)} className="text-sm font-semibold text-destructive">Hapus</button>}
            </div>
            {it.created_by === user.id ? (
              <div className="mt-2"><ImagePicker path={it.image_url} onChange={(p) => setPictures(it.id, { image_url: p })} userId={user.id} label={`gambar soal ${n + 1}`} /></div>
            ) : it.image_url && <SavedImage path={it.image_url} alt={`Gambar soal ${n + 1}`} className="mt-2 h-32 max-w-xs" />}
            <ul className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
              {(it.options ?? []).map((o, i) => {
                const ok = it.kind === "mcma" ? (it.answers ?? []).includes(i) : i === it.answer;
                const imgs = it.option_images ?? (it.options ?? []).map(() => "");
                return (
                  <li key={i} className={`flex items-center gap-2 ${ok ? "font-bold text-success" : ""}`}>
                    <span className="min-w-0 flex-1">{String.fromCharCode(65 + i)}. <RichText text={o} />{ok && " ✓"}</span>
                    {it.created_by === user.id ? (
                      <ImagePicker small path={imgs[i] || null} onChange={(p) => setPictures(it.id, { option_images: optionImagesColumn(imgs.map((v, j) => (j === i ? p ?? "" : v)), imgs.length) })} userId={user.id} label={`gambar pilihan ${String.fromCharCode(65 + i)} soal ${n + 1}`} />
                    ) : imgs[i] && <SavedImage path={imgs[i]} alt={`Gambar pilihan ${String.fromCharCode(65 + i)}`} className="h-14 w-14" />}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </section>
    </main>
  );
}

function SavedImage({ path, alt, className }: { path: string; alt: string; className: string }) {
  const { data: url } = useImageUrl(path);
  return url ? <img src={url} alt={alt} className={`${className} rounded-xl border-2 border-border bg-muted object-contain`} /> : null;
}
