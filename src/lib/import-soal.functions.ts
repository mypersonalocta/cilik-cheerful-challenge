import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MAX_DOC_CHARS, MAX_PDF_BYTES, type ImportResult } from "./import-soal";

const inputSchema = z.object({
  kind: z.enum(["pg", "mcma"]),
  text: z.string().min(1).max(MAX_DOC_CHARS).optional(),
  pdf: z.object({
    name: z.string().min(1).max(200),
    base64: z.string().min(1).max(Math.ceil((MAX_PDF_BYTES * 4) / 3) + 8),
  }).optional(),
}).refine((d) => !!d.text !== !!d.pdf, "Kirim teks Word atau PDF, salah satu.");

/** Teacher-only: AI reads a Word (as text) or PDF file and returns draft questions for review. */
export const extractQuestionsFromFile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => inputSchema.parse(data))
  .handler(async ({ data }): Promise<ImportResult> => {
    const { runExtraction } = await import("./import-soal.server");
    return runExtraction(data.pdf ? { pdf: data.pdf } : { text: data.text! }, data.kind);
  });
