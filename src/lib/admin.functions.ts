import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Server Function: Membuat Akun Pengguna Baru (Guru/Pengawas/Admin)
 * Prioritas 1: Gunakan Supabase Admin Auth jika SERVICE_ROLE_KEY tersedia.
 * Prioritas 2 (Fallback): Gunakan SQL RPC `admin_create_user` langsung.
 */
export const adminCreateUserFn = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        email: z.string().email("Format email tidak valid"),
        password: z.string().min(6, "Password minimal 6 karakter"),
        fullName: z.string().min(1, "Nama lengkap wajib diisi"),
        role: z.enum(["admin", "guru", "pegawai"]),
      })
      .parse(data)
  )
  .handler(async ({ data }) => {
    const { getSupabaseAdmin } = await import("@/server/supabase-admin");
    const admin = getSupabaseAdmin();

    const hasServiceKey = Boolean(process.env["SUPABASE_SERVICE_ROLE_KEY"]);

    if (hasServiceKey) {
      try {
        const { data: newUser, error: authErr } = await admin.auth.admin.createUser({
          email: data.email.trim(),
          password: data.password,
          email_confirm: true,
          user_metadata: {
            full_name: data.fullName.trim(),
            role: data.role,
          },
        });

        if (!authErr && newUser?.user) {
          await admin.from("profiles").upsert({
            id: newUser.user.id,
            email: data.email.trim(),
            full_name: data.fullName.trim(),
            role: data.role,
            is_active: true,
          });
          return { success: true, userId: newUser.user.id };
        }
      } catch (err: any) {
        console.warn("Service role auth failed, trying RPC fallback:", err.message);
      }
    }

    // Fallback via database function (RPC)
    const { data: rpcUserId, error: rpcErr } = await admin.rpc("admin_create_user", {
      p_email: data.email.trim(),
      p_password: data.password,
      p_full_name: data.fullName.trim(),
      p_role: data.role,
    });

    if (rpcErr) {
      console.error("RPC admin_create_user error:", rpcErr);
      return { success: false, error: rpcErr.message };
    }

    return { success: true, userId: rpcUserId };
  });

/**
 * Server Function: Hapus Pengguna
 */
export const adminDeleteUserFn = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        userId: z.string().uuid(),
      })
      .parse(data)
  )
  .handler(async ({ data }) => {
    const { getSupabaseAdmin } = await import("@/server/supabase-admin");
    const admin = getSupabaseAdmin();

    const hasServiceKey = Boolean(process.env["SUPABASE_SERVICE_ROLE_KEY"]);

    if (hasServiceKey) {
      try {
        const { error: authErr } = await admin.auth.admin.deleteUser(data.userId);
        if (!authErr) {
          await admin.from("profiles").delete().eq("id", data.userId);
          return { success: true };
        }
      } catch (err) {
        console.warn("Service role delete failed, trying RPC fallback:", err);
      }
    }

    // Fallback via database function (RPC)
    const { error: rpcErr } = await admin.rpc("admin_delete_user", {
      p_user_id: data.userId,
    });

    if (rpcErr) {
      console.error("RPC admin_delete_user error:", rpcErr);
      return { success: false, error: rpcErr.message };
    }

    return { success: true };
  });

