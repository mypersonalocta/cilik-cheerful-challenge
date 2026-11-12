import type { ReactNode } from "react";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useMyAccess } from "@/lib/roles";
import logo from "@/assets/logo-sekolah.png";

const authRoute = getRouteApi("/_authenticated");

/** Shows the page only to approved teachers; others see their approval status. */
export function TeacherGate({ children, adminOnly = false }: { children: ReactNode; adminOnly?: boolean }) {
  const { user } = authRoute.useRouteContext();
  const { data, isLoading, refetch, isFetching } = useMyAccess(user.id);
  const qc = useQueryClient();
  const navigate = useNavigate();

  if (isLoading) return <main className="mx-auto max-w-md px-4 py-16 text-center text-muted-foreground">Memuat…</main>;
  const allowed = adminOnly ? data?.isAdmin : data?.isTeacher;
  if (allowed) return <>{children}</>;

  const signOut = async () => {
    await qc.cancelQueries(); qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };

  const rejected = data?.status === "rejected" && !data?.isTeacher;
  const title = adminOnly && data?.isTeacher ? "Khusus admin" : rejected ? "Akun tidak disetujui" : "Menunggu persetujuan";
  const body = adminOnly && data?.isTeacher
    ? "Halaman ini hanya untuk admin sekolah."
    : rejected
      ? "Akun Anda tidak disetujui sebagai guru. Hubungi admin sekolah bila ini keliru."
      : "Akun Anda sudah terdaftar. Admin sekolah perlu menyetujuinya dulu sebelum Anda bisa mengelola soal dan melihat nilai.";

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-4 rounded-3xl border-2 border-border bg-card p-6 text-center shadow-pop">
        <img src={logo} alt="Logo SD Hj. Isriati Baiturrahman 2" className="mx-auto h-20 w-20 object-contain" />
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="text-muted-foreground">{body}</p>
        <p className="truncate text-sm font-semibold">{user.email}</p>
        <div className="grid gap-2">
          {!(adminOnly && data?.isTeacher) && (
            <button onClick={() => refetch()} disabled={isFetching} className="rounded-2xl bg-primary px-4 py-3 font-bold text-primary-foreground shadow-pop disabled:opacity-60">
              {isFetching ? "Memeriksa…" : "Periksa lagi"}
            </button>
          )}
          {adminOnly && data?.isTeacher
            ? <button onClick={() => navigate({ to: "/guru" })} className="rounded-2xl bg-primary px-4 py-3 font-bold text-primary-foreground">Ke Kelola Soal</button>
            : <button onClick={signOut} className="rounded-2xl border-2 border-border bg-card px-4 py-3 font-bold">Keluar</button>}
        </div>
      </div>
    </main>
  );
}
