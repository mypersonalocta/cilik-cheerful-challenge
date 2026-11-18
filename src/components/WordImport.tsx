import { useRef, useState } from "react";
import { MathPreview } from "@/components/RichText";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { SUBJECTS, type Room, type Subject } from "@/lib/exam";
import { extractQuestionsFromFile } from "@/lib/import-soal.functions";
import { htmlToMarkedText, isDraftReady, MAX_DOC_CHARS, MAX_PDF_BYTES, type DraftQuestion, type ImportKind } from "@/lib/import-soal";
import { optionImagesColumn } from "@/lib/question-images";
import { ImagePicker } from "@/components/ImagePicker";
import { hasArabic } from "@/lib/arabic";

const input = "w-full rounded-xl border-2 border-input bg-background px-3 py-2 outline-none focus:border-ring";
const chip = (on: boolean) => `rounded-xl border-2 px-3 py-2 text-sm font-semibold ${on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`;
const letter = (i: number) => String.fromCharCode(65 + i);
const arabicInput = (t: string) => (hasArabic(t) ? "font-arabic text-lg" : "");

function readBase64(file: File): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",")[1] ?? "");
    r.onerror = () => rej(r.error);
    r.readAsDataURL(file);
  });
}

export function WordImport({ grade, room, subject, userId, onSaved }: { grade: number; room: Room; subject: Subject; userId: string; onSaved: () => void }) {
  const extract = useServerFn(extractQuestionsFromFile);
  const fileRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<ImportKind>("pg");
  const [busy, setBusy] = useState<"read" | "save" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [drafts, setDrafts] = useState<DraftQuestion[] | null>(null);
  const [draftKind, setDraftKind] = useState<ImportKind>("pg");
  const subjectName = SUBJECTS.find((s) => s.id === subject)?.name ?? subject;

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setErr(null); setMsg(null); setDrafts(null);
    const name = file.name.toLowerCase();
    const isPdf = name.endsWith(".pdf");
    if (!isPdf && !name.endsWith(".docx")) {
      setErr("Hanya file Word .docx atau PDF yang bisa diunggah. Simpan ulang file .doc sebagai .docx.");
      return;
    }
    if (isPdf && file.size > MAX_PDF_BYTES) { setErr("File PDF terlalu besar (maksimal 8 MB). Bagi menjadi beberapa file."); return; }
    setFileName(file.name);
    setBusy("read");
    try {
      let res;
      if (isPdf) {
        res = await extract({ data: { kind, pdf: { name: file.name, base64: await readBase64(file) } } });
      } else {
        const mammoth = await import("mammoth");
        const { value: html } = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
        const text = htmlToMarkedText(html);
        if (!text) { setErr("File Word ini kosong atau hanya berisi gambar."); return; }
        if (text.length > MAX_DOC_CHARS) { setErr("File terlalu panjang. Bagi menjadi beberapa file yang lebih kecil."); return; }
        res = await extract({ data: { kind, text } });
      }
      if (res.error) { setErr(res.error); return; }
      setDraftKind(kind);
      setDrafts(res.questions);
    } catch (e) {
      console.error(e);
      setErr("Gagal membaca file. Pastikan file tidak rusak, lalu coba lagi.");
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const update = (i: number, patch: Partial<DraftQuestion>) =>
    setDrafts((d) => d && d.map((q, j) => (j === i ? { ...q, ...patch } : q)));

  const ready = drafts?.filter((d) => isDraftReady(d, draftKind)).length ?? 0;
  const missing = (drafts?.length ?? 0) - ready;

  const saveAll = async () => {
    if (!drafts?.length) return;
    if (missing > 0) { setErr(`${missing} soal belum lengkap (kunci jawaban atau pilihan kosong). Lengkapi atau hapus dulu.`); return; }
    if (!confirm(`Simpan ${drafts.length} soal ke Kelas ${grade}${room} · ${subjectName}?\n\nJika kelas atau mapel salah, tekan Batal lalu ganti pilihan di atas.`)) return;
    setErr(null); setBusy("save");
    const rows = drafts.map((d) => {
      const base = { grade, room, subject, question: d.question.trim(), options: d.options.map((o) => o.trim()), image_url: d.image ?? null, option_images: optionImagesColumn(d.optionImages, d.options.length) };
      return draftKind === "pg"
        ? { ...base, kind: "pg", answer: d.answers[0] ?? null, answers: null }
        : { ...base, kind: "mcma", answer: null, answers: d.answers };
    });
    const { error } = await supabase.from("questions").insert(rows);
    setBusy(null);
    if (error) { console.error(error); setErr("Gagal menyimpan soal. Coba lagi."); return; }
    setMsg(`${rows.length} soal berhasil ditambahkan ke Kelas ${grade}${room} · ${subjectName}.`);
    setDrafts(null);
    onSaved();
  };

  return (
    <section className="space-y-4 rounded-3xl border-2 border-border bg-card p-5 shadow-pop">
      <div>
        <h2 className="text-xl font-bold">Unggah soal dari Word atau PDF</h2>
        <p className="text-sm text-muted-foreground">
          Soal akan masuk ke <b>Kelas {grade}{room} · {subjectName}</b>. Satu file untuk satu jenis soal. Format bebas, termasuk soal berbahasa Arab — AI akan membaca soal, pilihan, dan kunci jawaban di file. Gambar bisa ditambahkan saat memeriksa.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={!!busy} onClick={() => setKind("pg")} className={chip(kind === "pg")}>File pilihan ganda</button>
        <button type="button" disabled={!!busy} onClick={() => setKind("mcma")} className={chip(kind === "mcma")}>File PG kompleks (MCMA)</button>
      </div>
      <input ref={fileRef} type="file" accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      <button type="button" disabled={!!busy} onClick={() => fileRef.current?.click()}
        className="w-full rounded-2xl border-2 border-dashed border-primary bg-secondary px-6 py-5 font-bold text-secondary-foreground disabled:opacity-60">
        {busy === "read" ? `Membaca ${fileName}… (bisa sampai 1–2 menit)` : "📄 Pilih file Word (.docx) atau PDF"}
      </button>
      {err && <p className="text-sm font-semibold text-destructive">{err}</p>}
      {msg && <p className="rounded-xl bg-secondary p-3 text-sm font-semibold text-secondary-foreground">{msg}</p>}

      {drafts && (
        <div className="space-y-3">
          <div className="rounded-xl bg-muted p-3 text-sm">
            <p className="font-semibold">Ditemukan {drafts.length} soal dari {fileName}.</p>
            <p className="text-muted-foreground">Periksa dan perbaiki bila perlu, lalu simpan.{missing > 0 && <span className="font-semibold text-destructive"> {missing} soal belum punya kunci jawaban — ketuk {draftKind === "pg" ? "huruf yang benar" : "semua huruf yang benar"}.</span>}</p>
          </div>
          {drafts.map((d, i) => {
            const ok = isDraftReady(d, draftKind);
            const optImgs = d.optionImages ?? d.options.map(() => "");
            return (
              <div key={i} className={`space-y-2 rounded-2xl border-2 p-3 ${ok ? "border-border" : "border-destructive"}`}>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                  <p className="font-bold">Soal {i + 1}</p>
                  <button type="button" onClick={() => setDrafts(drafts.filter((_, j) => j !== i))} className="text-sm font-semibold text-destructive">Hapus</button>
                </div>
                <textarea rows={2} dir="auto" value={d.question} onChange={(e) => update(i, { question: e.target.value })} className={`${input} ${arabicInput(d.question)}`} aria-label={`Pertanyaan soal ${i + 1}`} />
                <MathPreview text={d.question} />
                <ImagePicker path={d.image} onChange={(p) => update(i, { image: p })} userId={userId} label={`gambar soal ${i + 1}`} />
                {draftKind === "mcma" && <p className="text-xs text-muted-foreground">Ketuk semua huruf yang benar (bisa lebih dari satu).</p>}
                {d.options.map((o, k) => {
                  const on = d.answers.includes(k);
                  const toggle = () => update(i, { answers: draftKind === "pg" ? [k] : on ? d.answers.filter((x) => x !== k) : [...d.answers, k].sort((a, b) => a - b) });
                  return (
                  <div key={k} className="space-y-1">
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={toggle} aria-label={`Soal ${i + 1}: jawaban benar ${letter(k)}`} aria-pressed={on}
                      className={`h-10 w-10 shrink-0 ${draftKind === "pg" ? "rounded-full" : "rounded-lg"} border-2 font-bold ${on ? "border-success bg-success text-primary-foreground" : "border-border"}`}>
                      {letter(k)}
                    </button>
                    <input dir="auto" value={o} onChange={(e) => update(i, { options: d.options.map((v, j) => (j === k ? e.target.value : v)) })} className={`${input} ${arabicInput(o)}`} aria-label={`Soal ${i + 1} pilihan ${letter(k)}`} />
                    <ImagePicker small path={optImgs[k] || null} onChange={(p) => update(i, { optionImages: optImgs.map((v, j) => (j === k ? p ?? "" : v)) })} userId={userId} label={`gambar pilihan ${letter(k)} soal ${i + 1}`} />
                  </div>
                  {/\$[^$]+\$/.test(o) && <div className="pl-12"><MathPreview text={o} /></div>}
                  </div>
                  );
                })}
              </div>
            );
          })}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => { setDrafts(null); setErr(null); }} className="rounded-2xl border-2 border-border bg-card px-4 py-3 font-bold">Batal</button>
            <button type="button" disabled={busy === "save" || drafts.length === 0} onClick={saveAll}
              className="rounded-2xl bg-accent px-4 py-3 font-bold text-accent-foreground shadow-pop disabled:opacity-60">
              {busy === "save" ? "Menyimpan…" : `Simpan ${drafts.length} soal`}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
