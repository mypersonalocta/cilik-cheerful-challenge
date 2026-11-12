import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { authService } from "@/services/auth";
import { getCurrentUserRole, getRedirectPathByRole } from "@/lib/role-redirect";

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
  const [mode, setMode] = useState<"in" | "up">("in");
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
    if (mode === "in") {
      const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) {
        console.error("Login error:", error);
        setMsg(`Gagal masuk: ${error.message}`);
      } else if (data.session) {
        await redirectUser();
      }
    } else {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: typeof window !== "undefined" ? window.location.origin + "/auth" : undefined,
          data: {
            full_name: email.split("@")[0],
            role: "guru",
          },
        },
      });
      if (error) {
        console.error("Sign up error:", error);
        setMsg(`Gagal mendaftar: ${error.message}`);
      } else if (data.session) {
        await redirectUser();
      } else {
        setMsg("Pendaftaran berhasil! Silakan masuk dengan email dan kata sandi Anda.");
        setMode("in");
      }
    }
    setBusy(false);
  };

  const google = async () => {
    const { error } = await authService.signInWithGoogle(window.location.origin + "/auth");
    if (error) setMsg("Gagal masuk dengan Google.");
  };

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border-2 border-border bg-card p-6 shadow-pop">
        <Link to="/" className="text-sm font-semibold text-primary">← Kembali ke Ujian Siswa</Link>
        <h1 className="mt-3 text-3xl font-bold">{mode === "in" ? "Masuk Portal Staf" : "Daftar Guru"}</h1>
        <p className="text-muted-foreground text-sm">Login untuk Guru, Pengawas, dan Administrator.</p>
        <button onClick={google} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl border border-[#747775] bg-[#FFFFFF] px-3 py-3 font-semibold text-[#1F1F1F]">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/></svg>
          Masuk dengan Akun Google (belajar.id)
        </button>
        <div className="my-4 text-center text-sm text-muted-foreground">atau gunakan email & sandi</div>
        <form onSubmit={submit} className="space-y-4">
          <label className="block font-semibold text-sm">Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={input} placeholder="admin@sekolah.id / guru@sekolah.id" /></label>
          <label className="block font-semibold text-sm">Kata sandi<input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} className={input} /></label>
          {msg && <p className="rounded-xl bg-muted p-3 text-sm text-destructive font-semibold">{msg}</p>}
          <button disabled={busy} className="w-full rounded-2xl bg-primary px-6 py-3 font-bold text-primary-foreground shadow-pop disabled:opacity-50">
            {mode === "in" ? "Masuk ke Sistem" : "Daftar Akun"}
          </button>
        </form>
        <button onClick={() => setMode(mode === "in" ? "up" : "in")} className="mt-4 w-full text-sm font-semibold text-primary">
          {mode === "in" ? "Belum punya akun? Daftar Guru" : "Sudah punya akun? Masuk"}
        </button>
      </div>
    </main>
  );
}
