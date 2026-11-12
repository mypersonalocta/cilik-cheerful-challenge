import { createFileRoute, Link, useNavigate, redirect } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { adminCreateUserFn, adminDeleteUserFn } from "@/lib/admin.functions";

export const Route = createFileRoute("/_authenticated/admin")({
  beforeLoad: async ({ context }: any) => {
    if (context.role !== "admin") {
      throw redirect({ to: context.role === "pegawai" ? "/pengawas" : "/guru" });
    }
  },
  head: () => ({
    meta: [
      { title: "Dashboard Administrator — Ujian Ceria Cilik" },
      { name: "description", content: "Manajemen pengguna, pemetaan siswa & jadwal ujian, penugasan pengawas, dan bank soal." },
    ],
  }),
  component: AdminDashboardPage,
});

const btn = "rounded-xl px-4 py-2.5 font-bold transition active:translate-y-0.5 disabled:opacity-50 text-sm";
const input = "mt-1 w-full rounded-xl border-2 border-input bg-background px-3.5 py-2.5 outline-none focus:border-ring text-sm";

export function AdminDashboardPage() {
  const { user } = Route.useRouteContext() as { user: any };
  const qc = useQueryClient();
  const navigate = useNavigate();

  // Tab Menu Admin
  const [activeTab, setActiveTab] = useState<"users" | "students" | "schedules" | "proctors" | "questions">("schedules");

  // ==========================================
  // 1. DATA PENGGUNA (STAF / GURU / PENGAWAS)
  // ==========================================
  const { data: profiles = [], isLoading: loadingProfiles } = useQuery({
    queryKey: ["admin-profiles"],
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newFullName, setNewFullName] = useState("");
  const [newRole, setNewRole] = useState<"admin" | "guru" | "pegawai">("guru");
  const [newAssignedClassId, setNewAssignedClassId] = useState("");
  const [creatingUser, setCreatingUser] = useState(false);
  const [userMsg, setUserMsg] = useState<string | null>(null);

  // State Edit User
  const [editingUser, setEditingUser] = useState<any | null>(null);
  const [editFullName, setEditFullName] = useState("");
  const [editRole, setEditRole] = useState<"admin" | "guru" | "pegawai">("guru");
  const [editClassId, setEditClassId] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [updatingUser, setUpdatingUser] = useState(false);

  const openEditModal = (p: any) => {
    setEditingUser(p);
    setEditFullName(p.full_name);
    setEditRole(p.role);
    const assigned = classes.find((c) => c.homeroom_teacher_id === p.id);
    setEditClassId(assigned ? assigned.id : "");
    setEditPassword("");
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setUpdatingUser(true);

    try {
      const { error: rpcErr } = await supabase.rpc("admin_update_user", {
        p_user_id: editingUser.id,
        p_full_name: editFullName.trim(),
        p_role: editRole,
        p_class_id: editRole === "guru" && editClassId ? editClassId : null,
        p_password: editPassword.trim() || null,
      });

      if (rpcErr) {
        alert(`Gagal memperbarui pengguna: ${rpcErr.message}`);
      } else {
        alert("Data pengguna & pemetaan kelas berhasil diperbarui!");
        setEditingUser(null);
        qc.invalidateQueries({ queryKey: ["admin-profiles"] });
        qc.invalidateQueries({ queryKey: ["classes"] });
      }
    } catch (err: any) {
      alert(`Gagal: ${err.message}`);
    } finally {
      setUpdatingUser(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserMsg(null);
    setCreatingUser(true);

    try {
      // 1. Coba panggil RPC langsung dari browser dengan auth token admin yang aktif
      const { data: rpcUserId, error: rpcErr } = await supabase.rpc("admin_create_user", {
        p_email: newEmail.trim(),
        p_password: newPassword,
        p_full_name: newFullName.trim(),
        p_role: newRole,
        p_class_id: newRole === "guru" && newAssignedClassId ? newAssignedClassId : null,
      });

      if (!rpcErr) {
        setUserMsg("Pengguna berhasil didaftarkan dan langsung aktif!");
        setNewEmail("");
        setNewPassword("");
        setNewFullName("");
        setNewAssignedClassId("");
        qc.invalidateQueries({ queryKey: ["admin-profiles"] });
        qc.invalidateQueries({ queryKey: ["classes"] });
        setCreatingUser(false);
        return;
      }

      console.warn("Direct RPC error, trying server function fallback:", rpcErr);

      // 2. Fallback ke server function jika RPC browser tidak tersedia
      const res = await adminCreateUserFn({
        data: {
          email: newEmail,
          password: newPassword,
          fullName: newFullName,
          role: newRole,
        },
      });

      if (!res.success) {
        setUserMsg(`Gagal: ${res.error || rpcErr.message}`);
      } else {
        // Jika berhasil dibuat via fallback, update kelas jika role guru
        if (newRole === "guru" && newAssignedClassId && res.userId) {
          await supabase.from("classes").update({
            homeroom_teacher_id: res.userId,
            homeroom_name: newFullName.trim(),
          }).eq("id", newAssignedClassId);
        }
        setUserMsg("Pengguna berhasil didaftarkan dan langsung aktif!");
        setNewEmail("");
        setNewPassword("");
        setNewFullName("");
        setNewAssignedClassId("");
        qc.invalidateQueries({ queryKey: ["admin-profiles"] });
        qc.invalidateQueries({ queryKey: ["classes"] });
      }
    } catch (err: any) {
      setUserMsg(`Gagal: ${err.message}`);
    } finally {
      setCreatingUser(false);
    }
  };

  const handleDeleteUser = async (id: string, name: string) => {
    if (!confirm(`Hapus akun ${name}?`)) return;

    try {
      // 1. Coba panggil RPC langsung dari browser
      const { error: rpcErr } = await supabase.rpc("admin_delete_user", {
        p_user_id: id,
      });

      if (!rpcErr) {
        qc.invalidateQueries({ queryKey: ["admin-profiles"] });
        return;
      }

      console.warn("Direct RPC delete error, trying server function fallback:", rpcErr);

      // 2. Fallback ke server function
      const res = await adminDeleteUserFn({ data: { userId: id } });
      if (!res.success) {
        alert(`Gagal menghapus: ${res.error || rpcErr.message}`);
      } else {
        qc.invalidateQueries({ queryKey: ["admin-profiles"] });
      }
    } catch (err: any) {
      alert(`Gagal menghapus: ${err.message}`);
    }
  };

  // ==========================================
  // 2. KELAS & MATA PELAJARAN
  // ==========================================
  const { data: classes = [] } = useQuery({
    queryKey: ["classes"],
    queryFn: async () => {
      const { data } = await supabase.from("classes").select("*").order("grade").order("section");
      return data || [];
    },
  });

  const { data: subjects = [] } = useQuery({
    queryKey: ["subjects"],
    queryFn: async () => {
      const { data } = await supabase.from("subjects").select("*").order("sort_order");
      return data || [];
    },
  });

  // ==========================================
  // 3. DATA SISWA & PEMETAAN NIS KE KELAS
  // ==========================================
  const [studentNis, setStudentNis] = useState("");
  const [studentName, setStudentName] = useState("");
  const [studentClassId, setStudentClassId] = useState("");
  const [isExistingStudent, setIsExistingStudent] = useState(false);
  const [lookingUpNis, setLookingUpNis] = useState(false);
  const [savingStudent, setSavingStudent] = useState(false);
  const [studentFilterClass, setStudentFilterClass] = useState("all");

  // Otomatis cari nama siswa dari database saat NIS diketik
  useEffect(() => {
    const trimmedNis = studentNis.trim();
    if (!trimmedNis || trimmedNis.length < 3) {
      setIsExistingStudent(false);
      return;
    }

    const timer = setTimeout(async () => {
      setLookingUpNis(true);
      try {
        const { data, error } = await supabase
          .from("students")
          .select("id, name, class_id")
          .eq("nis", trimmedNis)
          .maybeSingle();

        if (!error && data) {
          setStudentName(data.name);
          setIsExistingStudent(true);
          if (data.class_id && !studentClassId) {
            setStudentClassId(data.class_id);
          }
        } else {
          setIsExistingStudent(false);
        }
      } catch (err) {
        console.error("Gagal cek NIS:", err);
      } finally {
        setLookingUpNis(false);
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [studentNis]);

  const { data: students = [], isLoading: loadingStudents } = useQuery({
    queryKey: ["admin-students", studentFilterClass],
    queryFn: async () => {
      let q = supabase
        .from("students")
        .select(`
          id, nis, name, class_id, is_active, created_at,
          classes (id, name, grade)
        `)
        .order("nis");
      if (studentFilterClass !== "all") {
        q = q.eq("class_id", studentFilterClass);
      }
      const { data, error } = await q;
      if (error) throw error;
      return data || [];
    },
  });

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedNis = studentNis.trim();
    const trimmedName = studentName.trim();

    if (!trimmedNis || !studentClassId) {
      alert("Harap lengkapi NIS dan Kelas tujuan.");
      return;
    }
    if (!trimmedName) {
      alert("Nama siswa tidak ditemukan atau belum diisi. Harap masukkan nama jika siswa baru.");
      return;
    }

    setSavingStudent(true);
    // Menggunakan upsert berdasarkan NIS: jika sudah ada, kelas diperbarui; jika baru, dibuatkan record baru
    const { error } = await supabase.from("students").upsert(
      {
        nis: trimmedNis,
        name: trimmedName,
        class_id: studentClassId,
        is_active: true,
      },
      { onConflict: "nis" }
    );
    setSavingStudent(false);

    if (error) {
      alert(`Gagal memetakan siswa: ${error.message}`);
    } else {
      alert(`Siswa ${trimmedName} (NIS: ${trimmedNis}) berhasil dipetakan ke kelas!`);
      setStudentNis("");
      setStudentName("");
      setIsExistingStudent(false);
      qc.invalidateQueries({ queryKey: ["admin-students"] });
    }
  };

  const handleDeleteStudent = async (id: string, name: string) => {
    if (!confirm(`Hapus data siswa ${name}?`)) return;
    await supabase.from("students").delete().eq("id", id);
    qc.invalidateQueries({ queryKey: ["admin-students"] });
  };

  // ==========================================
  // 4. JADWAL UJIAN (EXAM SCHEDULES)
  // ==========================================
  const { data: schedules = [], isLoading: loadingSchedules } = useQuery({
    queryKey: ["admin-schedules"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("exam_schedules")
        .select(`
          id, class_id, subject_id, starts_at, ends_at, duration_minutes, room, access_token,
          classes (id, name, grade),
          subjects (id, name)
        `)
        .order("starts_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  const [schedClassId, setSchedClassId] = useState("");
  const [schedSubjectId, setSchedSubjectId] = useState("");
  const [schedStartsAt, setSchedStartsAt] = useState("");
  const [schedEndsAt, setSchedEndsAt] = useState("");
  const [schedDuration, setSchedDuration] = useState("60");
  const [schedRoom, setSchedRoom] = useState("Ruang Lab Komputer");
  const [savingSched, setSavingSched] = useState(false);

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schedClassId || !schedSubjectId || !schedStartsAt || !schedEndsAt) {
      alert("Harap lengkapi semua kolom jadwal.");
      return;
    }
    setSavingSched(true);
    const { error } = await supabase.from("exam_schedules").insert({
      class_id: schedClassId,
      subject_id: schedSubjectId,
      starts_at: new Date(schedStartsAt).toISOString(),
      ends_at: new Date(schedEndsAt).toISOString(),
      duration_minutes: Number(schedDuration),
      room: schedRoom.trim(),
    });
    setSavingSched(false);
    if (error) {
      alert(`Gagal membuat jadwal: ${error.message}`);
    } else {
      alert("Jadwal ujian berhasil dipetakan!");
      qc.invalidateQueries({ queryKey: ["admin-schedules"] });
    }
  };

  const handleDeleteSchedule = async (id: string) => {
    if (!confirm("Hapus jadwal ujian ini?")) return;
    await supabase.from("exam_schedules").delete().eq("id", id);
    qc.invalidateQueries({ queryKey: ["admin-schedules"] });
  };

  // ==========================================
  // 5. PENUGASAN PENGAWAS
  // ==========================================
  const { data: proctors = [] } = useQuery({
    queryKey: ["admin-proctors"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("exam_proctors")
        .select(`
          schedule_id, proctor_id,
          exam_schedules (id, room, classes(name), subjects(name)),
          profiles (id, full_name, email)
        `);
      if (error) throw error;
      return data || [];
    },
  });

  const [assignScheduleId, setAssignScheduleId] = useState("");
  const [assignProctorId, setAssignProctorId] = useState("");
  const [assigning, setAssigning] = useState(false);

  const handleAssignProctor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignScheduleId || !assignProctorId) {
      alert("Pilih jadwal dan pengawas.");
      return;
    }
    setAssigning(true);
    const { error } = await supabase.from("exam_proctors").insert({
      schedule_id: assignScheduleId,
      proctor_id: assignProctorId,
    });
    setAssigning(false);
    if (error) {
      alert(`Gagal menugaskan: ${error.message}`);
    } else {
      alert("Pengawas berhasil ditugaskan!");
      qc.invalidateQueries({ queryKey: ["admin-proctors"] });
    }
  };

  const handleRemoveProctor = async (scheduleId: string, proctorId: string) => {
    if (!confirm("Hapus penugasan pengawas ini?")) return;
    await supabase.from("exam_proctors").delete().match({ schedule_id: scheduleId, proctor_id: proctorId });
    qc.invalidateQueries({ queryKey: ["admin-proctors"] });
  };

  // ==========================================
  // 6. BANK SOAL
  // ==========================================
  const [filterClassId, setFilterClassId] = useState<string>("all");
  const [filterSubjectId, setFilterSubjectId] = useState<string>("all");

  const { data: allQuestions = [], isLoading: loadingQuestions } = useQuery({
    queryKey: ["admin-questions", filterClassId, filterSubjectId],
    queryFn: async () => {
      let q = supabase
        .from("questions")
        .select(`
          id, class_id, subject_id, kind, question, options, answer, created_at,
          classes (id, name),
          subjects (id, name)
        `)
        .order("created_at", { ascending: false });

      if (filterClassId !== "all") q = q.eq("class_id", filterClassId);
      if (filterSubjectId !== "all") q = q.eq("subject_id", filterSubjectId);

      const { data, error } = await q;
      if (error) throw error;
      return data || [];
    },
  });

  const handleDeleteQuestion = async (id: string) => {
    if (!confirm("Hapus soal ini?")) return;
    await supabase.from("questions").delete().eq("id", id);
    qc.invalidateQueries({ queryKey: ["admin-questions"] });
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
      {/* Top Header Admin */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <span className="inline-block rounded-full bg-destructive/10 text-destructive px-3 py-1 text-xs font-bold mb-1">
            PANEL ADMINISTRATOR
          </span>
          <h1 className="text-2xl md:text-3xl font-bold">Pusat Kendali Ujian</h1>
          <p className="text-xs text-muted-foreground">{user?.email}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={signOut} className="rounded-xl border-2 border-border bg-card px-3.5 py-2 text-xs font-semibold hover:bg-muted transition">
            Keluar (Sign Out)
          </button>
        </div>
      </header>

      {/* Navigasi Tab Menu */}
      <div className="flex flex-wrap gap-2 border-b pb-3">
        {[
          { id: "schedules", label: "Pemetaan Jadwal Ujian", desc: "Kelas, Mapel & Ruangan" },
          { id: "students", label: "Input & Pemetaan Murid", desc: "Input NIS & Kelas Murid" },
          { id: "proctors", label: "Jadwal Pengawas", desc: "Penugasan Ruangan" },
          { id: "users", label: "Manajemen Pengguna", desc: "Guru & Pengawas" },
          { id: "questions", label: "Bank Semua Soal", desc: "CRUD per Ruang/Mapel" },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`rounded-2xl border-2 px-4 py-2.5 text-left transition ${
              activeTab === tab.id
                ? "border-primary bg-primary text-primary-foreground shadow-sm"
                : "border-border bg-card hover:border-primary"
            }`}
          >
            <div className="font-bold text-sm">{tab.label}</div>
            <div className="text-[11px] opacity-80">{tab.desc}</div>
          </button>
        ))}
      </div>

      {/* TAB 1: PEMETAAN JADWAL UJIAN */}
      {activeTab === "schedules" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-3xl border-2 border-border bg-card p-5 shadow-pop space-y-4">
            <h2 className="text-lg font-bold">Buat Jadwal Ujian Murid</h2>
            <p className="text-xs text-muted-foreground">
              Petakan kelas dan mata pelajaran ke waktu ujian dan ruangan.
            </p>
            <form onSubmit={handleCreateSchedule} className="space-y-3">
              <label className="block text-xs font-semibold">
                Pilih Kelas
                <select
                  required
                  value={schedClassId}
                  onChange={(e) => setSchedClassId(e.target.value)}
                  className={input}
                >
                  <option value="">-- Pilih Kelas --</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-semibold">
                Mata Pelajaran
                <select
                  required
                  value={schedSubjectId}
                  onChange={(e) => setSchedSubjectId(e.target.value)}
                  className={input}
                >
                  <option value="">-- Pilih Mapel --</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-semibold">
                Waktu Mulai Ujian
                <input
                  type="datetime-local"
                  required
                  value={schedStartsAt}
                  onChange={(e) => setSchedStartsAt(e.target.value)}
                  className={input}
                />
              </label>

              <label className="block text-xs font-semibold">
                Waktu Berakhir Ujian
                <input
                  type="datetime-local"
                  required
                  value={schedEndsAt}
                  onChange={(e) => setSchedEndsAt(e.target.value)}
                  className={input}
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs font-semibold">
                  Durasi (Menit)
                  <input
                    type="number"
                    required
                    value={schedDuration}
                    onChange={(e) => setSchedDuration(e.target.value)}
                    className={input}
                  />
                </label>
                <label className="block text-xs font-semibold">
                  Ruang Ujian
                  <input
                    type="text"
                    required
                    value={schedRoom}
                    onChange={(e) => setSchedRoom(e.target.value)}
                    className={input}
                  />
                </label>
              </div>

              <button
                type="submit"
                disabled={savingSched}
                className={`${btn} w-full bg-primary text-primary-foreground`}
              >
                {savingSched ? "Menyimpan…" : "Simpan & Petakan Jadwal"}
              </button>
            </form>
          </div>

          <div className="lg:col-span-2 space-y-3">
            <h2 className="text-lg font-bold">Daftar Jadwal Ujian Aktif ({schedules.length})</h2>
            {loadingSchedules ? (
              <p className="text-sm text-muted-foreground">Memuat jadwal…</p>
            ) : (
              <div className="grid gap-3">
                {schedules.map((s: any) => (
                  <div key={s.id} className="rounded-2xl border-2 border-border bg-card p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-base">{s.classes?.name}</span>
                        <span className="text-xs bg-muted px-2.5 py-0.5 rounded-full font-semibold">{s.subjects?.name}</span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">
                        Ruang: <b>{s.room}</b> · Durasi: {s.duration_minutes} Menit
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {new Date(s.starts_at).toLocaleString("id-ID")} s/d {new Date(s.ends_at).toLocaleString("id-ID")}
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <span className="text-[10px] text-muted-foreground block font-bold">Token Sesi</span>
                        <span className="font-mono font-black text-base tracking-widest text-primary">{s.access_token}</span>
                      </div>
                      <button
                        onClick={() => handleDeleteSchedule(s.id)}
                        className="text-xs font-semibold text-destructive hover:underline p-1"
                      >
                        Hapus
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: INPUT & PEMETAAN SISWA (NIS & KELAS) */}
      {activeTab === "students" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-3xl border-2 border-border bg-card p-5 shadow-pop space-y-4">
            <h2 className="text-lg font-bold">Pemetaan Siswa ke Kelas</h2>
            <p className="text-xs text-muted-foreground">
              Cukup masukkan NIS. Jika siswa sudah terdaftar, nama akan otomatis terambil dari database dan Anda tinggal memilih kelas tujuan.
            </p>
            <form onSubmit={handleAddStudent} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Nomor Induk Siswa (NIS)
                </label>
                <div className="relative">
                  <input
                    type="text"
                    required
                    value={studentNis}
                    onChange={(e) => setStudentNis(e.target.value)}
                    placeholder="Ketik NIS (contoh: 1004)"
                    className={input}
                  />
                  {lookingUpNis && (
                    <span className="absolute right-3 top-3 text-[11px] text-muted-foreground animate-pulse font-medium">
                      Mengecek...
                    </span>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">
                  Nama Lengkap Siswa
                  {isExistingStudent && (
                    <span className="ml-2 inline-block rounded-full bg-emerald-500/10 text-emerald-600 px-2 py-0.5 text-[10px] font-bold">
                      ✓ Ditemukan di Database
                    </span>
                  )}
                </label>
                <input
                  type="text"
                  required
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder={lookingUpNis ? "Mencari nama siswa..." : "Nama Siswa (otomatis / manual)"}
                  className={`${input} ${isExistingStudent ? "bg-muted/40 font-semibold" : ""}`}
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  {isExistingStudent
                    ? "Nama terambil otomatis dari database. Bisa diubah jika perlu koreksi."
                    : "Jika NIS baru, silakan ketikkan nama siswa untuk pertama kali."}
                </p>
              </div>

              <label className="block text-xs font-semibold">
                Pilih Kelas Tujuan Ujian
                <select
                  required
                  value={studentClassId}
                  onChange={(e) => setStudentClassId(e.target.value)}
                  className={input}
                >
                  <option value="">-- Pilih Kelas Siswa --</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="submit"
                disabled={savingStudent || lookingUpNis}
                className={`${btn} w-full bg-primary text-primary-foreground`}
              >
                {savingStudent
                  ? "Menyimpan…"
                  : isExistingStudent
                  ? "Simpan & Petakan Kelas Siswa"
                  : "Daftarkan & Petakan Siswa"}
              </button>
            </form>
          </div>

          <div className="lg:col-span-2 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold">Daftar Siswa Terdaftar ({students.length})</h2>
              <div className="flex items-center gap-2 text-xs">
                <span>Filter:</span>
                <select
                  value={studentFilterClass}
                  onChange={(e) => setStudentFilterClass(e.target.value)}
                  className="rounded-xl border border-input bg-background px-3 py-1 text-xs outline-none"
                >
                  <option value="all">Semua Kelas</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {loadingStudents ? (
              <p className="text-sm text-muted-foreground">Memuat data siswa…</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {students.map((st: any) => (
                  <div key={st.id} className="rounded-2xl border-2 border-border bg-card p-3.5 flex items-center justify-between gap-2 shadow-sm">
                    <div>
                      <p className="font-bold text-sm">{st.name}</p>
                      <p className="text-xs text-muted-foreground">
                        NIS: <b>{st.nis}</b> · Kelas: <b>{st.classes?.name}</b>
                      </p>
                    </div>
                    <button
                      onClick={() => handleDeleteStudent(st.id, st.name)}
                      className="text-xs font-semibold text-destructive hover:underline"
                    >
                      Hapus
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PENUGASAN PENGAWAS RUANGAN */}
      {activeTab === "proctors" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-3xl border-2 border-border bg-card p-5 shadow-pop space-y-4">
            <h2 className="text-lg font-bold">Tugaskan Pengawas</h2>
            <p className="text-xs text-muted-foreground">
              Petakan petugas pengawas (guru atau pegawai lain) ke ruang ujian.
            </p>
            <form onSubmit={handleAssignProctor} className="space-y-3">
              <label className="block text-xs font-semibold">
                Pilih Jadwal Ruangan Ujian
                <select
                  required
                  value={assignScheduleId}
                  onChange={(e) => setAssignScheduleId(e.target.value)}
                  className={input}
                >
                  <option value="">-- Pilih Jadwal --</option>
                  {schedules.map((s: any) => (
                    <option key={s.id} value={s.id}>
                      {s.classes?.name} · {s.subjects?.name} ({s.room})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-semibold">
                Pilih Petugas Pengawas
                <select
                  required
                  value={assignProctorId}
                  onChange={(e) => setAssignProctorId(e.target.value)}
                  className={input}
                >
                  <option value="">-- Pilih Pengawas --</option>
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name} ({p.role})
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="submit"
                disabled={assigning}
                className={`${btn} w-full bg-primary text-primary-foreground`}
              >
                {assigning ? "Menugaskan…" : "Tugaskan ke Ruangan"}
              </button>
            </form>
          </div>

          <div className="lg:col-span-2 space-y-3">
            <h2 className="text-lg font-bold">Daftar Pengawas Ruang Terplot ({proctors.length})</h2>
            <div className="grid gap-2">
              {proctors.map((pr: any, idx: number) => (
                <div key={idx} className="rounded-2xl border-2 border-border bg-card p-4 flex items-center justify-between gap-3 shadow-sm">
                  <div>
                    <span className="font-bold text-sm block">{pr.profiles?.full_name}</span>
                    <span className="text-xs text-muted-foreground">
                      Menjaga: <b>{pr.exam_schedules?.classes?.name}</b> · {pr.exam_schedules?.subjects?.name} (Ruang: {pr.exam_schedules?.room})
                    </span>
                  </div>
                  <button
                    onClick={() => handleRemoveProctor(pr.schedule_id, pr.proctor_id)}
                    className="text-xs font-semibold text-destructive hover:underline"
                  >
                    Cabut Tugas
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: MANAJEMEN PENGGUNA */}
      {activeTab === "users" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="rounded-3xl border-2 border-border bg-card p-5 shadow-pop space-y-4">
            <h2 className="text-lg font-bold">Daftarkan Pengguna Baru</h2>
            <form onSubmit={handleCreateUser} className="space-y-3">
              <label className="block text-xs font-semibold">
                Nama Lengkap & Gelar
                <input
                  type="text"
                  required
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  placeholder="Contoh: Lusi Dwiyani, S.Pd"
                  className={input}
                />
              </label>

              <label className="block text-xs font-semibold">
                Email Akun (misal belajar.id)
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="guru@sekolah.id"
                  className={input}
                />
              </label>

              <label className="block text-xs font-semibold">
                Kata Sandi (Password)
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className={input}
                />
              </label>

              <label className="block text-xs font-semibold">
                Peran Akun
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as any)}
                  className={input}
                >
                  <option value="guru">Guru Kelas</option>
                  <option value="pegawai">Petugas Pengawas / Pegawai</option>
                  <option value="admin">Administrator</option>
                </select>
              </label>

              {newRole === "guru" && (
                <label className="block text-xs font-semibold">
                  Ruang Kelas yang Diampu (Wali Kelas)
                  <select
                    value={newAssignedClassId}
                    onChange={(e) => setNewAssignedClassId(e.target.value)}
                    className={input}
                  >
                    <option value="">-- Pilih Ruang Kelas --</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        Kelas {c.name} {c.homeroom_name ? `(Saat ini: ${c.homeroom_name})` : "(Belum ada guru)"}
                      </option>
                    ))}
                  </select>
                  <span className="text-[11px] text-muted-foreground mt-1 block">
                    Guru ini otomatis hanya akan mengakses soal dan rekap nilai di kelas ini saat login.
                  </span>
                </label>
              )}

              {userMsg && <p className="text-xs font-semibold text-primary">{userMsg}</p>}

              <button
                type="submit"
                disabled={creatingUser}
                className={`${btn} w-full bg-primary text-primary-foreground`}
              >
                {creatingUser ? "Mendaftarkan…" : "Simpan Pengguna"}
              </button>
            </form>
          </div>

          <div className="lg:col-span-2 space-y-3">
            <h2 className="text-lg font-bold">Daftar Akun Terdaftar ({profiles.length})</h2>
            <div className="grid gap-2 sm:grid-cols-2">
              {profiles.map((p) => {
                const taughtClass = classes.find((c) => c.homeroom_teacher_id === p.id);
                return (
                  <div key={p.id} className="rounded-2xl border-2 border-border bg-card p-4 space-y-2 flex flex-col justify-between shadow-sm">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm truncate">{p.full_name}</span>
                        <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-bold text-secondary-foreground uppercase">
                          {p.role}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground truncate">{p.email}</p>
                      {p.role === "guru" && (
                        <p className="text-xs font-medium text-primary mt-1">
                          Guru: <b>{taughtClass ? `Kelas ${taughtClass.name}` : "Belum dipetakan ke kelas"}</b>
                        </p>
                      )}
                    </div>
                    <div className="flex items-center justify-end gap-2 pt-2 border-t">
                      <button
                        onClick={() => openEditModal(p)}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        Edit / Petakan
                      </button>
                      <button
                        onClick={() => handleDeleteUser(p.id, p.full_name)}
                        className="text-xs font-semibold text-destructive hover:underline"
                      >
                        Hapus Akun
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* MODAL EDIT & PEMETAAN RUANG GURU */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-3xl border-2 border-border bg-card p-6 shadow-pop space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Edit Akun & Pemetaan Ruang</h2>
              <button onClick={() => setEditingUser(null)} className="text-xs text-muted-foreground hover:text-foreground">
                Tutup
              </button>
            </div>
            <p className="text-xs text-muted-foreground">{editingUser.email}</p>
            <form onSubmit={handleUpdateUser} className="space-y-3">
              <label className="block text-xs font-semibold">
                Nama Lengkap & Gelar
                <input
                  type="text"
                  required
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  className={input}
                />
              </label>

              <label className="block text-xs font-semibold">
                Peran Pengguna
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as any)}
                  className={input}
                >
                  <option value="guru">Guru Kelas</option>
                  <option value="pegawai">Petugas Pengawas / Pegawai</option>
                  <option value="admin">Administrator</option>
                </select>
              </label>

              {editRole === "guru" && (
                <label className="block text-xs font-semibold">
                  Ruang Kelas yang Diampu
                  <select
                    value={editClassId}
                    onChange={(e) => setEditClassId(e.target.value)}
                    className={input}
                  >
                    <option value="">-- Belum Dipetakan --</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        Kelas {c.name} {c.homeroom_name && c.homeroom_teacher_id !== editingUser.id ? `(Saat ini: ${c.homeroom_name})` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="block text-xs font-semibold">
                Ganti Kata Sandi (Kosongkan jika tidak diubah)
                <input
                  type="password"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder="Isi jika ingin mereset password"
                  className={input}
                />
              </label>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="w-1/2 rounded-xl border border-input py-2 text-xs font-bold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={updatingUser}
                  className="w-1/2 rounded-xl bg-primary text-primary-foreground py-2 text-xs font-bold"
                >
                  {updatingUser ? "Menyimpan…" : "Simpan Perubahan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TAB 5: BANK SOAL */}
      {activeTab === "questions" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-border bg-card p-4 shadow-sm">
            <span className="text-xs font-bold">Filter Soal:</span>
            <select
              value={filterClassId}
              onChange={(e) => setFilterClassId(e.target.value)}
              className="rounded-xl border border-input bg-background px-3 py-1.5 text-xs outline-none"
            >
              <option value="all">Semua Kelas</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>

            <select
              value={filterSubjectId}
              onChange={(e) => setFilterSubjectId(e.target.value)}
              className="rounded-xl border border-input bg-background px-3 py-1.5 text-xs outline-none"
            >
              <option value="all">Semua Mata Pelajaran</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>

          {loadingQuestions ? (
            <p className="text-sm text-muted-foreground">Memuat bank soal…</p>
          ) : allQuestions.length === 0 ? (
            <div className="rounded-2xl bg-muted p-6 text-center text-muted-foreground">
              Tidak ada soal yang ditemukan pada filter ini.
            </div>
          ) : (
            <div className="space-y-3">
              {allQuestions.map((q: any, idx: number) => (
                <div key={q.id} className="rounded-2xl border-2 border-border bg-card p-4 space-y-2 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="rounded-full bg-primary/10 text-primary px-2 py-0.5 text-[11px] font-bold">
                          {q.classes?.name}
                        </span>
                        <span className="rounded-full bg-secondary text-secondary-foreground px-2 py-0.5 text-[11px] font-bold">
                          {q.subjects?.name}
                        </span>
                        <span className="text-xs text-muted-foreground uppercase font-semibold">
                          ({q.kind})
                        </span>
                      </div>
                      <p className="font-semibold text-sm">{idx + 1}. {q.question}</p>
                    </div>
                    <button
                      onClick={() => handleDeleteQuestion(q.id)}
                      className="text-xs font-semibold text-destructive hover:underline shrink-0"
                    >
                      Hapus
                    </button>
                  </div>

                  {q.kind === "pg" && q.options && (
                    <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                      {q.options.map((opt: string, optIdx: number) => {
                        const isAnswer = optIdx === q.answer;
                        return (
                          <div
                            key={optIdx}
                            className={`p-1.5 rounded-lg border ${
                              isAnswer ? "border-emerald-500 bg-emerald-500/10 font-bold text-emerald-700 dark:text-emerald-300" : "border-border"
                            }`}
                          >
                            {String.fromCharCode(65 + optIdx)}. {opt} {isAnswer && "✓"}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </main>
  );
}
