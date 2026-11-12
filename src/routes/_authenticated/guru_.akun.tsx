import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { TeacherGate } from "@/components/TeacherGate";
import type { RequestStatus } from "@/lib/roles";

export const Route = createFileRoute("/_authenticated/guru_/akun")({
  head: () => ({
    meta: [
      { title: "Persetujuan Akun Guru — Ujian Ceria Cilik" },
      { name: "description", content: "Admin menyetujui atau menolak akun guru baru." },
      { property: "og:title", content: "Persetujuan Akun Guru — Ujian Ceria Cilik" },
      { property: "og:description", content: "Halaman admin untuk mengelola akun guru." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AkunGuruRoute,
});

function AkunGuruRoute() {
  return <TeacherGate adminOnly><AkunGuruPage /></TeacherGate>;
}

const TABS: { id: RequestStatus; label: string }[] = [
  { id: "pending", label: "Menunggu" },
  { id: "approved", label: "Disetujui" },
  { id: "rejected", label: "Ditolak" },
];
const chip = (on: boolean) => `rounded-xl border-2 px-2 py-2 text-sm font-semibold ${on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`;
const fmt = (d: string) => new Date(d).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

function AkunGuruPage() {
  const { user } = Route.useRouteContext();
  const qc = useQueryClient();
  const [tab, setTab] = useState<RequestStatus>("pending");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["teacher-requests", "all"],
    queryFn: async () => {
      const [reqs, roles] = await Promise.all([
        supabase.from("teacher_requests").select("*").order("created_at", { ascending: false }),
        supabase.from("user_roles").select("user_id, role").eq("role", "admin"),
      ]);
      if (reqs.error) throw reqs.error;
      if (roles.error) throw roles.error;
      return { reqs: reqs.data, admins: new Set(roles.data.map((r) => r.user_id)) };
    },
  });
  const reqs = data?.reqs ?? [];
  const list = reqs.filter((r) => r.status === tab);
  const count = (s: RequestStatus) => reqs.filter((r) => r.status === s).length;

  const review = async (id: string, label: string, approve: boolean) => {
    const msg = approve ? `Setujui ${label} sebagai guru?` : `Tolak ${label}? Akun ini tidak akan bisa mengelola soal dan melihat nilai.`;
    if (!confirm(msg)) return;
    setErr(null); setBusyId(id);
    const { error } = await supabase.rpc("review_teacher_request", { _user_id: id, _approve: approve });
    setBusyId(null);
    if (error) { console.error(error); setErr("Gagal menyimpan. Coba lagi."); return; }
    qc.invalidateQueries({ queryKey: ["teacher-requests"] });
  };

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-6">
      <header>
        <Link to="/guru" className="text-sm font-semibold text-primary">← Kelola soal</Link>
        <h1 className="text-3xl font-bold">Akun Guru</h1>
        <p className="text-sm text-muted-foreground">Setujui akun guru baru agar bisa mengelola soal dan melihat nilai.</p>
      </header>

      <div className="grid grid-cols-3 gap-2">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={chip(tab === t.id)}>
            {t.label} ({count(t.id)})
          </button>
        ))}
      </div>
      {err && <p className="text-sm font-semibold text-destructive">{err}</p>}

      <section className="space-y-3">
        {isLoading ? <p className="text-muted-foreground">Memuat…</p> : list.length === 0 ? (
          <p className="rounded-2xl bg-muted p-4 text-muted-foreground">
            {tab === "pending" ? "Tidak ada akun yang menunggu persetujuan." : tab === "approved" ? "Belum ada guru yang disetujui." : "Tidak ada akun yang ditolak."}
          </p>
        ) : list.map((r) => {
          const label = r.name || r.email || "akun ini";
          const self = r.user_id === user.id;
          const busy = busyId === r.user_id;
          return (
            <div key={r.user_id} className="space-y-3 rounded-2xl border-2 border-border bg-card p-4">
              <div className="min-w-0">
                <p className="truncate font-bold">
                  {r.name || "(tanpa nama)"}
                  {data?.admins.has(r.user_id) && <span className="ml-2 rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">Admin</span>}
                  {self && <span className="ml-2 text-xs font-semibold text-muted-foreground">(Anda)</span>}
                </p>
                <p className="truncate text-sm">{r.email}</p>
                <p className="text-xs text-muted-foreground">Daftar {fmt(r.created_at)}{r.reviewed_at && ` · ditinjau ${fmt(r.reviewed_at)}`}</p>
              </div>
              {!self && (
                <div className={`grid gap-2 ${tab === "pending" ? "grid-cols-2" : "grid-cols-1"}`}>
                  {tab !== "approved" && (
                    <button disabled={busy} onClick={() => review(r.user_id, label, true)} className="rounded-xl bg-primary px-3 py-2 font-bold text-primary-foreground disabled:opacity-60">
                      {busy ? "Menyimpan…" : "Setujui"}
                    </button>
                  )}
                  {tab !== "rejected" && (
                    <button disabled={busy} onClick={() => review(r.user_id, label, false)} className="rounded-xl border-2 border-destructive bg-card px-3 py-2 font-bold text-destructive disabled:opacity-60">
                      {tab === "approved" ? "Cabut akses guru" : "Tolak"}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </section>
    </main>
  );
}
