import { useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { uploadQuestionImage, useImageUrl } from "@/lib/question-images";

/** Add / change / remove one picture. `small` is for answer choices. */
export function ImagePicker({ path, onChange, userId, label, small = false, disabled = false }: {
  path: string | null | undefined; onChange: (path: string | null) => void; userId: string; label: string; small?: boolean; disabled?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { data: url } = useImageUrl(path);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setErr(null); setBusy(true);
    try {
      onChange(await uploadQuestionImage(file, userId));
    } catch (e) {
      console.error(e);
      setErr((e as Error).message === "not-image" ? "Pilih file gambar (JPG/PNG)." : "Gambar gagal diunggah. Coba lagi.");
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = "";
    }
  };

  const box = small ? "h-14 w-14" : "h-32 w-full max-w-xs";
  return (
    <div className={small ? "shrink-0" : "space-y-1"}>
      <input ref={ref} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      {path ? (
        <div className={`relative ${box}`}>
          <button type="button" disabled={disabled || busy} onClick={() => ref.current?.click()} aria-label={`Ganti ${label}`}
            className={`${box} overflow-hidden rounded-xl border-2 border-border bg-muted`}>
            {url ? <img src={url} alt={label} className="h-full w-full object-contain" /> : <span className="text-xs text-muted-foreground">Memuat…</span>}
          </button>
          <button type="button" disabled={disabled || busy} onClick={() => onChange(null)} aria-label={`Hapus ${label}`}
            className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-destructive text-destructive-foreground">
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <button type="button" disabled={disabled || busy} onClick={() => ref.current?.click()} aria-label={`Tambah ${label}`}
          className={`flex items-center justify-center gap-1 rounded-xl border-2 border-dashed border-primary bg-secondary font-semibold text-secondary-foreground disabled:opacity-60 ${small ? "h-11 w-11" : "px-3 py-2 text-sm"}`}>
          <ImagePlus className="h-5 w-5" />{!small && (busy ? "Mengunggah…" : "Tambah gambar")}
        </button>
      )}
      {err && <p className="text-xs font-semibold text-destructive">{err}</p>}
    </div>
  );
}
