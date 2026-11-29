import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { getCurrentTeacher, signInTeacher, signUpTeacher } from "@/lib/auth.functions";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Masuk Guru — Ujian Ceria Cilik" },
      { name: "description", content: "Masuk sebagai guru untuk mengelola soal ujian." },
      { property: "og:title", content: "Masuk Guru — Ujian Ceria Cilik" },
      { property: "og:description", content: "Kelola soal ujian per kelas dan mata pelajaran." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

const input = "mt-1 w-full rounded-xl border-2 border-input bg-background px-4 py-3 outline-none focus:border-ring";

function AuthPage() {
  const navigate = useNavigate();
  const checkSession = useServerFn(getCurrentTeacher);
  const doSignIn = useServerFn(signInTeacher);
  const doSignUp = useServerFn(signUpTeacher);
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    checkSession()
      .then(({ user }) => {
        if (user) navigate({ to: "/guru" });
      })
      .catch(() => {});
  }, [checkSession, navigate]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res =
        mode === "in"
          ? await doSignIn({ data: { email, password } })
          : await doSignUp({ data: { email, password } });
      if (!res.ok) {
        setMsg(res.error);
      } else {
        navigate({ to: "/guru" });
      }
    } catch {
      setMsg("Terjadi kesalahan saat menghubungi server.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border-2 border-border bg-card p-6 shadow-pop">
        <Link to="/" className="text-sm font-semibold text-primary">← Kembali ke ujian</Link>
        <h1 className="mt-3 text-3xl font-bold">{mode === "in" ? "Masuk Guru" : "Daftar Guru"}</h1>
        <p className="text-muted-foreground">Kelola soal untuk murid Anda.</p>
        <form onSubmit={submit} className="mt-5 space-y-4">
          <label className="block font-semibold">Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={input} /></label>
          <label className="block font-semibold">Kata sandi<input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} className={input} /></label>
          {msg && <p className="rounded-xl bg-muted p-3 text-sm">{msg}</p>}
          <button disabled={busy} className="w-full rounded-2xl bg-primary px-6 py-3 font-bold text-primary-foreground shadow-pop disabled:opacity-50">
            {mode === "in" ? "Masuk" : "Daftar"}
          </button>
        </form>
        <button onClick={() => setMode(mode === "in" ? "up" : "in")} className="mt-4 w-full text-sm font-semibold text-primary">
          {mode === "in" ? "Belum punya akun? Daftar" : "Sudah punya akun? Masuk"}
        </button>
      </div>
    </main>
  );
}
