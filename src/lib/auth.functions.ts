import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { TeacherUser } from "./auth.server";

const credentialsSchema = z.object({
  email: z.string().trim().email("Format email tidak valid.").toLowerCase(),
  password: z.string().min(6, "Kata sandi minimal 6 karakter.").max(128),
});

export type AuthActionResult =
  | { ok: true; user: TeacherUser }
  | { ok: false; error: string };

export const getCurrentTeacher = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ user: TeacherUser | null }> => {
    const { getSessionUser } = await import("./auth.server");
    return { user: getSessionUser() };
  },
);

export const signInTeacher = createServerFn({ method: "POST" })
  .validator((data: unknown) => credentialsSchema.parse(data))
  .handler(async ({ data }): Promise<AuthActionResult> => {
    const { ensureSchema, getDb } = await import("./db.server");
    const { verifyPassword, setSessionCookie } = await import("./auth.server");

    await ensureSchema();
    const sql = getDb();
    const rows = await sql<{ id: string; email: string; password_hash: string }[]>`
      SELECT id, email, password_hash
      FROM public.teachers
      WHERE email = ${data.email}
      LIMIT 1
    `;
    const teacher = rows[0];
    if (!teacher || !verifyPassword(data.password, teacher.password_hash)) {
      return { ok: false, error: "Email atau kata sandi salah." };
    }

    const user: TeacherUser = { id: teacher.id, email: teacher.email };
    setSessionCookie(user);
    return { ok: true, user };
  });

export const signUpTeacher = createServerFn({ method: "POST" })
  .validator((data: unknown) => credentialsSchema.parse(data))
  .handler(async ({ data }): Promise<AuthActionResult> => {
    const { ensureSchema, getDb } = await import("./db.server");
    const { hashPassword, setSessionCookie } = await import("./auth.server");

    await ensureSchema();
    const sql = getDb();
    const existing = await sql<{ id: string }[]>`
      SELECT id FROM public.teachers WHERE email = ${data.email} LIMIT 1
    `;
    if (existing.length > 0) {
      return { ok: false, error: "Email sudah terdaftar. Silakan masuk." };
    }

    const passwordHash = hashPassword(data.password);
    const inserted = await sql<{ id: string; email: string }[]>`
      INSERT INTO public.teachers (email, password_hash)
      VALUES (${data.email}, ${passwordHash})
      RETURNING id, email
    `;
    const teacher = inserted[0];
    if (!teacher) {
      return { ok: false, error: "Gagal membuat akun guru." };
    }

    const user: TeacherUser = { id: teacher.id, email: teacher.email };
    setSessionCookie(user);
    return { ok: true, user };
  });

export const signOutTeacher = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ ok: true }> => {
    const { clearSessionCookie } = await import("./auth.server");
    clearSessionCookie();
    return { ok: true };
  },
);
