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

const input = "mt-1 w-full rounded-xl border-2 border-input bg-background px-4 py-3 outline-none focus:border-ring";

function AuthPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Redirect otomatis jika sudah memiliki sesi aktif sesuai Role
  const redirectUser = async () => {
    try {
      const roleInfo = await getCurrentUserRole();
      if (roleInfo) {
        const target = getRedirectPathByRole(roleInfo.role);
        navigate({ to: target as any });
      }
    } catch (err) {
      console.warn("Gagal redirect user:", err);
    }
  };

  useEffect(() => {
    // Jalankan redirect check hanya di client
    if (typeof window !== "undefined") {
      redirectUser();
      const { data } = supabase.auth.onAuthStateChange((e, s) => {
        if (e === "SIGNED_IN" && s) {
          redirectUser();
        }
      });
      return () => data.subscription?.unsubscribe?.();
    }
  }, [navigate]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      console.error("Login error:", error);
      setMsg(`Gagal masuk: ${error.message}`);
    } else if (data.session) {
      resetLastActivityTimestamp();
      await redirectUser();
    }
    setBusy(false);
  };

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border-2 border-border bg-card p-6 shadow-pop">
        <Link to="/" className="text-sm font-semibold text-primary">← Kembali ke Halaman Ujian</Link>
        <h1 className="mt-3 text-3xl font-bold">Login Staf & Guru</h1>
        <p className="text-muted-foreground text-sm mb-5">Masuk menggunakan email dan kata sandi akun sekolah Anda.</p>
        <form onSubmit={submit} className="space-y-4">
          <label className="block font-semibold text-sm">Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={input} placeholder="nama@sekolah.id" /></label>
          <label className="block font-semibold text-sm">Kata Sandi<input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} className={input} /></label>
          {msg && <p className="rounded-xl bg-muted p-3 text-sm text-destructive font-semibold">{msg}</p>}
          <button disabled={busy} className="w-full rounded-2xl bg-primary px-6 py-3 font-bold text-primary-foreground shadow-pop disabled:opacity-50">
            {busy ? "Memproses..." : "Masuk"}
          </button>
        </form>
        <div className="mt-6 rounded-2xl border border-border bg-muted/50 p-4 text-xs text-muted-foreground text-center">
          Akun Staf, Guru, dan Pengawas dikelola langsung oleh Administrator. Hubungi pihak sekolah jika belum memiliki akun.
        </div>
      </div>
    </main>
  );
}
