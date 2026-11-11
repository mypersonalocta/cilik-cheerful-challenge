import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const IMAGE_BUCKET = "question-images";
const MAX_SIDE = 1200;

/** Shrink a photo so it loads fast on students' phones (max 1200px, JPEG). */
async function compress(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff"; // transparent PNGs get a white background, not black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("compress failed"))), "image/jpeg", 0.85));
}

/** Uploads to the private bucket under the teacher's folder; returns the storage path. */
export async function uploadQuestionImage(file: File, userId: string): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("not-image");
  const blob = await compress(file);
  const path = `${userId}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from(IMAGE_BUCKET).upload(path, blob, { contentType: "image/jpeg" });
  if (error) throw error;
  return path;
}

/** Temporary link so a signed-in teacher can see a picture. */
export function useImageUrl(path: string | null | undefined) {
  return useQuery({
    queryKey: ["question-image", path],
    enabled: !!path,
    staleTime: 50 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(IMAGE_BUCKET).createSignedUrl(path!, 60 * 60);
      if (error) throw error;
      return data.signedUrl;
    },
  });
}

/** option_images column value: null when no choice has a picture. */
export function optionImagesColumn(optionImages: string[] | undefined, count: number): string[] | null {
  const list = Array.from({ length: count }, (_, i) => optionImages?.[i] ?? "");
  return list.some(Boolean) ? list : null;
}
