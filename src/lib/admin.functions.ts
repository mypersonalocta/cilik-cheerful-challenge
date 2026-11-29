import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Helper Keamanan: Memverifikasi bahwa pemanggil adalah Administrator aktif
 */
async function verifyAdminAuth() {
  const { getRequest } = await import("@tanstack/react-start/server");
  const req = getRequest();
  const authHeader = req?.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    throw new Error("Akses ditolak: Token autentikasi tidak tersedia.");
  }
  const token = authHeader.replace("Bearer ", "").trim();
  const { getSupabaseAdmin } = await import("@/server/supabase-admin");
  const admin = getSupabaseAdmin();
  const { data: userAuth, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !userAuth?.user) {
    throw new Error("Akses ditolak: Sesi tidak sah.");
  }
  const { data: profile } = await (admin.from("profiles") as any)
    .select("role")
    .eq("id", userAuth.user.id)
    .single();
  if ((profile as { role?: string } | null)?.role !== "admin") {
    throw new Error("Akses ditolak: Hanya administrator yang diizinkan mengelola pengguna.");
  }
  return userAuth.user;
}

/**
 * Server Function: Membuat Akun Pengguna Baru (Guru/Pengawas/Admin)
 * Terproteksi: Hanya dapat dipanggil oleh sesi Administrator terautentikasi
 */
export const adminCreateUserFn = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        email: z.string().email("Format email tidak valid").max(100),
        password: z.string().min(6, "Password minimal 6 karakter").max(100),
        fullName: z.string().min(1, "Nama lengkap wajib diisi").max(120),
        role: z.enum(["admin", "guru", "pegawai"]),
      })
      .parse(data)
  )
  .handler(async ({ data }) => {
    // Verifikasi izin administrator pemanggil
    await verifyAdminAuth();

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
          await (admin.from("profiles") as any).upsert({
            id: newUser.user.id,
            email: data.email.trim(),
            full_name: data.fullName.trim(),
            role: data.role,
            is_active: true,
            must_change_password: true,
          });
          return { success: true, userId: newUser.user.id };
        }
      } catch (err: any) {
        console.warn("Service role auth failed, trying RPC fallback:", err.message);
      }
    }

    // Fallback via database function (RPC)
    const { data: rpcUserId, error: rpcErr } = await (admin.rpc as any)("admin_create_user", {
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
 * Terproteksi: Hanya dapat dipanggil oleh sesi Administrator terautentikasi
 */
export const adminDeleteUserFn = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        userId: z.string().uuid("ID Pengguna tidak valid"),
      })
      .parse(data)
  )
  .handler(async ({ data }) => {
    // Verifikasi izin administrator pemanggil
    await verifyAdminAuth();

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
    const { error: rpcErr } = await (admin.rpc as any)("admin_delete_user", {
      p_user_id: data.userId,
    });

    if (rpcErr) {
      console.error("RPC admin_delete_user error:", rpcErr);
      return { success: false, error: rpcErr.message };
    }

    return { success: true };
  });
