import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { getCurrentUserRole } from "@/lib/role-redirect";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { showSuccess, showError } from "@/lib/swal";
import { useSessionTimeout } from "@/hooks/use-session-timeout";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const roleInfo = await getCurrentUserRole();
    if (!roleInfo?.user) throw redirect({ to: "/auth" });
    return { user: roleInfo.user, role: roleInfo.role, profile: roleInfo.profile };
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const context = Route.useRouteContext() as { profile: any; user: any };
  const [profile, setProfile] = useState<any>(context.profile);
  const [user, setUser] = useState<any>(context.user);
  const [mustChange, setMustChange] = useState<boolean>(Boolean(context.profile?.must_change_password));
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Monitor idle activity: logout otomatis jika tidak ada aktivitas selama 15 menit
  useSessionTimeout();

  // Periksa langsung ke database profiles saat layout di-mount di browser
  useEffect(() => {
    async function checkStatus() {
      try {
        const { data: authData } = await supabase.auth.getUser();
        if (!authData?.user) return;
        setUser(authData.user);

        const { data: prof, error } = await (supabase
          .from("profiles") as any)
          .select("*")
          .eq("id", authData.user.id)
          .maybeSingle();

        if (prof) {
          setProfile(prof);
          setMustChange(Boolean(prof.must_change_password));
        }
      } catch (e) {
        console.error("Gagal memeriksa status profil:", e);
      }
    }
    checkStatus();
  }, []);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (newPassword.length < 6) {
      setErrorMsg("Kata sandi baru minimal 6 karakter.");
      return;
    }

    if (newPassword === "isbalms") {
      setErrorMsg("Kata sandi baru tidak boleh sama dengan kata sandi default (isbalms).");
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMsg("Konfirmasi kata sandi tidak cocok.");
      return;
    }

    setLoading(true);
    try {
      // 1. Perbarui password di Auth Supabase
      const { error: authError } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (authError) {
        throw authError;
      }

      // 2. Tandai must_change_password = false di profiles via RPC
      const { error: rpcError } = await supabase.rpc("complete_forced_password_change");

      if (rpcError) {
        console.warn("RPC complete_forced_password_change gagal, mencoba update langsung:", rpcError);
        // Fallback update tabel profiles
        const { error: profileError } = await (supabase
          .from("profiles") as any)
          .update({ must_change_password: false })
          .eq("id", user.id);
        if (profileError) {
          console.error("Gagal update flag profil:", profileError);
        }
      }

      setMustChange(false);
      setProfile((prev: any) => ({ ...prev, must_change_password: false }));

      await showSuccess(
        "Sandi Diperbarui",
        "Kata sandi baru berhasil disimpan."
      );
    } catch (err: any) {
      console.error("Gagal ubah sandi:", err);
      setErrorMsg(err.message || "Gagal mengubah kata sandi. Silakan coba lagi.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {mustChange ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-md p-4">
          <div className="w-full max-w-md rounded-3xl border-4 border-primary bg-card p-6 shadow-pop sm:p-8 space-y-5">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary">
              <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
              </svg>
            </div>

            <div className="text-center space-y-1">
              <h2 className="text-2xl font-bold tracking-tight">Wajib Ganti Kata Sandi</h2>
              <p className="text-xs text-muted-foreground">
                Halo <b>{profile?.full_name || user?.email}</b>, demi keamanan akun Anda, silakan buat kata sandi baru untuk menggantikan kata sandi bawaan atau kata sandi yang telah direset oleh admin sebelum melanjutkan.
              </p>
            </div>

            <form onSubmit={handleChangePassword} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Kata Sandi Baru
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full rounded-xl border-2 border-input bg-background px-4 py-2.5 text-sm outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  Ulangi Kata Sandi Baru
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Ketik ulang kata sandi baru"
                  className="w-full rounded-xl border-2 border-input bg-background px-4 py-2.5 text-sm outline-none focus:border-primary"
                />
              </div>

              {errorMsg && (
                <div className="rounded-xl bg-destructive/10 border border-destructive/30 p-3 text-xs font-semibold text-destructive">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-2xl bg-primary px-6 py-3 font-bold text-primary-foreground shadow-pop disabled:opacity-50 hover:bg-primary/90 transition text-sm"
              >
                {loading ? "Menyimpan..." : "Simpan Kata Sandi"}
              </button>
            </form>
          </div>
        </div>
      ) : (
        <Outlet />
      )}
    </>
  );
}
