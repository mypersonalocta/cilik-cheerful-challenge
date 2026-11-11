import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import hero from "@/assets/exam-classroom.jpg";
import logo from "@/assets/logo-sekolah.png";
import { EXAM_MINUTES, ROOMS, SUBJECTS, type Room, type Answer, type Subject } from "@/lib/exam";
import { loadExam, submitExam, type ExamQuestion } from "@/lib/exam.functions";
import { RichText } from "@/components/RichText";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Ujian Ceria Cilik — Simulasi UAS SD" },
      { name: "description", content: "Simulasi ujian akhir semester untuk siswa SD kelas 1–6." },
      { property: "og:title", content: "Ujian Ceria Cilik — Simulasi UAS SD" },
      { property: "og:description", content: "Latihan ujian akhir semester yang tenang dan menyenangkan." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

const btn = "rounded-2xl px-6 py-3 font-bold shadow-pop transition active:translate-y-1 active:shadow-none disabled:opacity-50";
const chip = (on: boolean) =>
  `rounded-2xl border-2 px-4 py-3 text-left font-semibold transition ${on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:border-primary"}`;

function Index() {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [name, setName] = useState("");
  const [no, setNo] = useState("");
  const [kelas, setKelas] = useState<number | null>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const [subject, setSubject] = useState<Subject | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [essays, setEssays] = useState<string[]>([]);
  const [idx, setIdx] = useState(0);
  const [left, setLeft] = useState(EXAM_MINUTES * 60);

  const [qs, setQs] = useState<ExamQuestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ correct: number; total: number; value: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (step !== 3) return;
    const t = setInterval(() => setLeft((s) => (s <= 1 ? 0 : s - 1)), 1000);
    return () => clearInterval(t);
  }, [step]);

  const start = async () => {
    if (!subject || !kelas || !room) return;
    setLoading(true);
    setErr(null);
    let list: ExamQuestion[];
    try {
      list = await loadExam({ data: { grade: kelas, room, subject } });
    } catch {
      setLoading(false);
      return setErr("Soal tidak bisa dimuat. Periksa internet lalu coba lagi.");
    }
    setLoading(false);
    setResult(null);
    setQs(list);
    setAnswers(list.map(() => null));
    setEssays(list.map(() => ""));
    setIdx(0);
    setLeft(EXAM_MINUTES * 60);
    setStep(3);
  };
  const finish = async () => {
    setStep(4);
    setErr(null);
    try {
      const r = await submitExam({ data: {
        grade: kelas!, room: room!, subject: subject!, studentName: name.trim(), studentNo: no.trim(),
        questionIds: qs.flatMap((q) => (q.id ? [q.id] : [])), answers,
      } });
      setResult(r);
    } catch (e) {
      console.error("Gagal mengirim hasil", e);
      setErr("Nilai tidak bisa dihitung. Periksa internet lalu ulangi simulasi.");
    }
  };
  const reset = () => { setStep(1); setSubject(null); setKelas(null); setRoom(null); setResult(null); setErr(null); };

  useEffect(() => { if (step === 3 && left === 0) finish(); }, [left, step]); // eslint-disable-line react-hooks/exhaustive-deps

  const essayCount = 0;
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");

  return (
    <main className="min-h-screen">
      <header className="border-b-4 border-primary bg-card px-4 py-3">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <img src={logo} alt="SD Hj. Isriati Baiturrahman 2" className="h-10 w-auto min-w-0 md:h-14" />
          <Link to="/guru" className="shrink-0 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Masuk guru</Link>
        </div>
      </header>
      <div className="px-4 py-6 md:py-12">
      <div className="mx-auto grid max-w-6xl gap-8 lg:grid-cols-2 lg:items-start">
        <section className="space-y-5">
          <div className="flex items-center justify-between gap-3">
          <span className="inline-block rounded-full bg-secondary px-4 py-1 text-sm font-bold text-secondary-foreground">
            SIMULASI UAS
          </span>
          </div>
          <h1 className="text-3xl font-bold leading-tight md:text-5xl">Siap menghadapi ujian akhir semester?</h1>
          <p className="text-lg text-muted-foreground">
            Isi data peserta, pilih kelas dan mata pelajaran. Yuk, kerjakan dengan tenang dan percaya diri!
          </p>
          <div className="flex flex-wrap gap-2 text-sm font-semibold">
            {["Kelas 1–6", `Waktu ${EXAM_MINUTES} menit`, "Soal dari guru"].map((t) => (
              <span key={t} className="rounded-full border-2 border-border bg-card px-3 py-1">{t}</span>
            ))}
          </div>
          <img src={hero} width={1280} height={896} alt="Murid-murid sedang mengerjakan ujian di kelas" className="w-full rounded-3xl shadow-pop max-h-56 object-cover md:max-h-none" />
        </section>

        <section className="rounded-3xl border-2 border-border bg-card p-6 shadow-pop md:p-8">
          {step < 4 && <p className="text-sm font-bold text-accent">Langkah {step} dari 3</p>}

          {step === 1 && (
            <div className="mt-2 space-y-5">
              <div>
                <h2 className="text-2xl font-bold">Data peserta</h2>
                <p className="text-muted-foreground">Pastikan nama dan nomor peserta sudah benar.</p>
              </div>
              <label className="block font-semibold">Nama lengkap
                <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-xl border-2 border-input bg-background px-4 py-3 outline-none focus:border-ring" />
              </label>
              <label className="block font-semibold">Nomor peserta
                <input value={no} onChange={(e) => setNo(e.target.value)} className="mt-1 w-full rounded-xl border-2 border-input bg-background px-4 py-3 outline-none focus:border-ring" />
              </label>
              <div>
                <p className="mb-2 font-semibold">Pilih kelas</p>
                <div className="grid grid-cols-3 gap-2">
                  {[1, 2, 3, 4, 5, 6].map((k) => (
                    <button key={k} onClick={() => setKelas(k)} className={chip(kelas === k)}>Kelas {k}</button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-2 font-semibold">Pilih ruang</p>
                <div className="grid grid-cols-4 gap-2">
                  {ROOMS.map((r) => (
                    <button key={r} onClick={() => setRoom(r)} className={chip(room === r)}>{kelas ?? ""}{r}</button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-2 font-semibold">Pilih mata pelajaran</p>
                <div className="grid grid-cols-2 gap-2">
                  {SUBJECTS.map((s) => (
                    <button key={s.id} onClick={() => setSubject(s.id)} className={chip(subject === s.id)}>
                      {s.name}<span className="block text-sm font-normal opacity-80">{s.desc}</span>
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-xs text-muted-foreground">Data hanya digunakan untuk simulasi ini.</p>
              <button disabled={!name.trim() || !no.trim() || !kelas || !room || !subject} onClick={() => setStep(2)} className={`${btn} w-full bg-primary text-primary-foreground`}>
                Lanjut ke aturan
              </button>
            </div>
          )}

          {step === 2 && (
            <div className="mt-2 space-y-5">
              <h2 className="text-2xl font-bold">Aturan ujian</h2>
              <ul className="space-y-2">
                {[`Waktu mengerjakan ${EXAM_MINUTES} menit.`, "Pilihan ganda: pilih satu jawaban yang paling tepat.", "PG kompleks: pilih semua jawaban yang benar (bisa lebih dari satu).", "Kamu boleh kembali ke soal sebelumnya.", "Ujian otomatis selesai saat waktu habis.", "Berdoalah sebelum mulai, ya!"].map((r, i) => (
                  <li key={r} className="flex gap-3 rounded-xl bg-muted p-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary font-bold text-secondary-foreground">{i + 1}</span>{r}
                  </li>
                ))}
              </ul>
              {err && <p className="text-sm font-semibold text-destructive">{err}</p>}
              <div className="flex gap-3">
                <button onClick={() => setStep(1)} className={`${btn} border-2 border-border bg-card`}>Kembali</button>
                <button disabled={loading} onClick={start} className={`${btn} flex-1 bg-accent text-accent-foreground`}>{loading ? "Menyiapkan soal…" : "Mulai ujian"}</button>
              </div>
            </div>
          )}

          {step === 3 && qs[idx] && (
            <div className="mt-2 space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-2xl font-bold">Soal {idx + 1} / {qs.length}</h2>
                <span className={`rounded-full px-4 py-1 font-bold ${left < 60 ? "bg-destructive text-destructive-foreground" : "bg-secondary text-secondary-foreground"}`}>⏱ {mm}:{ss}</span>
              </div>
              <div className="flex gap-1">
                {qs.map((_, i) => (
                  <button key={i} onClick={() => setIdx(i)} aria-label={`Soal ${i + 1}`} className={`h-2 flex-1 rounded-full ${i === idx ? "bg-accent" : (Array.isArray(answers[i]) ? (answers[i] as number[]).length > 0 : answers[i] !== null) || essays[i]?.trim() ? "bg-primary" : "bg-muted"}`} />
                ))}
              </div>
              {qs[idx].image && <img src={qs[idx].image!} alt={`Gambar soal ${idx + 1}`} className="max-h-72 w-full rounded-2xl border-2 border-border bg-card object-contain" />}
              {qs[idx].q && <p className="text-lg font-semibold"><RichText text={qs[idx].q} /></p>}
              {qs[idx].kind === "mcma" && <p className="rounded-xl bg-secondary px-3 py-2 text-sm font-semibold text-secondary-foreground">Pilih semua jawaban yang benar — bisa lebih dari satu.</p>}
              <div className="grid gap-2">
                {qs[idx].kind === "esai" ? (
                  <textarea rows={6} value={essays[idx]} onChange={(e) => setEssays((a) => a.map((v, j) => (j === idx ? e.target.value : v)))}
                    placeholder="Tulis jawabanmu di sini…" className="w-full rounded-2xl border-2 border-input bg-background p-4 outline-none focus:border-ring" />
                ) : qs[idx].kind === "mcma" ? qs[idx].options.map((o, i) => {
                  const cur = answers[idx];
                  const picked = Array.isArray(cur) ? cur : [];
                  const on = picked.includes(i);
                  return (
                    <button key={i} role="checkbox" aria-checked={on} onClick={() => setAnswers((a) => a.map((v, j) => (j === idx ? (on ? picked.filter((x) => x !== i) : [...picked, i]) : v)))} className={`flex items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left font-semibold transition ${on ? "border-primary bg-secondary text-secondary-foreground" : "border-border bg-card hover:border-primary"}`}>
                      <span aria-hidden className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[5px] border-2 ${on ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground bg-background"}`}>
                        {on && <Check className="h-5 w-5" strokeWidth={3.5} />}
                      </span>
                      <OptionBody letter={String.fromCharCode(65 + i)} text={o} image={qs[idx]!.optionImages?.[i] ?? null} />
                    </button>
                  );
                }) : qs[idx].options.map((o, i) => (
                  <button key={i} onClick={() => setAnswers((a) => a.map((v, j) => (j === idx ? i : v)))} className={`${chip(answers[idx] === i)} flex items-center gap-3`}>
                    <OptionBody letter={String.fromCharCode(65 + i)} text={o} image={qs[idx]!.optionImages?.[i] ?? null} />
                  </button>
                ))}
              </div>
              <div className="flex gap-3">
                <button disabled={idx === 0} onClick={() => setIdx(idx - 1)} className={`${btn} border-2 border-border bg-card`}>Sebelumnya</button>
                {idx < qs.length - 1 ? (
                  <button onClick={() => setIdx(idx + 1)} className={`${btn} flex-1 bg-primary text-primary-foreground`}>Berikutnya</button>
                ) : (
                  <button onClick={finish} className={`${btn} flex-1 bg-accent text-accent-foreground`}>Selesai</button>
                )}
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5 text-center">
              <h2 className="text-2xl font-bold">Hebat, {name}! 🎉</h2>
              <p className="text-muted-foreground">No. {no} · Kelas {kelas}{room} · {SUBJECTS.find((s) => s.id === subject)?.name}</p>
              <div className="mx-auto flex h-36 w-36 items-center justify-center rounded-full bg-secondary text-5xl font-bold text-secondary-foreground shadow-pop font-display">
                {result ? (result.total ? result.value : "—") : err ? "!" : "…"}
              </div>
              {err && <p className="rounded-xl bg-muted p-3 text-sm font-semibold text-destructive">{err}</p>}
              {!result && !err && <p className="text-muted-foreground">Menghitung nilai…</p>}
              {result && <p className="font-semibold">Benar penuh {result.correct} dari {result.total} soal</p>}
              {qs.some((q) => q.kind === "mcma") && <p className="text-sm text-muted-foreground">Soal PG kompleks tetap mendapat nilai sebagian jika sebagian jawabannya benar.</p>}
              {essayCount > 0 && <p className="rounded-xl bg-muted p-3 text-sm">Ada {essayCount} soal esai yang akan dinilai oleh guru. Nilai akhir menyusul.</p>}
              {result && <p className="text-muted-foreground">{result.value >= 80 ? "Luar biasa! Pertahankan ya." : result.value >= 60 ? "Bagus! Terus berlatih." : "Jangan menyerah, ayo coba lagi!"}</p>}
              <button onClick={reset} className={`${btn} w-full bg-primary text-primary-foreground`}>Ulangi simulasi</button>
            </div>
          )}
        </section>
      </div>
      </div>
    </main>
  );
}

function OptionBody({ letter, text, image }: { letter: string; text: string; image?: string | null }) {
  return (
    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
      <span>{letter}.</span>
      {image && <img src={image} alt={`Gambar pilihan ${letter}`} className="h-24 w-24 rounded-xl border-2 border-border bg-card object-contain" />}
      {text && <span className="min-w-0"><RichText text={text} /></span>}
    </span>
  );
}
