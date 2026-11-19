import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getCurrentUserRole, getRedirectPathByRole } from "@/lib/role-redirect";
import { resetLastActivityTimestamp } from "@/hooks/use-session-timeout";

export const Route = createFileRoute("/auth")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Masuk Staf — Ujian Ceria Cilik" },
      { name: "description", content: "Masuk sebagai Guru, Pengawas, atau Administrator." },
    ],
  }),
  component: AuthPage,
});

const input =
  "mt-1 w-full rounded-xl border-2 border-input bg-background px-4 py-3 outline-none focus:border-ring disabled:opacity-60 transition";

function AuthPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadingStage, setLoadingStage] = useState("Memverifikasi akun...");

  // Redirect otomatis jika sudah memiliki sesi aktif sesuai Role
  const redirectUser = async () => {
    try {
      setLoadingStage("Menyiapkan dashboard...");
      const roleInfo = await getCurrentUserRole();
      if (roleInfo) {
        const target = getRedirectPathByRole(roleInfo.role);
        await navigate({ to: target as any });
        return true;
      }
      return false;
    } catch (err) {
      console.warn("Gagal redirect user:", err);
      return false;
    }
  };

  useEffect(() => {
    // Jalankan redirect check hanya di client
    if (typeof window !== "undefined") {
      redirectUser();
      const { data } = supabase.auth.onAuthStateChange((e, s) => {
        if (e === "SIGNED_IN" && s) {
          setBusy(true);
          redirectUser().then((ok) => {
            if (!ok) setBusy(false);
          });
        }
      });
      return () => data.subscription?.unsubscribe?.();
    }
    return undefined;
  }, [navigate]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setLoadingStage("Memverifikasi akun...");
    setMsg(null);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) {
        console.error("Login error:", error);
        setMsg(`Gagal masuk: ${error.message}`);
        setBusy(false);
      } else if (data.session) {
        resetLastActivityTimestamp();
        const redirected = await redirectUser();
        if (!redirected) setBusy(false);
      } else {
        setBusy(false);
      }
    } catch (err: any) {
      setMsg(`Gagal masuk: ${err?.message || "Terjadi kesalahan jaringan."}`);
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="relative w-full max-w-md overflow-hidden rounded-3xl border-2 border-border bg-card p-6 shadow-pop">
        {/* Overlay Animasi Loading saat Proses Login */}
        {busy && (
          <div
            className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-card/90 backdrop-blur-sm animate-in fade-in duration-200"
            role="status"
            aria-live="polite"
          >
            <div className="flex h-16 w-16 items-center justify-center">
              <div className="loader text-primary" />
            </div>
            <div className="text-center space-y-1">
              <p className="text-sm font-bold text-foreground">{loadingStage}</p>
              <p className="text-xs text-muted-foreground">Mohon tunggu sebentar...</p>
            </div>
          </div>
        )}

        <Link to="/" className="text-sm font-semibold text-primary">
          ← Kembali ke Halaman Ujian
        </Link>
        <h1 className="mt-3 text-3xl font-bold">Login Staf & Guru</h1>
        <p className="text-muted-foreground text-sm mb-5">
          Masuk menggunakan email dan kata sandi akun sekolah Anda.
        </p>
        <form onSubmit={submit} className="space-y-4">
          <label className="block font-semibold text-sm">
            Email
            <input
              type="email"
              required
              disabled={busy}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={input}
              placeholder="nama@sekolah.id"
            />
          </label>
          <label className="block font-semibold text-sm">
            Kata Sandi
            <input
              type="password"
              required
              minLength={6}
              disabled={busy}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={input}
            />
          </label>
          {msg && (
            <p className="rounded-xl bg-muted p-3 text-sm text-destructive font-semibold">{msg}</p>
          )}
          <button
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-primary px-6 py-3 font-bold text-primary-foreground shadow-pop transition hover:opacity-95 disabled:opacity-60"
          >
            {busy && (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-foreground border-t-transparent" />
            )}
            <span>{busy ? loadingStage : "Masuk"}</span>
          </button>
        </form>
        <div className="mt-6 rounded-2xl border border-border bg-muted/50 p-4 text-xs text-muted-foreground text-center">
          Akun Staf, Guru, dan Pengawas dikelola langsung oleh Administrator. Hubungi pihak sekolah jika belum memiliki akun.
        </div>
      </div>
    </main>
  );
}
