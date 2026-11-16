import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MAX_DOC_CHARS, type ImportResult } from "./import-soal";

const inputSchema = z.object({
  text: z.string().min(1).max(MAX_DOC_CHARS),
  kind: z.enum(["pg", "esai", "mc", "kategori"]),
  imageMap: z.record(z.string(), z.string()).optional(),
});

export const extractQuestionsFromWord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => inputSchema.parse(data))
  .handler(async ({ data }): Promise<ImportResult> => {
    const { runExtraction } = await import("./import-soal.server");
    return runExtraction(data.text, data.kind, data.imageMap);
  });
