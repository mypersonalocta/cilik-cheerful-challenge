import { supabase } from "@/integrations/supabase/client";

export type UserRole = "admin" | "guru" | "pegawai";

/**
 * Mendapatkan role pengguna saat ini dari tabel profiles atau metadata
 */
export async function getCurrentUserRole(): Promise<{
  role: UserRole;
  profile: any;
  user: any;
} | null> {
  try {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData?.user) return null;

    const user = authData.user;

    // Cek tabel profiles dengan try/catch aman
    let profile = null;
    try {
      const { data } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();
      profile = data;
    } catch (e) {
      console.warn("Gagal membaca profiles:", e);
    }

    // Role ditentukan dari profiles, atau metadata auth, default ke guru
    const role: UserRole =
      profile?.role ||
      user.user_metadata?.role ||
      (user.email === "admin@sekolah.id" ? "admin" : "guru");

    return { role, profile, user };
  } catch (err) {
    console.error("Error in getCurrentUserRole:", err);
    return null;
  }
}

/**
 * Menentukan halaman rute tujuan berdasarkan role
 */
export function getRedirectPathByRole(role: UserRole): string {
  switch (role) {
    case "admin":
      return "/admin";
    case "pegawai":
      return "/pengawas";
    case "guru":
    default:
      return "/guru";
  }
}

