import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MAX_DOC_CHARS, normalizeQuestions, type DraftQuestion } from "./import-soal";

const inputSchema = z.object({
  text: z.string().min(1).max(MAX_DOC_CHARS),
  kind: z.enum(["pg", "esai"]),
});

export type ImportResult = { questions: DraftQuestion[]; error: string | null };

export const extractQuestionsFromWord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => inputSchema.parse(data))
  .handler(async ({ data }): Promise<ImportResult> => {
    const { runExtraction } = await import("./import-soal.server");
    return runExtraction(data.text, data.kind);
  });
