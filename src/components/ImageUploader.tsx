import { useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { showError } from "@/lib/swal";

async function compressImageToBlob(file: File): Promise<{ blob: Blob; ext: string; contentType: string } | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        let width = img.width;
        let height = img.height;
        const maxDimension = 1200;

        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (blob) {
              resolve({ blob, ext: "webp", contentType: "image/webp" });
            } else {
              canvas.toBlob(
                (jpgBlob) =>
                  resolve(jpgBlob ? { blob: jpgBlob, ext: "jpg", contentType: "image/jpeg" } : null),
                "image/jpeg",
                0.82
              );
            }
          },
          "image/webp",
          0.82
        );
      };
      img.onerror = () => resolve(null);
      img.src = e.target?.result as string;
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

export async function processImageFile(file: File): Promise<string> {
  // 1. Kompres ringan ke WebP (kecuali GIF animasi) lalu unggah ke Supabase Storage (bucket exam-images)
  //    agar kolom questions.image_url hanya menyimpan URL pendek, bukan base64 besar di database.
  try {
    const compressed =
      file.type !== "image/gif" ? await compressImageToBlob(file) : null;
    const uploadBody: Blob | File = compressed ? compressed.blob : file;
    const ext = compressed ? compressed.ext : (file.name.split(".").pop() || "png");
    const contentType = compressed ? compressed.contentType : file.type || "image/png";
    const fileName = `img_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${ext}`;

    const { data, error } = await supabase.storage.from("exam-images").upload(fileName, uploadBody, {
      cacheControl: "31536000",
      contentType,
      upsert: true,
    });
    if (!error && data) {
      const {
        data: { publicUrl },
      } = supabase.storage.from("exam-images").getPublicUrl(fileName);
      if (publicUrl) return publicUrl;
    } else if (error) {
      console.warn("Gagal upload ke Supabase Storage exam-images, memakai fallback:", error.message);
    }
  } catch (err) {
    console.warn("Exception upload Supabase Storage, memakai fallback:", err);
  }

  // 2. Fallback cerdas: Kompresi gambar via HTML5 Canvas menjadi format WebP/JPEG ringan (~20-50KB)
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        let width = img.width;
        let height = img.height;
        const maxDimension = 1000;

        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(e.target?.result as string);
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        try {
          const dataUrl = canvas.toDataURL("image/webp", 0.8);
          resolve(dataUrl);
        } catch {
          resolve(canvas.toDataURL("image/jpeg", 0.8));
        }
      };
      img.onerror = () => reject(new Error("Gagal membaca file gambar."));
      img.src = e.target?.result as string;
    };
    reader.onerror = () => reject(new Error("Gagal membaca file."));
    reader.readAsDataURL(file);
  });
}

interface ImageUploaderProps {
  value?: string | null | undefined;
  onChange: (url: string | null) => void;
  label?: string;
  compact?: boolean;
  disabled?: boolean;
}

export function ImageUploader({
  value,
  onChange,
  label = "Unggah Gambar",
  compact = false,
  disabled = false,
}: ImageUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const handleImageFile = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      showError("Format Tidak Didukung", "Harap pilih atau tempel file gambar (JPG, PNG, WebP, GIF).");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      showError("Ukuran Terlalu Besar", "Ukuran gambar maksimal adalah 10 MB.");
      return;
    }

    setUploading(true);
    try {
      const url = await processImageFile(file);
      onChange(url);
    } catch (err: any) {
      console.error(err);
      showError("Gagal Memproses Gambar", err?.message || "Terjadi kesalahan saat memproses gambar.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await handleImageFile(file);
  };

  const handlePasteEvent = async (e: React.ClipboardEvent) => {
    if (disabled || uploading) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item && item.type.startsWith("image/")) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) await handleImageFile(file);
        return;
      }
    }
  };

  const handlePasteButtonClick = async () => {
    if (disabled || uploading) return;
    try {
      if (!navigator.clipboard || !navigator.clipboard.read) {
        showError("Gunakan Ctrl+V", "Browser Anda tidak mendukung tombol tempel otomatis. Klik kotak gambar lalu tekan Ctrl+V.");
        return;
      }
      const clipboardItems = await navigator.clipboard.read();
      for (const item of clipboardItems) {
        const imgType = item.types.find((t) => t.startsWith("image/"));
        if (imgType) {
          const blob = await item.getType(imgType);
          const ext = imgType.split("/")[1] || "png";
          const file = new File([blob], `pasted_${Date.now()}.${ext}`, { type: imgType });
          await handleImageFile(file);
          return;
        }
      }
      showError("Clipboard Kosong", "Tidak ada gambar di clipboard. Salin gambar terlebih dahulu (Copy / Screenshot), lalu tempel.");
    } catch {
      showError("Gunakan Ctrl+V", "Izin clipboard diblokir browser. Klik area kotak gambar lalu tekan Ctrl+V (atau Cmd+V) untuk menempel gambar.");
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled || uploading) return;
    const file = e.dataTransfer?.files?.[0];
    if (file) await handleImageFile(file);
  };

  if (compact) {
    return (
      <div
        className="flex items-center gap-1.5"
        tabIndex={0}
        onPaste={handlePasteEvent}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFileChange}
          disabled={disabled || uploading}
        />

        {value ? (
          <div className="relative group shrink-0">
            <img
              src={value}
              alt="Opsi"
              className="h-10 w-10 rounded-lg object-cover border-2 border-primary shadow-sm bg-muted"
            />
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(null)}
              className="absolute -top-1.5 -right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold shadow hover:scale-110 transition-transform"
              title="Hapus gambar opsi"
            >
              ✕
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={disabled || uploading}
              onClick={() => fileInputRef.current?.click()}
              className={`flex h-10 items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50 ${
                isDragging ? "border-primary bg-primary/10" : "border-input bg-background"
              }`}
              title={`${label} (klik untuk pilih file atau Ctrl+V)`}
            >
              {uploading ? (
                <span className="h-3.5 w-3.5 rounded-full border-2 border-primary border-t-transparent animate-spin" />
              ) : (
                <>
                  <svg className="w-4 h-4 text-primary" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H3.75A1.5 1.5 0 0 0 2.25 6v12a1.5 1.5 0 0 0 1.5 1.5Zm10.5-11.25h.008v.008h-.008V8.25Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" />
                  </svg>
                  <span>Gambar</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={disabled || uploading}
              onClick={handlePasteButtonClick}
              className="flex h-10 items-center rounded-xl border border-input bg-background px-2 text-xs font-semibold text-primary hover:bg-primary/10 disabled:opacity-50"
              title="Tempel gambar dari clipboard (Ctrl+V)"
            >
              Tempel
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="space-y-2 outline-none"
      tabIndex={0}
      onPaste={handlePasteEvent}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
        disabled={disabled || uploading}
      />

      {value ? (
        <div className="relative rounded-2xl border-2 border-border bg-muted/40 p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-muted-foreground">{label} Terpasang:</span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(null)}
              className="text-xs font-semibold text-destructive hover:underline"
            >
              Hapus Gambar
            </button>
          </div>
          <div className="overflow-hidden rounded-xl bg-card border border-border flex justify-center max-h-56">
            <img
              src={value}
              alt="Gambar Soal"
              className="max-h-56 w-auto object-contain rounded-xl"
            />
          </div>
        </div>
      ) : (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-dashed px-4 py-3 text-xs transition-all ${
            isDragging
              ? "border-primary bg-primary/10"
              : "border-input bg-muted/30 hover:border-primary/60 focus-within:border-primary"
          }`}
        >
          {uploading ? (
            <span className="flex w-full items-center justify-center gap-2 font-bold text-muted-foreground py-1">
              <span className="h-3.5 w-3.5 rounded-full border-2 border-primary border-t-transparent animate-spin" />
              Memproses gambar...
            </span>
          ) : (
            <>
              <button
                type="button"
                disabled={disabled || uploading}
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-2 font-bold text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                <svg className="w-4 h-4 text-primary shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H3.75A1.5 1.5 0 0 0 2.25 6v12a1.5 1.5 0 0 0 1.5 1.5Zm10.5-11.25h.008v.008h-.008V8.25Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" />
                </svg>
                <span>+ {label}</span>
              </button>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-muted-foreground hidden sm:inline">
                  atau tempel (Ctrl+V) / seret gambar
                </span>
                <button
                  type="button"
                  disabled={disabled || uploading}
                  onClick={handlePasteButtonClick}
                  className="rounded-xl border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-bold text-primary hover:bg-primary/20 transition disabled:opacity-50"
                >
                  Tempel Gambar
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
