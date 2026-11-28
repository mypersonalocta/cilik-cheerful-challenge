import { supabase } from "@/integrations/supabase/client";

export type UserRole = "admin" | "guru" | "pegawai";

export interface CachedUserRoleInfo {
  role: UserRole;
  profile: any;
  user: any;
}

const ROLE_CACHE_TTL_MS = 15_000;
let _cachedRoleInfo: CachedUserRoleInfo | null = null;
let _cachedAt = 0;
let _inflightRolePromise: Promise<CachedUserRoleInfo | null> | null = null;
let _authListenerAttached = false;

export function clearCachedUserRole() {
  _cachedRoleInfo = null;
  _cachedAt = 0;
}

function attachAuthInvalidator() {
  if (_authListenerAttached || typeof window === "undefined") return;
  _authListenerAttached = true;
  supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT" || event === "SIGNED_IN" || event === "USER_UPDATED") {
      clearCachedUserRole();
    }
  });
}

/**
 * Mendapatkan role pengguna saat ini dari tabel profiles atau metadata
 * Menggunakan cache singkat 15 detik + deduplikasi request paralel agar tidak memanggil profiles berulang kali saat navigasi.
 */
export async function getCurrentUserRole(forceRefresh = false): Promise<CachedUserRoleInfo | null> {
  attachAuthInvalidator();

  if (!forceRefresh && _cachedRoleInfo && Date.now() - _cachedAt < ROLE_CACHE_TTL_MS) {
    return _cachedRoleInfo;
  }

  if (!forceRefresh && _inflightRolePromise) {
    return _inflightRolePromise;
  }

  const run = async (): Promise<CachedUserRoleInfo | null> => {
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData?.user) {
        clearCachedUserRole();
        return null;
      }

      const user = authData.user;

      // Cek tabel profiles dengan try/catch aman
      let profile: any = null;
      try {
        const { data } = await (supabase.from("profiles") as any)
          .select("*")
          .eq("id", user.id)
          .maybeSingle();
        profile = data;
      } catch (e) {
        console.warn("Gagal membaca profiles:", e);
      }

      // Role ditentukan dari profiles, atau metadata auth, default ke guru
      const metaRole = (user.user_metadata as Record<string, any> | undefined)?.["role"];
      const role: UserRole =
        profile?.role ||
        metaRole ||
        (user.email === "admin@sekolah.id" ? "admin" : "guru");

      const result: CachedUserRoleInfo = { role, profile, user };
      _cachedRoleInfo = result;
      _cachedAt = Date.now();
      return result;
    } catch (err) {
      console.error("Error in getCurrentUserRole:", err);
      return null;
    } finally {
      _inflightRolePromise = null;
    }
  };

  _inflightRolePromise = run();
  return _inflightRolePromise;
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

