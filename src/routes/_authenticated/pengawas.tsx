import { createFileRoute, Link, useNavigate, redirect } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { showSuccess, showError, showConfirm, showWarning } from "@/lib/swal";
import { formatIdTimeRange, formatIdTimeSeconds } from "@/lib/date-format";
import { AppLoader } from "@/components/AppLoader";

export const Route = createFileRoute("/_authenticated/pengawas")({
  beforeLoad: async ({ context }: any) => {
    // Pengawas HANYA bisa diakses oleh akun yang memiliki role/hak pengawas:
    // 1. Akun role pegawai
    // 2. Akun (baik guru maupun admin) yang memiliki flag is_proctor === true
    const isProctor = context.role === "pegawai" || Boolean(context.profile?.is_proctor);
    if (!isProctor) {
      if (context.role === "admin") {
        throw redirect({ to: "/admin" });
      }
      throw redirect({ to: "/guru" });
    }
  },
  head: () => ({
    meta: [
      { title: "Dashboard Pengawas Ujian — Ujian Ceria Cilik" },
      { name: "description", content: "Monitoring peserta ujian, rotasi token, dan penanganan pelanggaran siswa." },
    ],
  }),
  component: PengawasPage,
});

const btn = "rounded-xl px-4 py-2 font-bold transition active:translate-y-0.5 disabled:opacity-50 text-sm";

function PengawasPage() {
  const { user, profile, role } = Route.useRouteContext() as { user: any; profile: any; role: string };
  const qc = useQueryClient();
  const navigate = useNavigate();

  const isTeacher = role === "guru" || Boolean(profile?.teacher_type);

  const [selectedScheduleId, setSelectedScheduleId] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Query penugasan di exam_proctors terlebih dahulu agar jadwal pengawas disaring ketat sesuai penugasan
  const { data: proctorAssignments = [], isLoading: loadingAssignments } = useQuery({
    queryKey: ["current-proctor-assignments", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data } = await supabase.from("exam_proctors").select("schedule_id").eq("proctor_id", user?.id);
      return data || [];
    },
    refetchInterval: 30000,
  });

  const assignedScheduleIds = proctorAssignments.map((p: any) => p.schedule_id).filter(Boolean);

  // 1. Ambil jadwal ujian HANYA yang ditugaskan ke pengawas ini di exam_proctors (atau semua jika admin)
  const { data: schedules = [], isLoading: loadingSchedules } = useQuery({
    queryKey: ["pengawas-schedules", role, assignedScheduleIds],
    enabled: role === "admin" || !loadingAssignments,
    queryFn: async () => {
      if (role !== "admin" && assignedScheduleIds.length === 0) {
        return [];
      }

      let q = supabase
        .from("exam_schedules")
        .select(`
          id, class_id, subject_id, starts_at, ends_at, duration_minutes, room, access_token,
          classes (id, name, grade),
          subjects (id, name)
        `)
        .order("starts_at", { ascending: false });

      if (role !== "admin") {
        q = q.in("id", assignedScheduleIds);
      }

      const { data, error } = await q;
      if (error) {
        console.error("Error loading schedules:", error);
        return [];
      }
      return data || [];
    },
    refetchInterval: 20000, // Cadangan 20 detik (update instan ditangani Realtime)
  });

  // Query live profil pengawas saat ini untuk mendeteksi pencabutan peran pengawas secara realtime
  const { data: liveProfile = profile } = useQuery({
    queryKey: ["current-proctor-profile", user?.id],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("*").eq("id", user?.id).maybeSingle();
      return data || profile;
    },
    initialData: profile,
    refetchInterval: 30000,
  });

  // Cek apakah masih memiliki hak akses sebagai pengawas
  useEffect(() => {
    // Role pegawai murni tetap pengawas
    if (role === "pegawai") return;

    const hasProctorPrivilege = Boolean(liveProfile?.is_proctor || proctorAssignments.length > 0);
    if (!hasProctorPrivilege) {
      const targetPath = role === "admin" ? "/admin" : "/guru";
      const targetLabel = role === "admin" ? "Dashboard Administrator" : "Portal Guru";

      showWarning(
        "Tugas Pengawas Dicabut",
        `Hak akses pengawas Anda telah dinonaktifkan oleh administrator. Mengalihkan ke ${targetLabel}...`
      );

      setTimeout(() => {
        navigate({ to: targetPath as any, replace: true });
      }, 1200);
    }
  }, [liveProfile?.is_proctor, proctorAssignments.length, role, navigate]);

  // Sinkronisasi realtime instan antara Pengawas dan Admin (jadwal, profil, dan penugasan)
  useEffect(() => {
    const channel = supabase
      .channel(`pengawas-sync-${user?.id || "general"}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "exam_schedules" },
        () => {
          qc.invalidateQueries({ queryKey: ["pengawas-schedules"] });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "profiles", filter: `id=eq.${user?.id}` },
        () => {
          qc.invalidateQueries({ queryKey: ["current-proctor-profile", user?.id] });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "exam_proctors", filter: `proctor_id=eq.${user?.id}` },
        () => {
          qc.invalidateQueries({ queryKey: ["current-proctor-assignments", user?.id] });
          qc.invalidateQueries({ queryKey: ["current-proctor-profile", user?.id] });
          qc.invalidateQueries({ queryKey: ["pengawas-schedules"] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [qc, user?.id]);

  // Pilih jadwal pertama jika belum ada yang dipilih
  const currentSchedule: any = schedules.find((s: any) => s.id === selectedScheduleId) || schedules[0] || null;

  // 2. Monitoring siswa secara Realtime pada jadwal yang dipilih
  const { data: sessions = [], isLoading: loadingSessions } = useQuery({
    queryKey: ["pengawas-sessions", currentSchedule?.id],
    enabled: !!currentSchedule?.id,
    queryFn: async () => {
      if (!currentSchedule?.id) return [];
      const { data, error } = await supabase
        .from("exam_sessions")
        .select(`
          id, student_id, schedule_id, status, violation_count, unlock_code,
          started_at, deadline_at, last_seen_at, finished_at,
          students (id, nis, name)
        `)
        .eq("schedule_id", currentSchedule.id)
        .order("status", { ascending: true });

      if (error) {
        console.error("Error loading sessions:", error);
        return [];
      }
      return data || [];
    },
    refetchInterval: 20000, // Cadangan 20 detik (update instan ditangani Realtime ter-debounce di bawah)
  });

  // Simpan referensi daftar sesi terakhir agar update autosave jawaban (tanpa perubahan status/pelanggaran) tidak memicu refetch
  const sessionsRef = useRef<any[]>([]);
  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  // Listener Realtime khusus exam_sessions pada jadwal aktif dengan filter perubahan bermakna + debounce 1.5 detik
  useEffect(() => {
    if (!currentSchedule?.id) return;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefetch = (payload: any) => {
      if (payload?.eventType === "UPDATE" && payload.new?.id) {
        const existing = sessionsRef.current.find((s: any) => s.id === payload.new.id);
        if (
          existing &&
          existing.status === payload.new.status &&
          (existing.violation_count || 0) === (payload.new.violation_count || 0) &&
          (existing.unlock_code || null) === (payload.new.unlock_code || null) &&
          (existing.finished_at || null) === (payload.new.finished_at || null) &&
          (existing.deadline_at || null) === (payload.new.deadline_at || null) &&
          (existing.last_seen_at || null) === (payload.new.last_seen_at || null)
        ) {
          // Hanya perubahan kolom answers (siswa autosave) -> abaikan agar tidak memicu refetch storm
          return;
        }
      }
      if (debounceTimer) return;
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        qc.invalidateQueries({ queryKey: ["pengawas-sessions", currentSchedule.id] });
      }, 1500);
    };

    const channel = supabase
      .channel(`pengawas-sessions-live-${currentSchedule.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "exam_sessions",
          filter: `schedule_id=eq.${currentSchedule.id}`,
        },
        scheduleRefetch
      )
      .subscribe();

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, [currentSchedule?.id, qc]);

  // 3. Ambil seluruh siswa di kelas jadwal tersebut (termasuk yang non-aktif)
  const { data: classStudents = [], isLoading: loadingClassStudents } = useQuery({
    queryKey: ["pengawas-class-students", currentSchedule?.class_id],
    enabled: !!currentSchedule?.class_id,
    queryFn: async () => {
      if (!currentSchedule?.class_id) return [];
      const { data, error } = await supabase
        .from("students")
        .select("id, nis, name, class_id, is_active")
        .eq("class_id", currentSchedule.class_id)
        .order("name", { ascending: true });

      if (error) {
        console.error("Error loading class students:", error);
        return [];
      }
      return data || [];
    },
    refetchInterval: 30000,
  });

  // Generate / Rotasi Token Akses Sesi Ujian
  const handleRotateToken = async () => {
    if (!currentSchedule) return;
    setRotating(true);
    setActionMsg(null);
    try {
      const { data, error } = await (supabase.rpc as any)("rotate_access_token", {
        p_schedule: currentSchedule.id,
      });
      if (error) throw error;
      setActionMsg(`Token sesi berhasil diperbarui: ${data}`);
      showSuccess("Token Diperbarui", `Token baru: ${data}`);
      qc.invalidateQueries({ queryKey: ["pengawas-schedules"] });
    } catch (err: any) {
      showError("Gagal Merotasi Token", err.message);
    } finally {
      setRotating(false);
    }
  };

  // Buka Kunci Siswa Langsung oleh Pengawas
  const handleDirectUnlock = async (sessionId: string, studentName: string) => {
    const confirmed = await showConfirm(
      "Buka Kunci Ujian",
      `Apakah Anda yakin ingin membuka kunci ujian untuk siswa "${studentName}"?`,
      "Ya, Buka Kunci"
    );
    if (!confirmed) return;
    try {
      const { error } = await (supabase.rpc as any)("proctor_unlock", { p_session: sessionId });
      if (error) throw error;
      showSuccess("Ujian Terbuka", `Kunci ujian siswa ${studentName} berhasil dibuka.`);
      qc.invalidateQueries({ queryKey: ["pengawas-sessions", currentSchedule?.id] });
    } catch (err: any) {
      showError("Gagal Membuka Kunci", err.message);
    }
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <span className="inline-block rounded-full bg-primary/10 text-primary px-3 py-1 text-xs font-bold mb-1">
            RUANG PENGAWAS
          </span>
          <h1 className="text-2xl md:text-3xl font-bold">Pengawasan Ujian</h1>
          <p className="text-xs text-muted-foreground">{user?.email}</p>
        </div>
        <div className="flex items-center gap-2">
          {role === "admin" && (
            <Link
              to="/admin"
              className="rounded-xl bg-destructive/10 text-destructive border border-destructive/30 px-3 py-2 text-sm font-semibold hover:bg-destructive/20 transition"
            >
              ← Dashboard Admin
            </Link>
          )}
          {isTeacher && (
            <Link
              to="/guru"
              className="rounded-xl bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 transition"
            >
              ← Portal Guru
            </Link>
          )}
          <button onClick={signOut} className="rounded-xl border-2 border-border bg-card px-3 py-2 text-sm font-semibold">
            Keluar
          </button>
        </div>
      </header>

      {/* Pilihan Jadwal / Ruangan & Panel Token */}
      <section className="grid gap-4 md:grid-cols-3">
        <div className="md:col-span-2 rounded-3xl border-2 border-border bg-card p-5 shadow-pop space-y-3">
          <h2 className="text-lg font-bold">Pilih Jadwal Ujian</h2>
          {loadingSchedules ? (
            <AppLoader label="Memuat jadwal..." />
          ) : schedules.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada jadwal ujian yang berlangsung.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {schedules.map((s: any) => {
                const isSelected = (currentSchedule?.id || "") === s.id;
                const isDone = s.ends_at && new Date(s.ends_at).getTime() < Date.now();
                return (
                  <button
                    key={s.id}
                    onClick={() => setSelectedScheduleId(s.id)}
                    className={`rounded-xl border-2 px-3 py-2 text-left text-sm font-semibold transition ${
                      isDone
                        ? isSelected
                          ? "border-red-500 bg-muted/80 text-foreground ring-2 ring-red-500/25 shadow-sm"
                          : "border-red-500/60 bg-muted/60 opacity-80 hover:border-red-500"
                        : isSelected
                          ? "border-primary bg-primary text-primary-foreground shadow-sm"
                          : "border-border bg-background hover:border-primary"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span>{s.classes?.name} · {s.subjects?.name}</span>
                      {isDone && (
                        <span className="text-[10px] font-bold uppercase tracking-wide bg-red-500 text-white px-2 py-0.5 rounded-full">
                          Sesi Selesai
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-normal opacity-80">
                      Ruang: {s.room || "Kelas"} ({s.duration_minutes} menit)
                    </div>
                    {s.starts_at && (
                      <div className="text-[11px] font-normal opacity-75">
                        {formatIdTimeRange(s.starts_at, s.ends_at)}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Panel Token Akses Ruangan */}
        <div className="rounded-3xl border-2 border-border bg-card p-5 shadow-pop flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Token Ruangan</h2>
              <span className="flex items-center gap-1.5 text-[10px] text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded-full font-bold">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Aktif
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Berikan kode token ini kepada siswa di ruangan untuk masuk ke ujian.
            </p>
            <div className="my-4 rounded-2xl bg-secondary p-4 text-center">
              <span className="font-mono text-3xl font-extrabold tracking-widest text-secondary-foreground">
                {currentSchedule?.access_token || "—"}
              </span>
            </div>
          </div>
          <div>
            {actionMsg && <p className="mb-2 text-xs font-semibold text-primary">{actionMsg}</p>}
            <button
              onClick={handleRotateToken}
              disabled={rotating || !currentSchedule}
              className={`${btn} w-full bg-accent text-accent-foreground shadow-sm`}
            >
              {rotating ? "Memperbarui..." : "Perbarui Token"}
            </button>
          </div>
        </div>
      </section>

      {/* Indikator Status & Monitoring Siswa */}
      <section className="space-y-4">
        {(() => {
          // Buat map session berdasarkan student_id
          const sessionMap = new Map<string, any>();
          sessions.forEach((s: any) => {
            if (s.student_id) sessionMap.set(s.student_id, s);
          });

          // Gabungkan daftar semua siswa kelas jadwal ini dengan data sesinya
          // Jika classStudents ada, tampilkan semua siswa kelas tersebut. Jika ada sesi di luar classStudents, ikutkan juga.
          const displayedStudentIds = new Set<string>();
          const combinedList: Array<{
            student: { id: string; nis: string; name: string; is_active?: boolean };
            session: any | null;
          }> = [];

          classStudents.forEach((st: any) => {
            displayedStudentIds.add(st.id);
            combinedList.push({
              student: st,
              session: sessionMap.get(st.id) || null,
            });
          });

          // Tambahkan sesi yang mungkin tidak ada di daftar classStudents (jaga-jaga)
          sessions.forEach((s: any) => {
            if (s.student_id && !displayedStudentIds.has(s.student_id)) {
              displayedStudentIds.add(s.student_id);
              combinedList.push({
                student: s.students || { id: s.student_id, nis: "—", name: "Siswa" },
                session: s,
              });
            }
          });

          const totalStudents = combinedList.length;
          const activeCount = combinedList.filter((item) => item.session && item.session.status === "active").length;
          const finishedCount = combinedList.filter((item) => item.session && item.session.status === "finished").length;
          const lockedCount = combinedList.filter((item) => item.session && item.session.status === "locked").length;
          const notStartedCount = combinedList.filter((item) => !item.session).length;

          return (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold">
                    Peserta Ujian ({totalStudents})
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Aktif: <span className="font-semibold text-emerald-600">{activeCount}</span> · Selesai: <span className="font-semibold text-slate-600">{finishedCount}</span> · Belum Masuk: <span className="font-semibold text-muted-foreground">{notStartedCount}</span>{lockedCount > 0 ? ` · Terkunci: ${lockedCount}` : ""}
                  </p>
                </div>
                {/* Legend Warna */}
                <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                  <span className="flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-full bg-border border border-muted-foreground/30" />
                    Belum Masuk
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-full bg-emerald-500" />
                    Aktif / Normal
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-full bg-amber-400" />
                    Peringatan
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-full bg-rose-500" />
                    Terkunci
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-full bg-slate-400" />
                    Selesai
                  </span>
                </div>
              </div>

              {loadingSessions || loadingClassStudents ? (
                <AppLoader label="Memuat peserta…" />
              ) : combinedList.length === 0 ? (
                <div className="rounded-2xl border-2 border-border bg-card p-6 text-center text-muted-foreground">
                  Tidak ada data siswa untuk jadwal ujian ini.
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {combinedList.map(({ student, session: sess }) => {
                    const hasSession = !!sess;
                    const isLocked = sess?.status === "locked";
                    const isFinished = sess?.status === "finished";
                    const isWarning = hasSession && !isLocked && !isFinished && (sess.violation_count > 0);

                    // Tampilan default (Belum Masuk / Batal Keluar): border biasa, tidak hijau, tanpa status aktif
                    let cardStyle = "border-border bg-card text-foreground";
                    let badgeColor = "bg-muted text-muted-foreground";
                    let badgeText = "Belum Masuk";

                    if (!hasSession) {
                      cardStyle = "border-border bg-card/60 opacity-90";
                      badgeColor = "bg-muted text-muted-foreground font-normal";
                      badgeText = student?.is_active === false ? "Nonaktif" : "Belum Masuk";
                    } else if (isLocked) {
                      cardStyle = "border-rose-500 bg-rose-500/5 ring-2 ring-rose-500/20";
                      badgeColor = "bg-rose-500 text-white font-bold animate-pulse";
                      badgeText = "Terkunci";
                    } else if (isWarning) {
                      cardStyle = "border-amber-400 bg-amber-400/5 ring-1 ring-amber-400/30";
                      badgeColor = "bg-amber-400 text-amber-950 font-bold";
                      badgeText = `Peringatan (${sess.violation_count}x)`;
                    } else if (isFinished) {
                      cardStyle = "border-border bg-muted/40 opacity-80";
                      badgeColor = "bg-slate-200 text-slate-700";
                      badgeText = "Selesai";
                    } else {
                      // Status active
                      cardStyle = "border-emerald-500/40 bg-card";
                      badgeColor = "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";
                      badgeText = "Mengerjakan";
                    }

                    return (
                      <div key={student.id} className={`rounded-2xl border-2 p-4 shadow-sm transition space-y-3 ${cardStyle}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate font-bold text-base">{student?.name || "Siswa"}</p>
                            <p className="text-xs text-muted-foreground">NIS: {student?.nis || "—"}</p>
                          </div>
                          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeColor}`}>
                            {badgeText}
                          </span>
                        </div>

                        {/* Jika Terkunci: Tampilkan Token Buka Kunci */}
                        {isLocked && (
                          <div className="rounded-xl border border-rose-300 bg-rose-100/50 p-2.5 dark:bg-rose-950/30">
                            <p className="text-xs font-semibold text-rose-800 dark:text-rose-300 mb-1">
                              Kode Pembuka Kunci:
                            </p>
                            <div className="flex items-center justify-between">
                              <span className="font-mono text-xl font-black tracking-widest text-rose-900 dark:text-rose-100">
                                {sess.unlock_code || "—"}
                              </span>
                              <button
                                onClick={() => handleDirectUnlock(sess.id, student?.name)}
                                className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700"
                              >
                                Buka Kunci
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Info selesai tanpa menampilkan skor/riwayat jawaban (hanya untuk guru pengampu & admin) */}
                        {isFinished && (
                          <div className="text-xs font-medium text-muted-foreground">
                            Ujian telah selesai dikumpulkan.
                          </div>
                        )}

                        {/* Waktu update terakhir atau info status */}
                        <div className="text-[11px] text-muted-foreground text-right pt-1 border-t">
                          {sess?.last_seen_at ? (
                            <>Aktivitas: {formatIdTimeSeconds(sess.last_seen_at)}</>
                          ) : (
                            <span className="italic">Belum ada aktivitas</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          );
        })()}
      </section>
    </main>
  );
}
