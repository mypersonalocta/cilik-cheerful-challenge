import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { MAX_DOC_CHARS, type ImportResult } from "./import-soal";

const inputSchema = z.object({
  text: z.string().min(1).max(MAX_DOC_CHARS),
  kind: z.enum(["pg", "esai", "mc", "kategori"]),
  imageMap: z.record(z.string(), z.string()).optional(),
});

/**
 * Verifikasi bahwa pengguna yang mengimpor soal adalah Guru atau Administrator
 */
async function verifyTeacherOrAdmin() {
  const { getRequest } = await import("@tanstack/react-start/server");
  const req = getRequest();
  const authHeader = req?.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    throw new Error("Akses ditolak: Token autentikasi pengguna tidak ditemukan.");
  }
  const token = authHeader.replace("Bearer ", "").trim();
  const { getSupabaseAdmin } = await import("@/server/supabase-admin");
  const admin = getSupabaseAdmin();
  const { data: userAuth, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !userAuth?.user) {
    throw new Error("Akses ditolak: Sesi login kedaluwarsa atau tidak valid.");
  }
  const { data: profile } = await admin
    .from("profiles")
    .select("role")
    .eq("id", userAuth.user.id)
    .single();

  const userRole = (profile as any)?.role;
  if (!profile || (userRole !== "admin" && userRole !== "guru")) {
    throw new Error("Akses ditolak: Hanya Guru atau Administrator yang diizinkan mengimpor soal.");
  }
  return userAuth.user;
}

export const extractQuestionsFromWord = createServerFn({ method: "POST" })
  .validator((data: unknown) => inputSchema.parse(data))
  .handler(async ({ data }): Promise<ImportResult> => {
    await verifyTeacherOrAdmin();
    const { runExtraction } = await import("./import-soal.server");
    return runExtraction(data.text, data.kind, data.imageMap);
  });
