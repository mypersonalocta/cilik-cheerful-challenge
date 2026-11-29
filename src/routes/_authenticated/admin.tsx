import { createFileRoute, Link, useNavigate, redirect } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useEffect, useMemo, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { adminCreateUserFn, adminDeleteUserFn } from "@/lib/admin.functions";
import { ImageUploader } from "@/components/ImageUploader";
import { WordImport } from "@/components/WordImport";
import { IndonesianDateTimePicker } from "@/components/IndonesianDateTimePicker";
import { MathRenderer } from "@/components/MathRenderer";
import { MathEditable } from "@/components/MathEditable";
import { AppLoader } from "@/components/AppLoader";
import { TeacherAssignmentPicker, type TeacherAssignmentItem } from "@/components/TeacherAssignmentPicker";
import {
  showSuccess,
  showError,
  showWarning,
  showDeleteConfirm,
} from "@/lib/swal";
import { formatIdDate, formatIdTime, formatIdDateTime, formatIdTimeRange, toLocalInputValue } from "@/lib/date-format";
import { sortQuestionsByKind } from "@/lib/exam";

export const Route = createFileRoute("/_authenticated/admin")({
  beforeLoad: async ({ context }: any) => {
    if (context.role !== "admin") {
      if (context.role === "guru") {
        throw redirect({ to: "/guru" });
      }
      if (context.role === "pegawai" || Boolean(context.profile?.is_proctor)) {
        throw redirect({ to: "/pengawas" });
      }
      throw redirect({ to: "/auth" });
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

function AdminDashboardPage() {
  const { user, profile } = Route.useRouteContext() as { user: any; profile?: any };
  const qc = useQueryClient();
  const navigate = useNavigate();

  // Query live profil admin saat ini untuk mendeteksi perubahan/pencabutan role admin
  const { data: currentAdminProfile } = useQuery({
    queryKey: ["current-user-profile", user?.id],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("*").eq("id", user?.id).maybeSingle();
      return data || profile;
    },
    initialData: profile,
    refetchInterval: 30000,
  });

  // Jika role admin dicabut dari pengguna ini, langsung alihkan ke dashboard utamanya
  useEffect(() => {
    if (currentAdminProfile && currentAdminProfile.role !== "admin") {
      const targetPath =
        currentAdminProfile.role === "pegawai" || Boolean(currentAdminProfile.is_proctor)
          ? "/pengawas"
          : "/guru";
      showWarning(
        "Akses Berubah",
        "Peran Anda telah diperbarui menjadi " +
        (currentAdminProfile.role === "guru" ? "Guru" : currentAdminProfile.role) +
        ". Mengalihkan ke dashboard utama..."
      );
      setTimeout(() => {
        navigate({ to: targetPath as any, replace: true });
      }, 1000);
    }
  }, [currentAdminProfile?.role, currentAdminProfile?.is_proctor, navigate]);

  // Tab Menu Admin
  const [activeTab, setActiveTab] = useState<"schedules" | "students" | "proctors" | "users" | "subjects" | "questions">("schedules");

  // State CRUD Mata Pelajaran
  const [newSubjectName, setNewSubjectName] = useState("");
  const [newSubjectSortOrder, setNewSubjectSortOrder] = useState<string>("");
  const [savingSubject, setSavingSubject] = useState(false);
  const [editingSubject, setEditingSubject] = useState<{ id: string; name: string; sort_order: number } | null>(null);
  const [editSubjectName, setEditSubjectName] = useState("");
  const [editSubjectSortOrder, setEditSubjectSortOrder] = useState<string>("0");
  const [updatingSubject, setUpdatingSubject] = useState(false);

  // ==========================================
  // KELAS & MATA PELAJARAN (MASTER)
  // ==========================================
  const { data: classes = [] } = useQuery<any[]>({
    queryKey: ["classes"],
    queryFn: async () => {
      const { data } = await supabase.from("classes").select("*").order("grade").order("section");
      return data || [];
    },
  });

  const { data: subjects = [] } = useQuery<any[]>({
    queryKey: ["subjects"],
    queryFn: async () => {
      const { data } = await supabase.from("subjects").select("*").order("sort_order");
      return data || [];
    },
  });

  // ==========================================
  // 1. MANAJEMEN PENGGUNA (STAF / GURU / PENGAWAS)
  // ==========================================
  const { data: profiles = [], isLoading: loadingProfiles } = useQuery<any[]>({
    queryKey: ["admin-profiles"],
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  // Query teacher_classes mapping (multi-kelas untuk guru kelas & guru bidang)
  const { data: allTeacherClasses = [] } = useQuery({
    queryKey: ["admin-teacher-classes"],
    queryFn: async () => {
      const { data, error } = await supabase.from("teacher_classes").select("teacher_id, class_id");
      if (error) {
        console.warn("teacher_classes query error:", error);
        return [];
      }
      return data || [];
    },
  });

  // Query teacher_subjects mapping (multi-mapel untuk guru kelas & guru bidang)
  const { data: allTeacherSubjects = [] } = useQuery({
    queryKey: ["admin-teacher-subjects"],
    queryFn: async () => {
      const { data, error } = await (supabase.from("teacher_subjects") as any).select("teacher_id, subject_id");
      if (error) {
        console.warn("teacher_subjects query error:", error);
        return [];
      }
      return data || [];
    },
  });

  // Query teacher_assignments mapping ketat per pasangan (teacher_id, class_id, subject_id)
  const { data: allTeacherAssignments = [] } = useQuery<any[]>({
    queryKey: ["admin-teacher-assignments"],
    queryFn: async () => {
      const { data, error } = await (supabase.from("teacher_assignments") as any).select("teacher_id, class_id, subject_id");
      if (error) {
        console.warn("teacher_assignments query error:", error);
        return [];
      }
      return data || [];
    },
  });

  // Pengaturan Aplikasi Global
  const { data: appSettings = {}, refetch: refetchSettings } = useQuery({
    queryKey: ["app_settings"],
    queryFn: async () => {
      const { data, error } = await supabase.from("app_settings").select("*");
      if (error) {
        console.warn("app_settings load failed:", error.message);
        return { essay_enabled: true };
      }
      const map: Record<string, any> = {};
      (data || []).forEach((row: any) => {
        map[row.key] = row.value;
      });
      return map;
    },
  });
  const essayEnabled = appSettings["essay_enabled"] !== false;

  const handleToggleEssay = async (enabled: boolean) => {
    const { error } = await (supabase.from("app_settings") as any)
      .upsert({ key: "essay_enabled", value: enabled, updated_at: new Date().toISOString() });
    if (error) {
      if (
        error.message.includes("app_settings") ||
        error.message.includes("schema cache") ||
        error.message.includes("does not exist")
      ) {
        showError(
          "Tabel Belum Dibuat di Supabase",
          "Tabel app_settings belum dibuat di database Supabase. Silakan jalankan skrip migrasi terbaru di Supabase SQL Editor."
        );
      } else {
        showError("Gagal Mengubah Pengaturan", error.message);
      }
    } else {
      refetchSettings();
      showSuccess(
        "Pengaturan Disimpan",
        `Fitur pembuatan soal esai telah ${enabled ? "diaktifkan" : "dinonaktifkan"}.`
      );
    }
  };

  const [filterUserRole, setFilterUserRole] = useState<"all" | "admin" | "guru_kelas" | "guru_bidang">("all");
  const [searchUser, setSearchUser] = useState("");

  const filteredProfiles = useMemo(() => {
    return profiles.filter((p) => {
      const isGuru = p.role === "guru";
      const teacherType = p.teacher_type || "kelas";

      let matchRole = true;
      if (filterUserRole === "admin") {
        matchRole = p.role === "admin";
      } else if (filterUserRole === "guru_kelas") {
        matchRole = isGuru && teacherType === "kelas";
      } else if (filterUserRole === "guru_bidang") {
        matchRole = isGuru && teacherType === "bidang";
      }

      const q = searchUser.trim().toLowerCase();
      const matchSearch = !q || p.full_name?.toLowerCase().includes(q) || p.email?.toLowerCase().includes(q);
      return matchRole && matchSearch;
    });
  }, [profiles, filterUserRole, searchUser]);

  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newFullName, setNewFullName] = useState("");
  const [newRoleCategory, setNewRoleCategory] = useState<"guru_kelas" | "guru_bidang">("guru_kelas");
  const [newIsProctor, setNewIsProctor] = useState(false);
  const [newAssignedClassId, setNewAssignedClassId] = useState("");
  const [newSubjectClassIds, setNewSubjectClassIds] = useState<string[]>([]);
  const [newAssignedSubjectIds, setNewAssignedSubjectIds] = useState<string[]>([]);
  const [newAssignments, setNewAssignments] = useState<TeacherAssignmentItem[]>([]);
  const [newProctorScheduleIds, setNewProctorScheduleIds] = useState<string[]>([]);
  const [creatingUser, setCreatingUser] = useState(false);

  // State Edit User
  const [editingUser, setEditingUser] = useState<any | null>(null);
  const [editFullName, setEditFullName] = useState("");
  const [editRoleCategory, setEditRoleCategory] = useState<"guru_kelas" | "guru_bidang" | "admin">("guru_kelas");
  const [editIsProctor, setEditIsProctor] = useState(false);
  const [editClassId, setEditClassId] = useState("");
  const [editSubjectClassIds, setEditSubjectClassIds] = useState<string[]>([]);
  const [editAssignedSubjectIds, setEditAssignedSubjectIds] = useState<string[]>([]);
  const [editAssignments, setEditAssignments] = useState<TeacherAssignmentItem[]>([]);
  const [editProctorScheduleIds, setEditProctorScheduleIds] = useState<string[]>([]);
  const [editPassword, setEditPassword] = useState("");
  const [updatingUser, setUpdatingUser] = useState(false);

  const openEditUserModal = (p: any) => {
    setEditingUser(p);
    setEditFullName(p.full_name);
    setEditIsProctor(Boolean(p.is_proctor));

    if (p.role === "admin") {
      setEditRoleCategory("admin");
    } else if (p.teacher_type === "bidang") {
      setEditRoleCategory("guru_bidang");
    } else {
      setEditRoleCategory("guru_kelas");
    }

    const assigned = classes.find((c) => c.homeroom_teacher_id === p.id);
    setEditClassId(assigned ? assigned.id : "");

    const tClasses = allTeacherClasses
      .filter((tc: any) => tc.teacher_id === p.id)
      .map((tc: any) => tc.class_id);
    // Gabungkan homeroom class jika belum ada di teacher_classes
    const mergedClassIds = Array.from(new Set([...(assigned ? [assigned.id] : []), ...tClasses]));
    setEditSubjectClassIds(mergedClassIds);

    const tSubjects = allTeacherSubjects
      .filter((ts: any) => ts.teacher_id === p.id)
      .map((ts: any) => ts.subject_id);
    setEditAssignedSubjectIds(tSubjects);

    const tAssignments: TeacherAssignmentItem[] = allTeacherAssignments
      .filter((ta: any) => ta.teacher_id === p.id)
      .map((ta: any) => ({ class_id: ta.class_id, subject_id: ta.subject_id }));
    setEditAssignments(tAssignments);

    // Ambil jadwal ujian yang ditugaskan ke guru ini sebagai pengawas
    const assignedSchedIds = proctors
      .filter((pr: any) => pr.proctor_id === p.id)
      .map((pr: any) => pr.schedule_id);
    setEditProctorScheduleIds(assignedSchedIds);

    setEditPassword("");
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setUpdatingUser(true);

    try {
      const finalRole = editRoleCategory === "admin" ? "admin" : "guru";
      const teacherType = editRoleCategory === "admin" ? null : editRoleCategory === "guru_bidang" ? "bidang" : "kelas";

      const { error: rpcErr } = await (supabase.rpc as any)("admin_update_user", {
        p_user_id: editingUser.id,
        p_full_name: editFullName.trim(),
        p_role: finalRole,
        p_class_id: teacherType === "kelas" ? (editClassId || editAssignments[0]?.class_id || null) : null,
        p_password: editPassword.trim() || null,
        p_is_proctor: editIsProctor,
        p_teacher_type: teacherType,
        p_assigned_class_ids: null,
        p_proctor_schedule_ids: editIsProctor && editProctorScheduleIds.length > 0 ? editProctorScheduleIds : null,
        p_assigned_subject_ids: null,
        p_assignments: finalRole === "guru" && editAssignments.length > 0 ? editAssignments : null,
      });

      if (rpcErr) {
        showError("Gagal Memperbarui Pengguna", rpcErr.message);
      } else {
        showSuccess("Berhasil Diperbarui", "Data pengguna dan peran berhasil disimpan!");
        setEditingUser(null);
        qc.invalidateQueries({ queryKey: ["admin-profiles"] });
        qc.invalidateQueries({ queryKey: ["classes"] });
        qc.invalidateQueries({ queryKey: ["admin-teacher-classes"] });
        qc.invalidateQueries({ queryKey: ["admin-teacher-subjects"] });
        qc.invalidateQueries({ queryKey: ["admin-teacher-assignments"] });
        qc.invalidateQueries({ queryKey: ["admin-proctors"] });
      }
    } catch (err: any) {
      showError("Terjadi Kesalahan", err.message);
    } finally {
      setUpdatingUser(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingUser(true);

    try {
      const finalRole = "guru";
      const teacherType = newRoleCategory === "guru_bidang" ? "bidang" : "kelas";

      const { error: rpcErr } = await (supabase.rpc as any)("admin_create_user", {
        p_email: newEmail.trim(),
        p_password: newPassword,
        p_full_name: newFullName.trim(),
        p_role: finalRole,
        p_class_id: teacherType === "kelas" ? (newAssignedClassId || newAssignments[0]?.class_id || null) : null,
        p_is_proctor: newIsProctor,
        p_teacher_type: teacherType,
        p_assigned_class_ids: null,
        p_proctor_schedule_ids: newIsProctor && newProctorScheduleIds.length > 0 ? newProctorScheduleIds : null,
        p_assigned_subject_ids: null,
        p_assignments: newAssignments.length > 0 ? newAssignments : null,
      });

      if (!rpcErr) {
        showSuccess("Pengguna Didaftarkan", `Akun ${newFullName.trim()} berhasil dibuat dan langsung aktif!`);
        setNewEmail("");
        setNewPassword("");
        setNewFullName("");
        setNewRoleCategory("guru_kelas");
        setNewIsProctor(false);
        setNewAssignedClassId("");
        setNewSubjectClassIds([]);
        setNewAssignedSubjectIds([]);
        setNewAssignments([]);
        setNewProctorScheduleIds([]);
        qc.invalidateQueries({ queryKey: ["admin-profiles"] });
        qc.invalidateQueries({ queryKey: ["classes"] });
        qc.invalidateQueries({ queryKey: ["admin-teacher-classes"] });
        qc.invalidateQueries({ queryKey: ["admin-teacher-subjects"] });
        qc.invalidateQueries({ queryKey: ["admin-teacher-assignments"] });
        qc.invalidateQueries({ queryKey: ["admin-proctors"] });
        setCreatingUser(false);
        return;
      }

      showError("Gagal Mendaftarkan Pengguna", rpcErr.message);
    } catch (err: any) {
      showError("Gagal Mendaftarkan", err.message);
    } finally {
      setCreatingUser(false);
    }
  };

  // === HANDLER CRUD MATA PELAJARAN ===
  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newSubjectName.trim();
    if (!trimmedName) return;

    // Buat slug ID valid sesuai constraint ^[a-z0-9_]+$
    let baseSlug = trimmedName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
    if (!baseSlug) baseSlug = `mapel_${Date.now()}`;

    const existingIds = new Set(subjects.map((s) => s.id));
    let finalId = baseSlug;
    let suffix = 2;
    while (existingIds.has(finalId)) {
      finalId = `${baseSlug}_${suffix++}`;
    }

    const maxSort = subjects.reduce((max, s: any) => Math.max(max, Number(s.sort_order) || 0), 0);
    const sortOrder = newSubjectSortOrder.trim() !== "" ? Number(newSubjectSortOrder) || 0 : maxSort + 1;

    setSavingSubject(true);
    try {
      const { error } = await (supabase.from("subjects") as any).insert({
        id: finalId,
        name: trimmedName,
        sort_order: sortOrder,
      });
      if (error) {
        showError("Gagal Menambah Mapel", error.message);
      } else {
        showSuccess("Mapel Ditambahkan", `Mata pelajaran "${trimmedName}" berhasil ditambahkan.`);
        setNewSubjectName("");
        setNewSubjectSortOrder("");
        qc.invalidateQueries({ queryKey: ["subjects"] });
      }
    } finally {
      setSavingSubject(false);
    }
  };

  const handleUpdateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSubject) return;
    const trimmedName = editSubjectName.trim();
    if (!trimmedName) return;

    setUpdatingSubject(true);
    try {
      const { error } = await (supabase.from("subjects") as any)
        .update({
          name: trimmedName,
          sort_order: Number(editSubjectSortOrder) || 0,
        })
        .eq("id", editingSubject.id);

      if (error) {
        showError("Gagal Memperbarui Mapel", error.message);
      } else {
        showSuccess("Mapel Diperbarui", `Mata pelajaran "${trimmedName}" berhasil diperbarui.`);
        setEditingSubject(null);
        qc.invalidateQueries({ queryKey: ["subjects"] });
      }
    } finally {
      setUpdatingSubject(false);
    }
  };

  const handleDeleteSubject = async (subj: { id: string; name: string }) => {
    const confirmed = await showDeleteConfirm(
      `mata pelajaran ${subj.name}`
    );
    if (!confirmed) return;

    const { error } = await (supabase.from("subjects") as any).delete().eq("id", subj.id);
    if (error) {
      if (error.message.toLowerCase().includes("foreign key") || error.code === "23503") {
        showError(
          "Tidak Dapat Menghapus Mapel",
          `Mata pelajaran "${subj.name}" masih digunakan oleh bank soal atau jadwal ujian. Hapus soal/jadwal terkait terlebih dahulu.`
        );
      } else {
        showError("Gagal Menghapus Mapel", error.message);
      }
    } else {
      showSuccess("Mapel Dihapus", `Mata pelajaran "${subj.name}" berhasil dihapus.`);
      qc.invalidateQueries({ queryKey: ["subjects"] });
      qc.invalidateQueries({ queryKey: ["admin-teacher-subjects"] });
    }
  };

  const handleDeleteUser = async (id: string, name: string) => {
    const confirmed = await showDeleteConfirm(`akun pengguna ${name}`);
    if (!confirmed) return;

    try {
      const { error: rpcErr } = await (supabase.rpc as any)("admin_delete_user", { p_user_id: id });
      if (!rpcErr) {
        showSuccess("Akun Dihapus", `Pengguna ${name} berhasil dihapus.`);
        qc.invalidateQueries({ queryKey: ["admin-profiles"] });
        qc.invalidateQueries({ queryKey: ["classes"] });
        return;
      }

      const res = await adminDeleteUserFn({ data: { userId: id } });
      if (!res.success) {
        showError("Gagal Menghapus Akun", res.error || rpcErr.message);
      } else {
        showSuccess("Akun Dihapus", `Pengguna ${name} berhasil dihapus.`);
        qc.invalidateQueries({ queryKey: ["admin-profiles"] });
        qc.invalidateQueries({ queryKey: ["classes"] });
      }
    } catch (err: any) {
      showError("Gagal Menghapus", err.message);
    }
  };

  // ==========================================
  // 2. DATA SISWA & PEMETAAN NIS KE KELAS (CRUD)
  // ==========================================
  const [studentNis, setStudentNis] = useState("");
  const [studentName, setStudentName] = useState("");
  const [studentClassId, setStudentClassId] = useState("");
  const [isExistingStudent, setIsExistingStudent] = useState(false);
  const [lookingUpNis, setLookingUpNis] = useState(false);
  const [savingStudent, setSavingStudent] = useState(false);

  const [studentFilterClass, setStudentFilterClass] = useState("all");
  const [studentSearch, setStudentSearch] = useState("");

  // Edit Siswa Modal State
  const [editingStudent, setEditingStudent] = useState<any | null>(null);
  const [editStudentNis, setEditStudentNis] = useState("");
  const [editStudentName, setEditStudentName] = useState("");
  const [editStudentClassId, setEditStudentClassId] = useState("");
  const [editStudentActive, setEditStudentActive] = useState(true);
  const [updatingStudent, setUpdatingStudent] = useState(false);

  // Bulk Import Siswa (.txt) Modal State
  const [showBulkStudentModal, setShowBulkStudentModal] = useState(false);
  const [bulkTxtContent, setBulkTxtContent] = useState("");
  const [bulkImporting, setBulkImporting] = useState(false);
  const [bulkPreview, setBulkPreview] = useState<
    Array<{
      nis: string;
      name: string;
      rawClass: string;
      classId: string | null;
      className: string | null;
      status: "valid" | "invalid_nis" | "invalid_name" | "class_not_found";
      message?: string;
    }>
  >([]);

  useEffect(() => {
    const trimmedNis = studentNis.trim();
    if (!trimmedNis || trimmedNis.length < 3) {
      setIsExistingStudent(false);
      return;
    }

    const timer = setTimeout(async () => {
      setLookingUpNis(true);
      try {
        const { data, error } = await (supabase.from("students") as any)
          .select("id, name, class_id")
          .eq("nis", trimmedNis)
          .maybeSingle();

        if (!error && data) {
          setStudentName((data as any).name);
          setIsExistingStudent(true);
          if ((data as any).class_id && !studentClassId) {
            setStudentClassId((data as any).class_id);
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

  const filteredStudents = useMemo(() => {
    return students.filter((s: any) => {
      const q = studentSearch.trim().toLowerCase();
      if (!q) return true;
      return s.name?.toLowerCase().includes(q) || s.nis?.toLowerCase().includes(q);
    });
  }, [students, studentSearch]);

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedNis = studentNis.trim();
    const trimmedName = studentName.trim();

    if (!trimmedNis || !studentClassId) {
      showWarning("Data Belum Lengkap", "Harap isi NIS dan pilih Kelas tujuan.");
      return;
    }
    if (!trimmedName) {
      showWarning("Nama Diperlukan", "Nama siswa belum diisi. Masukkan nama lengkap siswa.");
      return;
    }

    setSavingStudent(true);
    const { error } = await (supabase.from("students") as any).upsert(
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
      showError("Gagal Memetakan Siswa", error.message);
    } else {
      showSuccess("Siswa Dipetakan", `Siswa ${trimmedName} (NIS: ${trimmedNis}) berhasil disimpan!`);
      setStudentNis("");
      setStudentName("");
      setIsExistingStudent(false);
      qc.invalidateQueries({ queryKey: ["admin-students"] });
    }
  };

  const openEditStudentModal = (st: any) => {
    setEditingStudent(st);
    setEditStudentNis(st.nis);
    setEditStudentName(st.name);
    setEditStudentClassId(st.class_id);
    setEditStudentActive(st.is_active);
  };

  const handleUpdateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStudent) return;
    setUpdatingStudent(true);

    const { error } = await (supabase.from("students") as any)
      .update({
        nis: editStudentNis.trim(),
        name: editStudentName.trim(),
        class_id: editStudentClassId,
        is_active: editStudentActive,
      })
      .eq("id", editingStudent.id);

    setUpdatingStudent(false);

    if (error) {
      showError("Gagal Memperbarui Siswa", error.message);
    } else {
      showSuccess("Data Siswa Diperbarui", `Data ${editStudentName} berhasil disimpan.`);
      setEditingStudent(null);
      qc.invalidateQueries({ queryKey: ["admin-students"] });
    }
  };

  const handleDeleteStudent = async (id: string, name: string) => {
    const confirmed = await showDeleteConfirm(`data siswa "${name}"`);
    if (!confirmed) return;
    const { error } = await supabase.from("students").delete().eq("id", id);
    if (error) {
      showError("Gagal Menghapus Siswa", error.message);
    } else {
      showSuccess("Siswa Dihapus", `Data siswa ${name} berhasil dihapus.`);
      qc.invalidateQueries({ queryKey: ["admin-students"] });
    }
  };

  // Helper Pencocokan Nama Kelas untuk Bulk Import
  const findClassMatch = (classQuery: string) => {
    let qNorm = classQuery.trim().toLowerCase().replace(/^kelas\s*/, "").replace(/\s+/g, "");
    // Konversi Romawi ke angka jika pengguna menginput format lama (IV, V, VI)
    qNorm = qNorm
      .replace(/^iv/, "4")
      .replace(/^vi/, "6")
      .replace(/^v/, "5");

    // Cari exact match atau kemiripan nama
    const found = classes.find((c: any) => {
      let cNorm = c.name.toLowerCase().trim().replace(/^kelas\s*/, "").replace(/\s+/g, "");
      cNorm = cNorm
        .replace(/^iv/, "4")
        .replace(/^vi/, "6")
        .replace(/^v/, "5");
      return cNorm === qNorm || c.name.toLowerCase().replace(/\s+/g, "") === qNorm;
    });
    return found || null;
  };

  // Parsing konten file txt ke daftar calon siswa
  const parseBulkTxt = (text: string) => {
    const lines = text.split("\n");
    const result: Array<{
      nis: string;
      name: string;
      rawClass: string;
      classId: string | null;
      className: string | null;
      status: "valid" | "invalid_nis" | "invalid_name" | "class_not_found";
      message?: string;
    }> = [];

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;

      // Pisahkan dengan tanda koma, titik koma, atau tab (fleksibel)
      let parts: string[] = [];
      if (line.includes(",")) {
        parts = line.split(",").map((p) => p.trim());
      } else if (line.includes(";")) {
        parts = line.split(";").map((p) => p.trim());
      } else if (line.includes("\t")) {
        parts = line.split("\t").map((p) => p.trim());
      } else {
        parts = [line];
      }

      const nis = parts[0] || "";
      const name = parts[1] || "";
      const rawClass = parts[2] || "";

      if (!nis) {
        result.push({
          nis,
          name,
          rawClass,
          classId: null,
          className: null,
          status: "invalid_nis",
          message: "NIS kosong",
        });
        continue;
      }

      if (!name) {
        result.push({
          nis,
          name,
          rawClass,
          classId: null,
          className: null,
          status: "invalid_name",
          message: "Nama siswa kosong",
        });
        continue;
      }

      const matchedClass = findClassMatch(rawClass);
      if (!matchedClass) {
        result.push({
          nis,
          name,
          rawClass,
          classId: null,
          className: null,
          status: "class_not_found",
          message: `Kelas "${rawClass}" tidak ditemukan`,
        });
      } else {
        result.push({
          nis,
          name,
          rawClass,
          classId: matchedClass.id,
          className: matchedClass.name,
          status: "valid",
        });
      }
    }

    return result;
  };

  // Handler upload file .txt
  const handleBulkFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      const content = String(evt.target?.result || "");
      setBulkTxtContent(content);
      const parsed = parseBulkTxt(content);
      setBulkPreview(parsed);
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  // Handler teks area diubah manual
  const handleBulkTextChange = (text: string) => {
    setBulkTxtContent(text);
    const parsed = parseBulkTxt(text);
    setBulkPreview(parsed);
  };

  // Simpan data hasil import banyak ke Supabase
  const handleExecuteBulkImport = async () => {
    const validRows = bulkPreview.filter((item) => item.status === "valid" && item.classId);

    if (validRows.length === 0) {
      showWarning("Tidak Ada Data Valid", "Tidak ada baris data murid yang valid untuk diimport.");
      return;
    }

    setBulkImporting(true);

    const payload = validRows.map((r) => ({
      nis: r.nis,
      name: r.name,
      class_id: r.classId!,
      is_active: true,
    }));

    try {
      const { error } = await (supabase.from("students") as any).upsert(payload, { onConflict: "nis" });
      if (error) throw error;

      showSuccess(
        "Import Berhasil!",
        `Sebanyak ${validRows.length} data siswa berhasil diimport dan dipetakan ke kelas masing-masing.`
      );
      setShowBulkStudentModal(false);
      setBulkTxtContent("");
      setBulkPreview([]);
      qc.invalidateQueries({ queryKey: ["admin-students"] });
    } catch (err: any) {
      showError("Gagal Mengimpor Siswa", err.message);
    } finally {
      setBulkImporting(false);
    }
  };

  // ==========================================
  // 3. JADWAL UJIAN (CRUD + FILTER KELAS & MAPEL)
  // ==========================================
  const { data: schedules = [], isLoading: loadingSchedules } = useQuery<any[]>({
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
    refetchInterval: 20000, // Cadangan 20 detik (update instan ditangani Realtime)
  });

  // Sinkronisasi realtime instan antara Admin, Pengguna, dan Pengawas
  useEffect(() => {
    const channel = supabase
      .channel("admin-realtime-sync")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "exam_schedules" },
        () => {
          qc.invalidateQueries({ queryKey: ["admin-schedules"] });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "profiles" },
        async (payload: any) => {
          qc.invalidateQueries({ queryKey: ["admin-profiles"] });
          qc.invalidateQueries({ queryKey: ["current-user-profile"] });

          // Periksa apakah perubahan ini mencabut peran admin dari user saat ini
          const changedUser = payload?.new;
          if (changedUser && changedUser.id === user?.id) {
            if (changedUser.role !== "admin") {
              const targetPath = changedUser.role === "pegawai" || Boolean(changedUser.is_proctor) ? "/pengawas" : "/guru";
              showWarning("Peran Diperbarui", "Peran akun Anda telah diperbarui oleh administrator. Mengalihkan ke dashboard Anda...");
              setTimeout(() => {
                navigate({ to: targetPath as any, replace: true });
              }, 1200);
            }
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "exam_proctors" },
        () => {
          qc.invalidateQueries({ queryKey: ["admin-proctors"] });
          qc.invalidateQueries({ queryKey: ["admin-profiles"] });
          qc.invalidateQueries({ queryKey: ["current-user-profile"] });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "teacher_classes" },
        () => {
          qc.invalidateQueries({ queryKey: ["admin-teacher-classes"] });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "teacher_subjects" },
        () => {
          qc.invalidateQueries({ queryKey: ["admin-teacher-subjects"] });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "teacher_assignments" },
        () => {
          qc.invalidateQueries({ queryKey: ["admin-teacher-assignments"] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [qc, user?.id, navigate]);

  // Rotasi token langsung dari sisi Admin
  const [rotatingTokenId, setRotatingTokenId] = useState<string | null>(null);
  const handleAdminRotateToken = async (scheduleId: string, label: string) => {
    setRotatingTokenId(scheduleId);
    try {
      const { data, error } = await (supabase.rpc as any)("rotate_access_token", {
        p_schedule: scheduleId,
      });
      if (error) throw error;
      showSuccess("Token Diperbarui", `Token sesi untuk ${label} berhasil diperbarui: ${data}`);
      qc.invalidateQueries({ queryKey: ["admin-schedules"] });
    } catch (err: any) {
      showError("Gagal Merotasi Token", err.message);
    } finally {
      setRotatingTokenId(null);
    }
  };

  const [filterSchedClassId, setFilterSchedClassId] = useState("all");
  const [filterSchedSubjectId, setFilterSchedSubjectId] = useState("all");
  const [scheduleSearch, setScheduleSearch] = useState("");

  const filteredSchedules = useMemo(() => {
    return schedules.filter((s: any) => {
      const matchClass = filterSchedClassId === "all" || s.class_id === filterSchedClassId;
      const matchSubject = filterSchedSubjectId === "all" || s.subject_id === filterSchedSubjectId;
      const q = scheduleSearch.trim().toLowerCase();
      const matchSearch =
        !q ||
        s.classes?.name?.toLowerCase().includes(q) ||
        s.subjects?.name?.toLowerCase().includes(q) ||
        s.room?.toLowerCase().includes(q) ||
        s.access_token?.toLowerCase().includes(q);
      return matchClass && matchSubject && matchSearch;
    });
  }, [schedules, filterSchedClassId, filterSchedSubjectId, scheduleSearch]);

  const [schedClassId, setSchedClassId] = useState("");
  const [schedSubjectId, setSchedSubjectId] = useState("");
  const [schedStartsAt, setSchedStartsAt] = useState("");
  const [schedEndsAt, setSchedEndsAt] = useState("");
  const [schedDuration, setSchedDuration] = useState("60");
  const [schedRoom, setSchedRoom] = useState("Ruang Lab Komputer");
  const [savingSched, setSavingSched] = useState(false);

  // Edit Schedule Modal State
  const [editingSchedule, setEditingSchedule] = useState<any | null>(null);
  const [editSchedClassId, setEditSchedClassId] = useState("");
  const [editSchedSubjectId, setEditSchedSubjectId] = useState("");
  const [editSchedStartsAt, setEditSchedStartsAt] = useState("");
  const [editSchedEndsAt, setEditSchedEndsAt] = useState("");
  const [editSchedDuration, setEditSchedDuration] = useState("60");
  const [editSchedRoom, setEditSchedRoom] = useState("");
  const [editSchedToken, setEditSchedToken] = useState("");
  const [updatingSched, setUpdatingSched] = useState(false);

  const calcMinutes = (start: string, end: string) => {
    const diff = Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60000);
    return Number.isFinite(diff) && diff > 0 ? String(diff) : "";
  };
  useEffect(() => {
    if (schedStartsAt && schedEndsAt) setSchedDuration(calcMinutes(schedStartsAt, schedEndsAt));
  }, [schedStartsAt, schedEndsAt]);
  useEffect(() => {
    if (editSchedStartsAt && editSchedEndsAt)
      setEditSchedDuration(calcMinutes(editSchedStartsAt, editSchedEndsAt));
  }, [editSchedStartsAt, editSchedEndsAt]);

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schedClassId || !schedSubjectId || !schedStartsAt || !schedEndsAt) {
      showWarning("Data Belum Lengkap", "Harap isi kelas, mata pelajaran, dan jadwal waktu ujian.");
      return;
    }

    const startMs = new Date(schedStartsAt).getTime();
    const endMs = new Date(schedEndsAt).getTime();

    if (endMs <= startMs) {
      showWarning("Waktu Tidak Valid", "Waktu berakhir ujian harus lebih besar dari waktu mulai.");
      return;
    }

    const trimmedRoom = schedRoom.trim().toLowerCase();

    // 1. Validasi Bentrok Ruangan dan Jam (2 mapel tidak boleh di jam & ruang sama)
    const roomConflict = schedules.find((s: any) => {
      if (!s.room || !trimmedRoom) return false;
      if (s.room.trim().toLowerCase() !== trimmedRoom) return false;
      const sStart = new Date(s.starts_at).getTime();
      const sEnd = new Date(s.ends_at).getTime();
      return startMs < sEnd && endMs > sStart;
    });

    if (roomConflict) {
      showError(
        "Ruangan Sudah Terpakai",
        `Ruangan "${schedRoom.trim()}" sudah dijadwalkan untuk ujian ${roomConflict.subjects?.name || "mata pelajaran lain"} (Kelas ${roomConflict.classes?.name || ""}) pada ${formatIdTimeRange(roomConflict.starts_at, roomConflict.ends_at)}.`
      );
      return;
    }

    // 2. Validasi Bentrok Kelas dan Jam (1 kelas tidak boleh ada 2 ujian bersamaan)
    const classConflict = schedules.find((s: any) => {
      if (s.class_id !== schedClassId) return false;
      const sStart = new Date(s.starts_at).getTime();
      const sEnd = new Date(s.ends_at).getTime();
      return startMs < sEnd && endMs > sStart;
    });

    if (classConflict) {
      showError(
        "Jadwal Kelas Bentrok",
        `Kelas ini sudah memiliki jadwal ujian ${classConflict.subjects?.name || "mata pelajaran lain"} pada waktu tersebut.`
      );
      return;
    }

    setSavingSched(true);

    const generatedToken = Math.random().toString(36).substring(2, 8).toUpperCase();

    const { error } = await (supabase.from("exam_schedules") as any).insert({
      class_id: schedClassId,
      subject_id: schedSubjectId,
      starts_at: new Date(schedStartsAt).toISOString(),
      ends_at: new Date(schedEndsAt).toISOString(),
      duration_minutes: Number(schedDuration),
      room: schedRoom.trim(),
      access_token: generatedToken,
    });
    setSavingSched(false);

    if (error) {
      showError("Gagal Membuat Jadwal", error.message);
    } else {
      showSuccess("Jadwal Dibuat", `Jadwal ujian berhasil dipetakan dengan Token: ${generatedToken}`);
      setSchedClassId("");
      setSchedSubjectId("");
      setSchedStartsAt("");
      setSchedEndsAt("");
      qc.invalidateQueries({ queryKey: ["admin-schedules"] });
    }
  };

  const openEditScheduleModal = (s: any) => {
    setEditingSchedule(s);
    setEditSchedClassId(s.class_id);
    setEditSchedSubjectId(s.subject_id);
    setEditSchedStartsAt(toLocalInputValue(s.starts_at));
    setEditSchedEndsAt(toLocalInputValue(s.ends_at));
    setEditSchedDuration(String(s.duration_minutes || 60));
    setEditSchedRoom(s.room || "");
    setEditSchedToken(s.access_token || "");
  };

  const handleUpdateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSchedule) return;

    const startMs = new Date(editSchedStartsAt).getTime();
    const endMs = new Date(editSchedEndsAt).getTime();

    if (endMs <= startMs) {
      showWarning("Waktu Tidak Valid", "Waktu berakhir ujian harus lebih besar dari waktu mulai.");
      return;
    }

    const trimmedRoom = editSchedRoom.trim().toLowerCase();

    // 1. Validasi Bentrok Ruangan dan Jam
    const roomConflict = schedules.find((s: any) => {
      if (s.id === editingSchedule.id) return false;
      if (!s.room || !trimmedRoom) return false;
      if (s.room.trim().toLowerCase() !== trimmedRoom) return false;
      const sStart = new Date(s.starts_at).getTime();
      const sEnd = new Date(s.ends_at).getTime();
      return startMs < sEnd && endMs > sStart;
    });

    if (roomConflict) {
      showError(
        "Bentrok Ruangan Ujian!",
        `Ruangan "${editSchedRoom.trim()}" sudah digunakan untuk ujian ${roomConflict.subjects?.name || "mapel lain"} (Kelas ${roomConflict.classes?.name || ""}) pada ${formatIdTimeRange(roomConflict.starts_at, roomConflict.ends_at)}.`
      );
      return;
    }

    // 2. Validasi Bentrok Kelas dan Jam
    const classConflict = schedules.find((s: any) => {
      if (s.id === editingSchedule.id) return false;
      if (s.class_id !== editSchedClassId) return false;
      const sStart = new Date(s.starts_at).getTime();
      const sEnd = new Date(s.ends_at).getTime();
      return startMs < sEnd && endMs > sStart;
    });

    if (classConflict) {
      showError(
        "Bentrok Jadwal Kelas!",
        `Kelas ini sudah memiliki jadwal ujian ${classConflict.subjects?.name || "mapel lain"} pada jam tersebut.`
      );
      return;
    }

    setUpdatingSched(true);

    const { error } = await (supabase.from("exam_schedules") as any)
      .update({
        class_id: editSchedClassId,
        subject_id: editSchedSubjectId,
        starts_at: new Date(editSchedStartsAt).toISOString(),
        ends_at: new Date(editSchedEndsAt).toISOString(),
        duration_minutes: Number(editSchedDuration),
        room: editSchedRoom.trim(),
        access_token: editSchedToken.trim().toUpperCase(),
      })
      .eq("id", editingSchedule.id);

    setUpdatingSched(false);

    if (error) {
      showError("Gagal Memperbarui Jadwal", error.message);
    } else {
      showSuccess("Jadwal Diperbarui", "Perubahan jadwal ujian berhasil disimpan!");
      setEditingSchedule(null);
      qc.invalidateQueries({ queryKey: ["admin-schedules"] });
    }
  };

  const handleDeleteSchedule = async (id: string, label: string) => {
    const confirmed = await showDeleteConfirm(`jadwal ujian ${label}`);
    if (!confirmed) return;
    const { error } = await supabase.from("exam_schedules").delete().eq("id", id);
    if (error) {
      showError("Gagal Menghapus Jadwal", error.message);
    } else {
      showSuccess("Jadwal Dihapus", "Jadwal ujian berhasil dihapus.");
      qc.invalidateQueries({ queryKey: ["admin-schedules"] });
    }
  };

  // ==========================================
  // 4. PENUGASAN PENGAWAS (CRUD + FILTER KELAS)
  // ==========================================
  const { data: proctors = [] } = useQuery<any[]>({
    queryKey: ["admin-proctors"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("exam_proctors")
        .select(`
          schedule_id, proctor_id,
          exam_schedules (id, room, class_id, starts_at, ends_at, classes(id, name), subjects(name)),
          profiles (id, full_name, email)
        `);
      if (error) throw error;
      return data || [];
    },
  });

  const [filterProctorClassId, setFilterProctorClassId] = useState("all");
  const [filterProctorSearch, setFilterProctorSearch] = useState("");

  const filteredProctors = useMemo(() => {
    // 1. Data penugasan spesifik dari tabel exam_proctors
    const list: any[] = [...proctors];

    // 2. Tambahkan guru/staf yang memiliki role pengawas (is_proctor === true) namun belum dipetakan ke jadwal tertentu (bertugas di Semua Kelas Ujian)
    const assignedProctorIds = new Set(proctors.map((pr: any) => pr.proctor_id));
    profiles.forEach((p) => {
      if (p.is_proctor && !assignedProctorIds.has(p.id)) {
        list.push({
          schedule_id: null,
          proctor_id: p.id,
          is_general: true,
          profiles: p,
          exam_schedules: {
            classes: { name: "Semua Kelas Ujian" },
            subjects: { name: "Semua Mata Pelajaran" },
            room: "Semua Ruangan",
          },
        });
      }
    });

    return list.filter((pr: any) => {
      const schedClassId = pr.exam_schedules?.classes?.id || pr.exam_schedules?.class_id;
      const matchClass =
        filterProctorClassId === "all" ||
        schedClassId === filterProctorClassId ||
        pr.is_general;

      const q = filterProctorSearch.trim().toLowerCase();
      const matchSearch =
        !q ||
        pr.profiles?.full_name?.toLowerCase().includes(q) ||
        pr.profiles?.email?.toLowerCase().includes(q) ||
        pr.exam_schedules?.classes?.name?.toLowerCase().includes(q) ||
        pr.exam_schedules?.subjects?.name?.toLowerCase().includes(q) ||
        pr.exam_schedules?.room?.toLowerCase().includes(q);
      return matchClass && matchSearch;
    });
  }, [proctors, profiles, filterProctorClassId, filterProctorSearch]);

  const [assignScheduleId, setAssignScheduleId] = useState("");
  const [assignProctorId, setAssignProctorId] = useState("");
  const [assigning, setAssigning] = useState(false);

  const formatScheduleLabel = (s: any) => {
    const className = s.classes?.name ? `Kelas ${s.classes.name}` : "-";
    const subjectName = s.subjects?.name || "-";
    const room = s.room || "-";
    let timeInfo = "";
    if (s.starts_at) {
      timeInfo = ` — ${formatIdTimeRange(s.starts_at, s.ends_at)}`;
    }
    return `${className} · ${subjectName} (${room})${timeInfo}`;
  };

  // Edit Proctor Modal State
  const [editingProctor, setEditingProctor] = useState<any | null>(null);
  const [editAssignScheduleId, setEditAssignScheduleId] = useState("");
  const [editAssignProctorId, setEditAssignProctorId] = useState("");
  const [updatingProctor, setUpdatingProctor] = useState(false);

  const handleAssignProctor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignScheduleId || !assignProctorId) {
      showWarning("Pilihan Kurang", "Pilih jadwal ruangan dan petugas pengawas.");
      return;
    }

    // Validasi bentrok waktu: 1 pengawas hanya bisa mengawasi 1 kelas dalam satu waktu
    const targetSchedule = schedules.find((s: any) => s.id === assignScheduleId);
    if (targetSchedule && targetSchedule.starts_at && targetSchedule.ends_at) {
      const targetStart = new Date(targetSchedule.starts_at).getTime();
      const targetEnd = new Date(targetSchedule.ends_at).getTime();

      const existingAssignment = proctors.find((pr: any) => {
        if (pr.proctor_id !== assignProctorId) return false;
        if (!pr.exam_schedules?.starts_at || !pr.exam_schedules?.ends_at) return false;
        const prStart = new Date(pr.exam_schedules.starts_at).getTime();
        const prEnd = new Date(pr.exam_schedules.ends_at).getTime();
        return targetStart < prEnd && targetEnd > prStart;
      });

      if (existingAssignment) {
        const conflictClass = existingAssignment.exam_schedules?.classes?.name || "Kelas Lain";
        const conflictSubject = existingAssignment.exam_schedules?.subjects?.name || "Ujian";
        showError(
          "Bentrok Jadwal Pengawas",
          `Pengawas ini sudah dijadwalkan mengawasi Kelas ${conflictClass} (${conflictSubject}) pada jam yang sama. Pengawas hanya bisa mengawasi 1 kelas dalam satu waktu.`
        );
        return;
      }
    }

    setAssigning(true);
    // 1. Update profiles agar is_proctor = true
    await (supabase.from("profiles") as any).update({ is_proctor: true }).eq("id", assignProctorId);

    // 2. Insert ke exam_proctors
    const { error } = await (supabase.from("exam_proctors") as any).insert({
      schedule_id: assignScheduleId,
      proctor_id: assignProctorId,
    });
    setAssigning(false);
    if (error) {
      const isConflict =
        error.message.includes("Bentrok Jadwal Pengawas") ||
        error.message.includes("hanya bisa mengawasi 1 kelas");
      const isDuplicate = error.message.includes("duplicate key") || error.message.includes("unique");

      if (isConflict) {
        showError("Bentrok Jadwal Pengawas", error.message);
      } else if (isDuplicate) {
        showError("Gagal Menugaskan Pengawas", "Pengawas sudah ditugaskan di kelas ini.");
      } else {
        showError("Gagal Menugaskan Pengawas", error.message);
      }
    } else {
      showSuccess("Pengawas Ditugaskan", "Petugas berhasil ditugaskan ke jadwal ruangan!");
      setAssignScheduleId("");
      setAssignProctorId("");
      qc.invalidateQueries({ queryKey: ["admin-proctors"] });
      qc.invalidateQueries({ queryKey: ["admin-profiles"] });
    }
  };

  const openEditProctorModal = (pr: any) => {
    setEditingProctor(pr);
    setEditAssignScheduleId(pr.schedule_id || (schedules[0]?.id || ""));
    setEditAssignProctorId(pr.proctor_id);
  };

  const handleUpdateProctor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProctor) return;

    // Validasi bentrok waktu: 1 pengawas hanya bisa mengawasi 1 kelas dalam satu waktu
    const targetSchedule = schedules.find((s: any) => s.id === editAssignScheduleId);
    if (targetSchedule && targetSchedule.starts_at && targetSchedule.ends_at) {
      const targetStart = new Date(targetSchedule.starts_at).getTime();
      const targetEnd = new Date(targetSchedule.ends_at).getTime();

      const existingAssignment = proctors.find((pr: any) => {
        if (pr.proctor_id !== editAssignProctorId) return false;
        // Abaikan jadwal yang sedang diedit itu sendiri
        if (pr.schedule_id === editingProctor.schedule_id) return false;
        if (!pr.exam_schedules?.starts_at || !pr.exam_schedules?.ends_at) return false;
        const prStart = new Date(pr.exam_schedules.starts_at).getTime();
        const prEnd = new Date(pr.exam_schedules.ends_at).getTime();
        return targetStart < prEnd && targetEnd > prStart;
      });

      if (existingAssignment) {
        const conflictClass = existingAssignment.exam_schedules?.classes?.name || "Kelas Lain";
        const conflictSubject = existingAssignment.exam_schedules?.subjects?.name || "Ujian";
        showError(
          "Bentrok Jadwal Pengawas",
          `Pengawas ini sudah dijadwalkan mengawasi Kelas ${conflictClass} (${conflictSubject}) pada jam yang sama. Pengawas hanya bisa mengawasi 1 kelas dalam satu waktu.`
        );
        return;
      }
    }

    setUpdatingProctor(true);

    try {
      // Hapus penugasan lama jika ada
      if (editingProctor.schedule_id) {
        await supabase.from("exam_proctors").delete().match({
          schedule_id: editingProctor.schedule_id,
          proctor_id: editingProctor.proctor_id,
        });
      }

      // Pastikan status is_proctor di profiles tetap true
      await (supabase.from("profiles") as any).update({ is_proctor: true }).eq("id", editAssignProctorId);

      // Insert penugasan baru ke exam_proctors
      const { error } = await (supabase.from("exam_proctors") as any).insert({
        schedule_id: editAssignScheduleId,
        proctor_id: editAssignProctorId,
      });

      if (error) {
        const isConflict =
          error.message.includes("Bentrok Jadwal Pengawas") ||
          error.message.includes("hanya bisa mengawasi 1 kelas");
        const isDuplicate = error.message.includes("duplicate key") || error.message.includes("unique");

        if (isConflict) {
          throw new Error(error.message);
        } else if (isDuplicate) {
          throw new Error("Pengawas sudah ditugaskan di kelas ini.");
        }
        throw error;
      }

      showSuccess("Penugasan Diperbarui", "Data penugasan pengawas berhasil diubah!");
      setEditingProctor(null);
      qc.invalidateQueries({ queryKey: ["admin-proctors"] });
      qc.invalidateQueries({ queryKey: ["admin-profiles"] });
    } catch (err: any) {
      showError("Gagal Mengubah Penugasan", err.message);
    } finally {
      setUpdatingProctor(false);
    }
  };

  const handleRemoveProctor = async (scheduleId: string | null, proctorId: string, label: string) => {
    const confirmed = await showDeleteConfirm(`penugasan pengawas ${label}`);
    if (!confirmed) return;
    if (scheduleId) {
      const { error } = await supabase
        .from("exam_proctors")
        .delete()
        .match({ schedule_id: scheduleId, proctor_id: proctorId });
      if (error) {
        showError("Gagal Mencabut Tugas", error.message);
      } else {
        // Cek apakah masih ada penugasan lain untuk proctor ini
        const { data: remaining } = await supabase
          .from("exam_proctors")
          .select("schedule_id")
          .eq("proctor_id", proctorId);
        if (!remaining || remaining.length === 0) {
          await (supabase.from("profiles") as any).update({ is_proctor: false }).eq("id", proctorId);
        }

        showSuccess("Tugas Dicabut", "Penugasan pengawas berhasil dihapus.");
        qc.invalidateQueries({ queryKey: ["admin-proctors"] });
        qc.invalidateQueries({ queryKey: ["admin-profiles"] });
      }
    } else {
      // Jika penugasan global (is_proctor di profiles)
      const { error } = await (supabase.from("profiles") as any)
        .update({ is_proctor: false })
        .eq("id", proctorId);
      if (error) {
        showError("Gagal Mencabut Peran Pengawas", error.message);
      } else {
        showSuccess("Peran Dicabut", "Peran pengawas berhasil dicabut dari pengguna.");
        qc.invalidateQueries({ queryKey: ["admin-profiles"] });
      }
    }
  };

  // ==========================================
  // 5. BANK SOAL (CRUD + FILTER KELAS & MAPEL)
  // ==========================================
  const [filterClassId, setFilterClassId] = useState<string>("all");
  const [filterSubjectId, setFilterSubjectId] = useState<string>("all");
  const [filterQuestionKind, setFilterQuestionKind] = useState<"all" | "pg" | "mc" | "kategori" | "esai">("all");
  const [questionSearch, setQuestionSearch] = useState("");

  useEffect(() => {
    if (!essayEnabled && filterQuestionKind === "esai") {
      setFilterQuestionKind("all");
    }
  }, [essayEnabled, filterQuestionKind]);

  const { data: allQuestions = [], isLoading: loadingQuestions } = useQuery({
    queryKey: ["admin-questions", filterClassId, filterSubjectId],
    queryFn: async () => {
      let q = supabase
        .from("questions")
        .select(`
          id, class_id, subject_id, kind, question, options, categories, answer, answers, image_url, option_images, created_at,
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

  const filteredQuestions = useMemo(() => {
    const list = allQuestions.filter((q: any) => {
      const matchKind = filterQuestionKind === "all" || q.kind === filterQuestionKind;
      const s = questionSearch.trim().toLowerCase();
      const matchSearch = !s || q.question?.toLowerCase().includes(s);
      return matchKind && matchSearch;
    });
    return sortQuestionsByKind(list);
  }, [allQuestions, filterQuestionKind, questionSearch]);

  // Form Tambah Soal & Unggah File
  const [isAddingQuestion, setIsAddingQuestion] = useState(false);
  const [isImportingQuestions, setIsImportingQuestions] = useState(false);
  const [importClassId, setImportClassId] = useState("");
  const [importExtraClassIds, setImportExtraClassIds] = useState<string[]>([]);
  const [showImportCopyClasses, setShowImportCopyClasses] = useState(false);
  const [importSubjectId, setImportSubjectId] = useState("");
  const [newQClassId, setNewQClassId] = useState("");
  const [newQExtraClassIds, setNewQExtraClassIds] = useState<string[]>([]);
  const [newQSubjectId, setNewQSubjectId] = useState("");
  const [newQKind, setNewQKind] = useState<"pg" | "esai" | "mc" | "kategori">("pg");
  const [newQText, setNewQText] = useState("");
  const [newQOpts, setNewQOpts] = useState<string[]>(["", "", "", ""]);
  const [newQAnswer, setNewQAnswer] = useState(0);
  const [newQAnswers, setNewQAnswers] = useState<number[]>([0]);
  const [newQCategories, setNewQCategories] = useState<string[]>(["Benar", "Salah"]);
  const [newQStatements, setNewQStatements] = useState<string[]>([
    "Gaya dapat mengubah bentuk benda.",
    "Gaya dapat mengubah arah gerak benda.",
    "Gaya tidak dapat membuat benda diam menjadi bergerak."
  ]);
  const [newQCategoryAnswers, setNewQCategoryAnswers] = useState<number[]>([0, 0, 1]);
  const [newQImageUrl, setNewQImageUrl] = useState<string | null>(null);
  const [newQOptionImages, setNewQOptionImages] = useState<(string | null)[]>([null, null, null, null]);
  const [savingQuestion, setSavingQuestion] = useState(false);
  const isCreatingQuestionRef = useRef(false);

  const handleCreateQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreatingQuestionRef.current || savingQuestion) return;
    if (!newQClassId || !newQSubjectId || !newQText.trim()) {
      showWarning("Data Belum Lengkap", "Pilih kelas, mata pelajaran, dan ketik pertanyaan.");
      return;
    }
    if ((newQKind === "pg" || newQKind === "mc") && newQOpts.some((o) => !o.trim())) {
      showWarning("Opsi Belum Lengkap", "Harap isi semua 4 pilihan jawaban.");
      return;
    }
    if (newQKind === "mc" && newQAnswers.length === 0) {
      showWarning("Kunci Jawaban Kosong", "Pilih minimal satu kunci jawaban yang benar untuk Multiple Choice.");
      return;
    }
    if (newQKind === "kategori") {
      if (newQStatements.some((s) => !s.trim())) {
        showWarning("Pernyataan Belum Lengkap", "Harap isi semua teks baris pernyataan.");
        return;
      }
      if (newQStatements.length < 2) {
        showWarning("Pernyataan Kurang", "Minimal masukkan 2 pernyataan untuk soal kategori.");
        return;
      }
    }

    isCreatingQuestionRef.current = true;
    setSavingQuestion(true);
    const insertPayload: any =
      newQKind === "pg"
        ? {
          class_id: newQClassId,
          subject_id: newQSubjectId,
          kind: "pg" as const,
          question: newQText.trim(),
          options: newQOpts.map((o) => o.trim()),
          answer: newQAnswer,
          answers: null,
          created_by: user?.id,
        }
        : newQKind === "mc"
          ? {
            class_id: newQClassId,
            subject_id: newQSubjectId,
            kind: "mc" as const,
            question: newQText.trim(),
            options: newQOpts.map((o) => o.trim()),
            answer: null,
            answers: [...newQAnswers].sort((a, b) => a - b),
            created_by: user?.id,
          }
          : newQKind === "kategori"
            ? {
              class_id: newQClassId,
              subject_id: newQSubjectId,
              kind: "kategori" as const,
              question: newQText.trim(),
              options: newQStatements.map((s) => s.trim()),
              categories: newQCategories,
              answers: newQStatements.map((_, i) => (newQCategoryAnswers[i] ?? 0)),
              answer: null,
              created_by: user?.id,
            }
            : {
              class_id: newQClassId,
              subject_id: newQSubjectId,
              kind: "esai" as const,
              question: newQText.trim(),
              options: null,
              answer: null,
              answers: null,
              created_by: user?.id,
            };

    if (newQImageUrl) {
      insertPayload.image_url = newQImageUrl;
    }
    if ((newQKind === "pg" || newQKind === "mc") && newQOptionImages.some(Boolean)) {
      insertPayload.option_images = newQOptionImages;
    }

    const targetClassIds = Array.from(new Set([newQClassId, ...newQExtraClassIds].filter(Boolean)));
    const rowsToInsert = targetClassIds.map((cid) => ({ ...insertPayload, class_id: cid }));
    let error: any = null;
    try {
      const res = await (supabase.from("questions") as any).insert(rowsToInsert);
      error = res.error;
    } finally {
      isCreatingQuestionRef.current = false;
      setSavingQuestion(false);
    }

    if (error) {
      const isColumnErr =
        error.message.includes("image_url") ||
        error.message.includes("option_images") ||
        error.message.includes("categories") ||
        error.message.includes("schema cache") ||
        (error.message.includes("column") && error.message.includes("does not exist"));

      if (isColumnErr) {
        showError("Perlu Migrasi Database", "Struktur database belum diperbarui. Pastikan file migrasi kategori sudah dijalankan.");
      } else {
        showError("Gagal Menyimpan Soal", error.message);
      }
    } else {
      showSuccess("Soal Ditambahkan", "Soal baru berhasil disimpan ke bank soal!");
      setNewQText("");
      setNewQOpts(["", "", "", ""]);
      setNewQAnswer(0);
      setNewQAnswers([0]);
      setNewQStatements(["", "", ""]);
      setNewQCategoryAnswers([0, 0, 0]);
      setNewQImageUrl(null);
      setNewQOptionImages([null, null, null, null]);
      setNewQExtraClassIds([]);
      setIsAddingQuestion(false);
      qc.invalidateQueries({ queryKey: ["admin-questions"] });
    }
  };

  // Edit Soal Modal State
  const [editingQuestion, setEditingQuestion] = useState<any | null>(null);
  const [editQClassId, setEditQClassId] = useState("");
  const [editQSubjectId, setEditQSubjectId] = useState("");
  const [editQKind, setEditQKind] = useState<"pg" | "esai" | "mc" | "kategori">("pg");
  const [editQText, setEditQText] = useState("");
  const [editQOpts, setEditQOpts] = useState<string[]>(["", "", "", ""]);
  const [editQAnswer, setEditQAnswer] = useState(0);
  const [editQAnswers, setEditQAnswers] = useState<number[]>([0]);
  const [editQCategories, setEditQCategories] = useState<string[]>(["Benar", "Salah"]);
  const [editQStatements, setEditQStatements] = useState<string[]>(["", "", ""]);
  const [editQCategoryAnswers, setEditQCategoryAnswers] = useState<number[]>([0, 0, 0]);
  const [editQImageUrl, setEditQImageUrl] = useState<string | null>(null);
  const [editQOptionImages, setEditQOptionImages] = useState<(string | null)[]>([null, null, null, null]);
  const [updatingQuestion, setUpdatingQuestion] = useState(false);

  // Duplikat Soal yang Sudah Ada ke Kelas Lain (Admin)
  const [showDuplicateModal, setShowDuplicateModal] = useState(false);
  const [dupSourceClassId, setDupSourceClassId] = useState("");
  const [dupSourceSubjectId, setDupSourceSubjectId] = useState("");
  const [duplicateTargetClassIds, setDuplicateTargetClassIds] = useState<string[]>([]);
  const [duplicateSkipExisting, setDuplicateSkipExisting] = useState(true);
  const [duplicatingQuestions, setDuplicatingQuestions] = useState(false);
  const [deletingAllQuestions, setDeletingAllQuestions] = useState(false);

  const handleDeleteAllAdminQuestions = async () => {
    if (filterClassId === "all" || filterSubjectId === "all") return;
    const matchedQuestions = (allQuestions as any[]).filter(
      (q: any) =>
        q.class_id === filterClassId &&
        q.subject_id === filterSubjectId &&
        (filterQuestionKind === "all" || q.kind === filterQuestionKind)
    );
    const matchedCount = matchedQuestions.length;
    if (matchedCount === 0) return;

    const className = classes.find((c: any) => c.id === filterClassId)?.name || "-";
    const subjectName = subjects.find((s: any) => s.id === filterSubjectId)?.name || "-";
    const kindLabelMap: Record<string, string> = {
      all: "",
      pg: "Pilihan Ganda ",
      mc: "Pilihan Ganda Kompleks ",
      kategori: "Kategori (Benar/Salah) ",
      esai: "Esai ",
    };
    const kindLabel = kindLabelMap[filterQuestionKind] ?? "";

    const confirmed = await showDeleteConfirm(
      `SEMUA, ${matchedCount} soal ${kindLabel}mata pelajaran ${subjectName} untuk Kelas ${className}`
    );
    if (!confirmed) return;

    setDeletingAllQuestions(true);
    try {
      let delQuery = supabase
        .from("questions")
        .delete()
        .eq("class_id", filterClassId)
        .eq("subject_id", filterSubjectId);
      if (filterQuestionKind !== "all") {
        delQuery = delQuery.eq("kind", filterQuestionKind);
      }
      const { error } = await delQuery;
      if (error) {
        showError("Gagal Menghapus Soal", error.message);
      } else {
        showSuccess(
          "Soal Berhasil Dihapus",
          `${matchedCount} soal ${kindLabel}${subjectName} untuk Kelas ${className} berhasil dihapus.`
        );
        qc.invalidateQueries({ queryKey: ["admin-questions"] });
      }
    } finally {
      setDeletingAllQuestions(false);
    }
  };

  const handleDuplicateAdminQuestions = async () => {
    if (!dupSourceClassId || !dupSourceSubjectId) {
      showWarning("Pilih Sumber Soal", "Pilih kelas dan mata pelajaran sumber terlebih dahulu.");
      return;
    }
    const targetIds = duplicateTargetClassIds.filter((id) => id !== dupSourceClassId);
    if (targetIds.length === 0) {
      showWarning("Pilih Kelas Tujuan", "Pilih minimal satu kelas tujuan untuk menduplikat soal.");
      return;
    }

    setDuplicatingQuestions(true);
    try {
      // Ambil seluruh soal dari kelas & mapel sumber langsung dari database agar selalu akurat
      let srcQuery = (supabase.from("questions") as any)
        .select("id, kind, question, options, categories, answer, answers, image_url, option_images, created_by")
        .eq("class_id", dupSourceClassId)
        .eq("subject_id", dupSourceSubjectId)
        .order("created_at", { ascending: true });
      if (filterQuestionKind !== "all") {
        srcQuery = srcQuery.eq("kind", filterQuestionKind);
      }
      const { data: sourceQuestions, error: srcErr } = await srcQuery;
      if (srcErr) {
        showError("Gagal Memuat Soal Sumber", srcErr.message);
        return;
      }
      if (!sourceQuestions || sourceQuestions.length === 0) {
        showWarning("Soal Sumber Kosong", "Tidak ada soal pada kelas dan mata pelajaran sumber yang dipilih.");
        return;
      }

      const buildQuestionSig = (targetClassId: string, q: any) =>
        [
          targetClassId,
          q.kind || "",
          String(q.question || "").trim().toLowerCase(),
          JSON.stringify(q.options || []),
          JSON.stringify(q.categories || []),
          String(q.image_url || ""),
          JSON.stringify(q.option_images || []),
        ].join("::");

      const existingKeys = new Set<string>();
      if (duplicateSkipExisting) {
        const { data: existingRows } = await (supabase.from("questions") as any)
          .select("class_id, kind, question, options, categories, image_url, option_images")
          .in("class_id", targetIds)
          .eq("subject_id", dupSourceSubjectId);
        for (const r of existingRows || []) {
          existingKeys.add(buildQuestionSig(r.class_id, r));
        }
      }

      const rowsToInsert: any[] = [];
      let skippedCount = 0;

      for (const targetClassId of targetIds) {
        for (const q of sourceQuestions as any[]) {
          const key = buildQuestionSig(targetClassId, q);
          if (duplicateSkipExisting && existingKeys.has(key)) {
            skippedCount++;
            continue;
          }
          rowsToInsert.push({
            class_id: targetClassId,
            subject_id: dupSourceSubjectId,
            kind: q.kind,
            question: q.question,
            options: q.options ?? null,
            categories: q.categories ?? null,
            answer: q.answer ?? null,
            answers: q.answers ?? null,
            image_url: q.image_url ?? null,
            option_images: q.option_images ?? null,
            created_by: q.created_by ?? user?.id ?? null,
          });
        }
      }

      if (rowsToInsert.length === 0) {
        showWarning(
          "Tidak Ada Soal Baru Disalin",
          "Semua soal yang dipilih sudah ada di kelas tujuan."
        );
        return;
      }

      const { error } = await (supabase.from("questions") as any).insert(rowsToInsert);
      if (error) {
        showError("Gagal Menduplikat Soal", error.message);
        return;
      }

      const targetNames = targetIds
        .map((id) => classes.find((c: any) => c.id === id)?.name)
        .filter(Boolean)
        .join(", ");

      qc.invalidateQueries({ queryKey: ["admin-questions"] });
      setShowDuplicateModal(false);
      setDuplicateTargetClassIds([]);

      showSuccess(
        "Soal Berhasil Diduplikat",
        `${rowsToInsert.length} soal berhasil disalin ke Kelas ${targetNames}${skippedCount > 0 ? ` (${skippedCount} soal dilewati karena sudah ada)` : ""}.`
      );
    } finally {
      setDuplicatingQuestions(false);
    }
  };

  const openEditQuestionModal = (q: any) => {
    const initialOpts: string[] =
      Array.isArray(q.options) && q.options.length >= 2
        ? [...q.options]
        : ["", "", "", ""];
    const initialOptImages: (string | null)[] = initialOpts.map((_, i) =>
      Array.isArray(q.option_images) && q.option_images[i] ? q.option_images[i] : null
    );
    const validMcAnswers = Array.isArray(q.answers)
      ? q.answers.filter((a: any) => typeof a === "number" && a >= 0 && a < initialOpts.length)
      : [];

    setEditingQuestion(q);
    setEditQClassId(q.class_id);
    setEditQSubjectId(q.subject_id);
    setEditQKind(q.kind);
    setEditQText(q.question);
    setEditQOpts(initialOpts);
    setEditQAnswer(
      typeof q.answer === "number" && q.answer >= 0 && q.answer < initialOpts.length ? q.answer : 0
    );
    setEditQAnswers(validMcAnswers.length > 0 ? validMcAnswers : [0]);
    setEditQCategories(Array.isArray(q.categories) && q.categories.length >= 2 ? [...q.categories] : ["Benar", "Salah"]);
    setEditQStatements(Array.isArray(q.options) && q.options.length > 0 ? [...q.options] : ["", "", ""]);
    setEditQCategoryAnswers(
      Array.isArray(q.answers) && q.answers.length > 0
        ? [...q.answers]
        : (q.options || []).map(() => 0)
    );
    setEditQImageUrl(q.image_url || null);
    setEditQOptionImages(initialOptImages);
  };

  const handleUpdateQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingQuestion) return;
    if (!editQClassId || !editQSubjectId || !editQText.trim()) {
      showWarning("Data Belum Lengkap", "Pilih kelas, mata pelajaran, dan ketik pertanyaan.");
      return;
    }
    if ((editQKind === "pg" || editQKind === "mc") && editQOpts.some((o) => !o.trim())) {
      showWarning("Opsi Belum Lengkap", "Harap isi semua pilihan jawaban.");
      return;
    }
    if (editQKind === "mc" && editQAnswers.length === 0) {
      showWarning("Kunci Jawaban Kosong", "Pilih minimal satu kunci jawaban yang benar untuk Multiple Choice.");
      return;
    }
    if (editQKind === "kategori") {
      if (editQStatements.some((s) => !s.trim())) {
        showWarning("Pernyataan Belum Lengkap", "Harap isi semua teks baris pernyataan.");
        return;
      }
      if (editQStatements.length < 2) {
        showWarning("Pernyataan Kurang", "Minimal masukkan 2 pernyataan untuk soal kategori.");
        return;
      }
    }

    setUpdatingQuestion(true);
    const updatePayload: any =
      editQKind === "pg"
        ? {
          class_id: editQClassId,
          subject_id: editQSubjectId,
          kind: "pg" as const,
          question: editQText.trim(),
          options: editQOpts.map((o) => o.trim()),
          categories: null,
          answer: editQAnswer,
          answers: null,
        }
        : editQKind === "mc"
          ? {
            class_id: editQClassId,
            subject_id: editQSubjectId,
            kind: "mc" as const,
            question: editQText.trim(),
            options: editQOpts.map((o) => o.trim()),
            categories: null,
            answer: null,
            answers: [...editQAnswers].sort((a, b) => a - b),
          }
          : editQKind === "kategori"
            ? {
              class_id: editQClassId,
              subject_id: editQSubjectId,
              kind: "kategori" as const,
              question: editQText.trim(),
              options: editQStatements.map((s) => s.trim()),
              categories: editQCategories,
              answers: editQStatements.map((_, i) => (editQCategoryAnswers[i] ?? 0)),
              answer: null,
            }
            : {
              class_id: editQClassId,
              subject_id: editQSubjectId,
              kind: "esai" as const,
              question: editQText.trim(),
              options: null,
              categories: null,
              answer: null,
              answers: null,
            };

    if (editQImageUrl !== undefined) {
      if (editQImageUrl) {
        updatePayload.image_url = editQImageUrl;
      } else if (editingQuestion.image_url) {
        updatePayload.image_url = null;
      }
    }

    if (editQKind === "pg" || editQKind === "mc") {
      if (editQOptionImages.some(Boolean)) {
        updatePayload.option_images = editQOptionImages;
      } else if (editingQuestion.option_images) {
        updatePayload.option_images = null;
      }
    } else {
      updatePayload.option_images = null;
    }

    const { error } = await (supabase.from("questions") as any).update(updatePayload).eq("id", editingQuestion.id);
    setUpdatingQuestion(false);

    if (error) {
      const isColumnErr =
        error.message.includes("image_url") ||
        error.message.includes("option_images") ||
        error.message.includes("categories") ||
        error.message.includes("schema cache") ||
        (error.message.includes("column") && error.message.includes("does not exist"));

      if (isColumnErr) {
        showError("Perlu Migrasi Database", "Kolom database belum diperbarui. Pastikan file migrasi kategori sudah dijalankan.");
      } else {
        showError("Gagal Memperbarui Soal", error.message);
      }
    } else {
      showSuccess("Soal Diperbarui", "Soal berhasil diperbarui!");
      setEditingQuestion(null);
      qc.invalidateQueries({ queryKey: ["admin-questions"] });
    }
  };

  const handleDeleteQuestion = async (id: string) => {
    const confirmed = await showDeleteConfirm("soal ujian ini");
    if (!confirmed) return;
    const { error } = await supabase.from("questions").delete().eq("id", id);
    if (error) {
      showError("Gagal Menghapus Soal", error.message);
    } else {
      // Hapus langsung dari cache agar soal hilang seketika tanpa perlu refresh halaman
      qc.setQueriesData({ queryKey: ["admin-questions"] }, (old: any) =>
        Array.isArray(old) ? old.filter((q: any) => q.id !== id) : old
      );
      await qc.invalidateQueries({ queryKey: ["admin-questions"], refetchType: "all" });
      showSuccess("Soal Dihapus", "Soal berhasil dihapus dari bank soal.");
    }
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
            ADMINISTRATOR
          </span>
          <h1 className="text-2xl md:text-3xl font-bold">Pengaturan Ujian Sekolah</h1>
          <p className="text-xs text-muted-foreground">{user?.email}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/guru/nilai"
            className="rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-primary-foreground shadow-sm hover:opacity-90 transition"
          >
            Riwayat & Rekap Ujian
          </Link>
          {(() => {
            const isAssignedProctor = proctors.some((pr: any) => pr.proctor_id === user?.id);
            const isProctorActive = Boolean(currentAdminProfile?.is_proctor || profile?.is_proctor || isAssignedProctor);

            return isProctorActive ? (
              <Link
                to="/pengawas"
                className="rounded-xl border-2 border-emerald-600 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 px-3.5 py-2 text-xs font-bold hover:bg-emerald-500/20 transition flex items-center gap-1.5 shadow-sm"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Dashboard Pengawas
              </Link>
            ) : null;
          })()}
          <button onClick={signOut} className="rounded-xl border-2 border-border bg-card px-3.5 py-2 text-xs font-semibold hover:bg-muted transition">
            Keluar
          </button>
        </div>
      </header>

      {/* Navigasi Tab Menu */}
      <div className="flex flex-wrap gap-2 border-b pb-3">
        {[
          { id: "schedules", label: "Jadwal Ujian", desc: "Atur waktu & ruang ujian" },
          { id: "students", label: "Data Siswa", desc: "Daftar & kelas siswa" },
          { id: "proctors", label: "Pengawas Ruangan", desc: "Penugasan pengawas" },
          { id: "users", label: "Akun Guru & Staf", desc: "Kelola akun & kelas binaan" },
          { id: "subjects", label: "Mata Pelajaran", desc: "Kelola daftar mapel sekolah" },
          { id: "questions", label: "Bank Soal", desc: "Daftar seluruh soal ujian" },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as any)}
            className={`rounded-2xl border-2 px-4 py-2.5 text-left transition ${activeTab === tab.id
              ? "border-primary bg-primary text-primary-foreground shadow-sm"
              : "border-border bg-card hover:border-primary"
              }`}
          >
            <div className="font-bold text-sm">{tab.label}</div>
            <div className="text-[11px] opacity-80">{tab.desc}</div>
          </button>
        ))}
      </div>

      {/* ============================================================== */}
      {/* TAB 1: PEMETAAN JADWAL UJIAN (CRUD + FILTER KELAS & MAPEL)    */}
      {/* ============================================================== */}
      {activeTab === "schedules" && (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Form Buat Jadwal */}
          <div className="rounded-3xl border-2 border-border bg-card p-5 shadow-pop space-y-4">
            <h2 className="text-lg font-bold">Tambah Jadwal Ujian</h2>
            <p className="text-xs text-muted-foreground">
              Atur kelas, mata pelajaran, waktu pelaksanaan, dan ruang ujian.
            </p>
            <form onSubmit={handleCreateSchedule} className="space-y-3">
              <label className="block text-xs font-semibold">
                Kelas
                <select
                  required
                  value={schedClassId}
                  onChange={(e) => setSchedClassId(e.target.value)}
                  className={input}
                >
                  <option value="">-- Pilih Kelas --</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      Kelas {c.name}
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
                  <option value="">-- Pilih Mata Pelajaran --</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>

              <IndonesianDateTimePicker
                label="Waktu Mulai"
                required
                value={schedStartsAt}
                onChange={setSchedStartsAt}
              />

              <IndonesianDateTimePicker
                label="Waktu Selesai"
                required
                value={schedEndsAt}
                onChange={setSchedEndsAt}
              />

              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs font-semibold">
                  Durasi (Menit)
                  <input
                    type="number"
                    required
                    readOnly
                    value={schedDuration}
                    className={input + " bg-muted cursor-not-allowed"}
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
                {savingSched ? "Menyimpan..." : "Simpan Jadwal"}
              </button>
            </form>
          </div>

          {/* List Jadwal dengan Filter Kelas & Mapel */}
          <div className="lg:col-span-2 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold">Daftar Jadwal Ujian ({filteredSchedules.length})</h2>
            </div>

            {/* Filter Bar */}
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border-2 border-border bg-card p-3 text-xs shadow-sm">
              <span className="font-bold">Filter:</span>
              <select
                value={filterSchedClassId}
                onChange={(e) => setFilterSchedClassId(e.target.value)}
                className="rounded-xl border border-input bg-background px-3 py-1.5 text-xs outline-none"
              >
                <option value="all">Semua Kelas</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>Kelas {c.name}</option>
                ))}
              </select>

              <select
                value={filterSchedSubjectId}
                onChange={(e) => setFilterSchedSubjectId(e.target.value)}
                className="rounded-xl border border-input bg-background px-3 py-1.5 text-xs outline-none"
              >
                <option value="all">Semua Mata Pelajaran</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>

              <input
                type="text"
                placeholder="Cari ruang / token..."
                value={scheduleSearch}
                onChange={(e) => setScheduleSearch(e.target.value)}
                className="flex-1 rounded-xl border border-input bg-background px-3 py-1.5 text-xs outline-none min-w-[120px]"
              />
            </div>

            {loadingSchedules ? (
              <AppLoader label="Memuat jadwal…" />
            ) : filteredSchedules.length === 0 ? (
              <div className="rounded-2xl bg-muted p-6 text-center text-muted-foreground text-xs">
                Tidak ada jadwal ujian yang cocok dengan filter.
              </div>
            ) : (
              <div className="grid gap-3">
                {filteredSchedules.map((s: any) => {
                  const isDone = new Date(s.ends_at).getTime() < Date.now();
                  return (
                  <div key={s.id} className={`rounded-2xl border-2 p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm ${isDone ? "border-red-500/60 bg-muted/60 opacity-80" : "border-border bg-card"}`}>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-base">Kelas {s.classes?.name}</span>
                        <span className="text-xs bg-muted px-2.5 py-0.5 rounded-full font-semibold">{s.subjects?.name}</span>
                        {isDone && (
                          <span className="text-[10px] font-bold uppercase tracking-wide bg-red-500 text-white px-2 py-0.5 rounded-full">Sesi Selesai</span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">
                        Ruang: <b>{s.room}</b> · Durasi: {s.duration_minutes} Menit
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {formatIdTimeRange(s.starts_at, s.ends_at)}
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <span className="text-[10px] text-muted-foreground font-bold">Token Sesi</span>
                          <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" title="Sinkron Realtime dengan Pengawas" />
                        </div>
                        <div className="flex items-center gap-1.5 justify-end">
                          <span className="font-mono font-black text-base tracking-widest text-primary bg-primary/10 px-2 py-0.5 rounded-lg border border-primary/20">
                            {s.access_token}
                          </span>
                          <button
                            type="button"
                            disabled={rotatingTokenId === s.id}
                            onClick={() => handleAdminRotateToken(s.id, `Kelas ${s.classes?.name} - ${s.subjects?.name}`)}
                            title="Rotasi / Sinkronkan Token Baru Sekarang"
                            className="rounded-lg border border-input p-1 hover:bg-muted text-muted-foreground hover:text-foreground transition disabled:opacity-50"
                          >
                            <svg className={`w-3.5 h-3.5 ${rotatingTokenId === s.id ? "animate-spin text-primary" : ""}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                              <path d="M3 3v5h5" />
                              <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                              <path d="M16 16h5v5" />
                            </svg>
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => openEditScheduleModal(s)}
                          className="rounded-lg border border-input px-2.5 py-1 text-xs font-semibold hover:bg-muted"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => handleDeleteSchedule(s.id, `Kelas ${s.classes?.name} - ${s.subjects?.name}`)}
                          className="rounded-lg border border-destructive/30 text-destructive px-2.5 py-1 text-xs font-semibold hover:bg-destructive/10"
                        >
                          Hapus
                        </button>
                      </div>
                    </div>
                  </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL EDIT JADWAL UJIAN */}
      {editingSchedule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-3xl border-2 border-border bg-card p-6 shadow-pop space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Edit Jadwal Ujian</h2>
              <button onClick={() => setEditingSchedule(null)} className="text-xs text-muted-foreground hover:text-foreground">
                Tutup
              </button>
            </div>
            <form onSubmit={handleUpdateSchedule} className="space-y-3">
              <label className="block text-xs font-semibold">
                Kelas
                <select
                  required
                  value={editSchedClassId}
                  onChange={(e) => setEditSchedClassId(e.target.value)}
                  className={input}
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>Kelas {c.name}</option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-semibold">
                Mata Pelajaran
                <select
                  required
                  value={editSchedSubjectId}
                  onChange={(e) => setEditSchedSubjectId(e.target.value)}
                  className={input}
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </label>

              <IndonesianDateTimePicker
                label="Waktu Mulai"
                required
                value={editSchedStartsAt}
                onChange={setEditSchedStartsAt}
              />

              <IndonesianDateTimePicker
                label="Waktu Berakhir"
                required
                value={editSchedEndsAt}
                onChange={setEditSchedEndsAt}
              />

              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs font-semibold">
                  Durasi (Menit)
                  <input
                    type="number"
                    required
                    readOnly
                    value={editSchedDuration}
                    className={input + " bg-muted cursor-not-allowed"}
                  />
                </label>
                <label className="block text-xs font-semibold">
                  Ruang Ujian
                  <input
                    type="text"
                    required
                    value={editSchedRoom}
                    onChange={(e) => setEditSchedRoom(e.target.value)}
                    className={input}
                  />
                </label>
              </div>

              <label className="block text-xs font-semibold">
                Token Akses Masuk
                <input
                  type="text"
                  required
                  maxLength={10}
                  value={editSchedToken}
                  onChange={(e) => setEditSchedToken(e.target.value)}
                  className={`${input} font-mono tracking-widest uppercase font-bold`}
                />
              </label>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingSchedule(null)}
                  className="w-1/2 rounded-xl border border-input py-2 text-xs font-bold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={updatingSched}
                  className="w-1/2 rounded-xl bg-primary text-primary-foreground py-2 text-xs font-bold"
                >
                  {updatingSched ? "Menyimpan…" : "Simpan Perubahan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* TAB 2: INPUT & PEMETAAN SISWA (CRUD LENGKAP)                   */}
      {/* ============================================================== */}
      {activeTab === "students" && (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Form Tambah Siswa */}
          <div className="rounded-3xl border-2 border-border bg-card p-5 shadow-pop space-y-4">
            <h2 className="text-lg font-bold">Tambah / Pindah Kelas Siswa</h2>
            <p className="text-xs text-muted-foreground">
              Masukkan NIS siswa. Jika NIS sudah terdaftar, nama siswa akan otomatis muncul.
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
                    placeholder="Contoh: 1004"
                    className={input}
                  />
                  {lookingUpNis && (
                    <span className="absolute right-3 top-3 text-[11px] text-muted-foreground animate-pulse font-medium">
                      Memeriksa...
                    </span>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">
                  Nama Lengkap Siswa
                  {isExistingStudent && (
                    <span className="ml-2 inline-block rounded-full bg-emerald-500/10 text-emerald-600 px-2 py-0.5 text-[10px] font-bold">
                      Terdaftar
                    </span>
                  )}
                </label>
                <input
                  type="text"
                  required
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder={lookingUpNis ? "Mencari nama..." : "Nama lengkap siswa"}
                  className={`${input} ${isExistingStudent ? "bg-muted/40 font-semibold" : ""}`}
                />
              </div>

              <label className="block text-xs font-semibold">
                Kelas
                <select
                  required
                  value={studentClassId}
                  onChange={(e) => setStudentClassId(e.target.value)}
                  className={input}
                >
                  <option value="">-- Pilih Kelas --</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      Kelas {c.name}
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
                  ? "Menyimpan..."
                  : isExistingStudent
                    ? "Simpan Kelas Siswa"
                    : "Tambah Siswa"}
              </button>
            </form>

            {/* Tombol Import Banyak Siswa dari TXT */}
            <div className="pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => setShowBulkStudentModal(true)}
                className="w-full flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-primary/50 bg-primary/5 hover:bg-primary/10 px-4 py-2.5 text-xs font-bold text-primary transition active:scale-[0.98]"
              >
                <span>Impor Data Siswa (.txt / .csv)</span>
              </button>
              <p className="text-[11px] text-muted-foreground text-center mt-1.5">
                Format: <code>nis,nama,kelas</code>
              </p>
            </div>
          </div>

          {/* List Siswa dengan Search & Filter */}
          <div className="lg:col-span-2 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold">Daftar Siswa Terdaftar ({filteredStudents.length})</h2>
            </div>

            {/* Filter Bar */}
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border-2 border-border bg-card p-3 text-xs shadow-sm">
              <span className="font-bold">Filter Kelas:</span>
              <select
                value={studentFilterClass}
                onChange={(e) => setStudentFilterClass(e.target.value)}
                className="rounded-xl border border-input bg-background px-3 py-1.5 text-xs outline-none"
              >
                <option value="all">Semua Kelas</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>Kelas {c.name}</option>
                ))}
              </select>

              <input
                type="text"
                placeholder="Cari nama atau NIS siswa..."
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                className="flex-1 rounded-xl border border-input bg-background px-3 py-1.5 text-xs outline-none min-w-[150px]"
              />
            </div>

            {loadingStudents ? (
              <AppLoader label="Memuat data siswa…" />
            ) : filteredStudents.length === 0 ? (
              <div className="rounded-2xl bg-muted p-6 text-center text-muted-foreground text-xs">
                Tidak ada data siswa yang cocok dengan filter atau pencarian.
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {filteredStudents.map((st: any) => (
                  <div key={st.id} className="rounded-2xl border-2 border-border bg-card p-3.5 flex items-center justify-between gap-2 shadow-sm">
                    <div>
                      <p className="font-bold text-sm">{st.name}</p>
                      <p className="text-xs text-muted-foreground">
                        NIS: <b>{st.nis}</b> · Kelas: <b>{st.classes?.name}</b>
                      </p>
                      {!st.is_active && (
                        <span className="text-[10px] bg-destructive/10 text-destructive px-1.5 py-0.5 rounded font-bold">
                          Nonaktif
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => openEditStudentModal(st)}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleDeleteStudent(st.id, st.name)}
                        className="text-xs font-semibold text-destructive hover:underline"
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

      {/* MODAL EDIT DATA SISWA */}
      {editingStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-3xl border-2 border-border bg-card p-6 shadow-pop space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Edit Data Siswa</h2>
              <button onClick={() => setEditingStudent(null)} className="text-xs text-muted-foreground hover:text-foreground">
                Tutup
              </button>
            </div>
            <form onSubmit={handleUpdateStudent} className="space-y-3">
              <label className="block text-xs font-semibold">
                Nomor Induk Siswa (NIS)
                <input
                  type="text"
                  required
                  value={editStudentNis}
                  onChange={(e) => setEditStudentNis(e.target.value)}
                  className={input}
                />
              </label>

              <label className="block text-xs font-semibold">
                Nama Lengkap Siswa
                <input
                  type="text"
                  required
                  value={editStudentName}
                  onChange={(e) => setEditStudentName(e.target.value)}
                  className={input}
                />
              </label>

              <label className="block text-xs font-semibold">
                Kelas
                <select
                  required
                  value={editStudentClassId}
                  onChange={(e) => setEditStudentClassId(e.target.value)}
                  className={input}
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>Kelas {c.name}</option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-2 text-xs font-semibold pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editStudentActive}
                  onChange={(e) => setEditStudentActive(e.target.checked)}
                  className="rounded border-input text-primary focus:ring-ring w-4 h-4"
                />
                Status Siswa Aktif Mengikuti Ujian
              </label>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
                  className="w-1/2 rounded-xl border border-input py-2 text-xs font-bold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={updatingStudent}
                  className="w-1/2 rounded-xl bg-primary text-primary-foreground py-2 text-xs font-bold"
                >
                  {updatingStudent ? "Menyimpan…" : "Simpan Perubahan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL IMPORT BANYAK SISWA DARI FILE TXT */}
      {showBulkStudentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-2xl rounded-3xl border-2 border-border bg-card p-6 shadow-pop space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h2 className="text-lg font-bold flex items-center gap-2">
                  <span>Import Siswa Sekaligus dari File .txt</span>
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Format per baris: <code>nis,nama,kelas</code> (contoh: <code>1001,Budi Santoso,6A</code>)
                </p>
              </div>
              <button
                onClick={() => {
                  setShowBulkStudentModal(false);
                  setBulkTxtContent("");
                  setBulkPreview([]);
                }}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 overflow-y-auto pr-1 flex-1">
              {/* Opsi Upload File .txt */}
              <div className="rounded-2xl border-2 border-dashed border-border bg-muted/30 p-4 text-center">
                <input
                  type="file"
                  accept=".txt,.csv"
                  id="bulk-student-file-input"
                  className="hidden"
                  onChange={handleBulkFileChange}
                />
                <label
                  htmlFor="bulk-student-file-input"
                  className="cursor-pointer inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground shadow-sm hover:bg-primary/90 transition"
                >
                  <span>Pilih Berkas (.txt / .csv)</span>
                </label>
                <span className="block text-[11px] text-muted-foreground mt-1.5">
                  atau paste teks langsung pada kotak di bawah
                </span>
              </div>

              {/* Textarea Input Teks */}
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Konten Data Siswa (per baris):
                </label>
                <textarea
                  rows={4}
                  value={bulkTxtContent}
                  onChange={(e) => handleBulkTextChange(e.target.value)}
                  placeholder={`1001,Budi Santoso,4C\n1002,Siti Aminah,6B\n1003,Ahmad Dahlan,5A`}
                  className="w-full rounded-xl border-2 border-input bg-background p-3 text-xs font-mono outline-none focus:border-ring"
                />
              </div>

              {/* Preview Hasil Parsing Data */}
              {bulkPreview.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold">
                      Pratinjau Data ({bulkPreview.length} Baris):
                    </span>
                    <div className="flex gap-2 text-[11px]">
                      <span className="text-emerald-600 font-bold">
                        ✓ Siap Import: {bulkPreview.filter((p) => p.status === "valid").length}
                      </span>
                      {bulkPreview.filter((p) => p.status !== "valid").length > 0 && (
                        <span className="text-destructive font-bold">
                          ✕ Bermasalah: {bulkPreview.filter((p) => p.status !== "valid").length}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="max-h-48 overflow-y-auto rounded-xl border border-border divide-y divide-border text-xs">
                    {bulkPreview.map((item, idx) => (
                      <div
                        key={idx}
                        className={`flex items-center justify-between p-2.5 ${item.status === "valid" ? "bg-card" : "bg-destructive/10"
                          }`}
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold">{item.nis || "(Tanpa NIS)"}</span>
                            <span className="font-semibold text-foreground">{item.name || "(Tanpa Nama)"}</span>
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            Target:{" "}
                            {item.status === "valid" ? (
                              <b className="text-emerald-600">Kelas {item.className}</b>
                            ) : (
                              <span className="text-destructive">{item.message}</span>
                            )}
                          </p>
                        </div>

                        <div>
                          {item.status === "valid" ? (
                            <span className="rounded bg-emerald-500/10 text-emerald-600 px-2 py-0.5 text-[10px] font-bold">
                              Valid
                            </span>
                          ) : (
                            <span className="rounded bg-destructive/20 text-destructive px-2 py-0.5 text-[10px] font-bold">
                              Error
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer Modal */}
            <div className="flex items-center justify-end gap-2 border-t pt-3">
              <button
                type="button"
                onClick={() => {
                  setShowBulkStudentModal(false);
                  setBulkTxtContent("");
                  setBulkPreview([]);
                }}
                className="rounded-xl border border-input px-4 py-2 text-xs font-bold hover:bg-muted"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleExecuteBulkImport}
                disabled={
                  bulkImporting ||
                  bulkPreview.filter((p) => p.status === "valid").length === 0
                }
                className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground shadow-sm hover:bg-primary/90 disabled:opacity-50 transition"
              >
                {bulkImporting
                  ? "Mengimpor Siswa…"
                  : `Import ${bulkPreview.filter((p) => p.status === "valid").length} Siswa`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* TAB 3: PENUGASAN PENGAWAS (CRUD + FILTER KELAS YANG DIJAGA)   */}
      {/* ============================================================== */}
      {activeTab === "proctors" && (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Form Plot Pengawas */}
          <div className="rounded-3xl border-2 border-border bg-card p-5 shadow-pop space-y-4">
            <h2 className="text-lg font-bold">Tugaskan Pengawas Ruangan</h2>
            <p className="text-xs text-muted-foreground">
              Pilih jadwal ujian dan petugas pengawas yang akan berjaga.
            </p>
            <form onSubmit={handleAssignProctor} className="space-y-3">
              <label className="block text-xs font-semibold">
                Jadwal Ujian
                <select
                  required
                  value={assignScheduleId}
                  onChange={(e) => setAssignScheduleId(e.target.value)}
                  className={input}
                >
                  <option value="">-- Pilih Jadwal --</option>
                  {schedules.map((s: any) => (
                    <option key={s.id} value={s.id}>
                      {formatScheduleLabel(s)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-semibold">
                Petugas Pengawas
                <select
                  required
                  value={assignProctorId}
                  onChange={(e) => setAssignProctorId(e.target.value)}
                  className={input}
                >
                  <option value="">-- Pilih Pengawas --</option>
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name} ({p.role.toUpperCase()})
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="submit"
                disabled={assigning}
                className={`${btn} w-full bg-primary text-primary-foreground`}
              >
                {assigning ? "Menyimpan..." : "Simpan Penugasan"}
              </button>
            </form>
          </div>

          {/* List Pengawas dengan Filter Kelas yang Dijaga */}
          <div className="lg:col-span-2 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold">Daftar Pengawas Ruang ({filteredProctors.length})</h2>
            </div>

            {/* Filter Bar */}
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border-2 border-border bg-card p-3 text-xs shadow-sm">
              <span className="font-bold">Filter Kelas Dijaga:</span>
              <select
                value={filterProctorClassId}
                onChange={(e) => setFilterProctorClassId(e.target.value)}
                className="rounded-xl border border-input bg-background px-3 py-1.5 text-xs outline-none"
              >
                <option value="all">Semua Kelas</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>Kelas {c.name}</option>
                ))}
              </select>

              <input
                type="text"
                placeholder="Cari pengawas / mapel / ruang..."
                value={filterProctorSearch}
                onChange={(e) => setFilterProctorSearch(e.target.value)}
                className="flex-1 rounded-xl border border-input bg-background px-3 py-1.5 text-xs outline-none min-w-[150px]"
              />
            </div>

            {filteredProctors.length === 0 ? (
              <div className="rounded-2xl bg-muted p-6 text-center text-muted-foreground text-xs">
                Tidak ada data penugasan pengawas yang cocok.
              </div>
            ) : (
              <div className="grid gap-2">
                {filteredProctors.map((pr: any, idx: number) => {
                  const label = `${pr.profiles?.full_name} di Kelas ${pr.exam_schedules?.classes?.name}`;
                  return (
                    <div key={idx} className="rounded-2xl border-2 border-border bg-card p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
                      <div>
                        <span className="font-bold text-sm block">{pr.profiles?.full_name}</span>
                        <span className="text-xs text-muted-foreground">
                          Menjaga: <b>Kelas {pr.exam_schedules?.classes?.name}</b> · {pr.exam_schedules?.subjects?.name} (Ruang: {pr.exam_schedules?.room})
                          {pr.exam_schedules?.starts_at && (
                            <> — {formatIdTimeRange(pr.exam_schedules.starts_at, pr.exam_schedules.ends_at)}</>
                          )}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => openEditProctorModal(pr)}
                          className="rounded-lg border border-input px-2.5 py-1 text-xs font-semibold hover:bg-muted"
                        >
                          Ubah Tugas
                        </button>
                        <button
                          onClick={() => handleRemoveProctor(pr.schedule_id, pr.proctor_id, label)}
                          className="rounded-lg border border-destructive/30 text-destructive px-2.5 py-1 text-xs font-semibold hover:bg-destructive/10"
                        >
                          Cabut Tugas
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL EDIT PENUGASAN PENGAWAS */}
      {editingProctor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-3xl border-2 border-border bg-card p-6 shadow-pop space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Ubah Penugasan Pengawas</h2>
              <button onClick={() => setEditingProctor(null)} className="text-xs text-muted-foreground hover:text-foreground">
                Tutup
              </button>
            </div>
            <form onSubmit={handleUpdateProctor} className="space-y-3">
              <label className="block text-xs font-semibold">
                Jadwal Ruangan Ujian
                <select
                  required
                  value={editAssignScheduleId}
                  onChange={(e) => setEditAssignScheduleId(e.target.value)}
                  className={input}
                >
                  {schedules.map((s: any) => (
                    <option key={s.id} value={s.id}>
                      {formatScheduleLabel(s)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-semibold">
                Petugas Pengawas
                <select
                  required
                  value={editAssignProctorId}
                  onChange={(e) => setEditAssignProctorId(e.target.value)}
                  className={input}
                >
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name} ({p.role.toUpperCase()})
                    </option>
                  ))}
                </select>
              </label>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingProctor(null)}
                  className="w-1/2 rounded-xl border border-input py-2 text-xs font-bold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={updatingProctor}
                  className="w-1/2 rounded-xl bg-primary text-primary-foreground py-2 text-xs font-bold"
                >
                  {updatingProctor ? "Menyimpan…" : "Simpan Perubahan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* TAB 4: MANAJEMEN PENGGUNA (FILTER PERAN & CRUD USER)           */}
      {/* ============================================================== */}
      {activeTab === "users" && (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Form Registrasi Pengguna */}
          <div className="rounded-3xl border-2 border-border bg-card p-5 shadow-pop space-y-4 h-fit self-start">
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
                  value={newRoleCategory}
                  onChange={(e) => {
                    const nextCategory = e.target.value as "guru_kelas" | "guru_bidang";
                    setNewRoleCategory(nextCategory);
                    if (nextCategory !== "guru_kelas") setNewAssignedClassId("");
                  }}
                  className={input}
                >
                  <option value="guru_kelas">Guru Kelas</option>
                  <option value="guru_bidang">Guru Bidang</option>
                </select>
              </label>

              {newRoleCategory === "guru_kelas" && (
                <label className="block text-xs font-semibold">
                  Wali Kelas untuk
                  <select
                    value={newAssignedClassId}
                    onChange={(e) => setNewAssignedClassId(e.target.value)}
                    className={input}
                  >
                    <option value="">-- Otomatis dari kelas pertama yang dipetakan --</option>
                    {classes.map((c: any) => (
                      <option key={c.id} value={c.id}>
                        Kelas {c.name}{c.homeroom_name ? ` (Saat ini: ${c.homeroom_name})` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {/* Checkbox: Tambah Role Pengawas */}
              <label className="flex items-center gap-2.5 rounded-xl border-2 border-border bg-background p-3 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={newIsProctor}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setNewIsProctor(checked);
                    if (!checked) setNewProctorScheduleIds([]);
                  }}
                  className="h-4 w-4 rounded accent-primary"
                />
                <div>
                  <span className="block font-bold">Beri Peran Tambahan Sebagai Pengawas</span>
                  <span className="text-[11px] font-normal text-muted-foreground">
                    Guru ini juga akan dapat mengakses dashboard pengawas dan memonitor ujian di kelas lain.
                  </span>
                </div>
              </label>

              {/* Pemetaan Guru ke Kelas Lain Sebagai Pengawas */}
              {newIsProctor && (
                <div className="space-y-2 rounded-xl border-2 border-emerald-500/30 bg-emerald-500/5 p-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                        Pilih Kelas Ujian yang Diawasi:
                      </span>
                      <p className="text-[11px] text-muted-foreground">
                        Petakan guru ini ke jadwal kelas yang ada ujiannya.
                      </p>
                    </div>
                  </div>

                  {schedules.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground italic">
                      Belum ada jadwal ujian aktif. Guru tetap dapat ditugaskan nanti lewat menu Jadwal.
                    </p>
                  ) : (
                    <label className="block text-xs font-semibold">
                      Dropdown Kelas Ujian
                      <select
                        value={newProctorScheduleIds[0] || ""}
                        onChange={(e) => {
                          const val = e.target.value;
                          setNewProctorScheduleIds(val ? [val] : []);
                        }}
                        className={input}
                      >
                        <option value="">-- Semua Kelas Ujian (Tanpa Batasan) --</option>
                        {schedules.map((s: any) => (
                          <option key={s.id} value={s.id}>
                            Kelas {s.classes?.name} — {s.subjects?.name} (Ruang: {s.room || "Kelas"})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              )}

              {/* Pemetaan Ketat Mapel & Kelas (Guru Kelas maupun Guru Bidang) */}
              <TeacherAssignmentPicker
                classes={classes.map((c) => ({ id: c.id, name: c.name }))}
                subjects={subjects.map((s) => ({ id: s.id, name: s.name }))}
                value={newAssignments}
                onChange={setNewAssignments}
              />

              <button
                type="submit"
                disabled={creatingUser}
                className={`${btn} w-full bg-primary text-primary-foreground`}
              >
                {creatingUser ? "Mendaftarkan…" : "Simpan Pengguna"}
              </button>
            </form>
          </div>

          {/* List Pengguna dengan Filter Peran */}
          <div className="lg:col-span-2 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold">Daftar Akun Pengguna ({filteredProfiles.length})</h2>
            </div>

            {/* Filter Peran & Pencarian */}
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border-2 border-border bg-card p-3 text-xs shadow-sm">
              <span className="font-bold">Filter Peran:</span>
              <div className="flex flex-wrap gap-1">
                {[
                  { id: "all", label: "Semua Peran" },
                  { id: "admin", label: "Administrator" },
                  { id: "guru_kelas", label: "Guru Kelas" },
                  { id: "guru_bidang", label: "Guru Bidang" },
                ].map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setFilterUserRole(r.id as any)}
                    className={`rounded-xl px-2.5 py-1 font-semibold transition ${filterUserRole === r.id
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                      }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>

              <input
                type="text"
                placeholder="Cari nama atau email..."
                value={searchUser}
                onChange={(e) => setSearchUser(e.target.value)}
                className="flex-1 rounded-xl border border-input bg-background px-3 py-1.5 text-xs outline-none min-w-[150px] ml-auto"
              />
            </div>

            {loadingProfiles ? (
              <AppLoader label="Memuat data pengguna…" />
            ) : filteredProfiles.length === 0 ? (
              <div className="rounded-2xl bg-muted p-6 text-center text-muted-foreground text-xs">
                Tidak ada akun pengguna yang cocok dengan filter ini.
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {filteredProfiles.map((p) => {
                  const taughtClass = classes.find((c) => c.homeroom_teacher_id === p.id);
                  const isGuru = p.role === "guru";
                  const teacherType = p.teacher_type || "kelas";

                  // Ambil pemetaan kelas & mapel untuk guru (guru kelas maupun guru bidang)
                  const mappedClassIds = Array.from(
                    new Set([
                      ...(taughtClass ? [taughtClass.id] : []),
                      ...allTeacherClasses
                        .filter((tc: any) => tc.teacher_id === p.id)
                        .map((tc: any) => tc.class_id),
                    ])
                  );
                  const mappedClasses = mappedClassIds
                    .map((cid) => classes.find((c) => c.id === cid)?.name)
                    .filter(Boolean);

                  const mappedSubjects = allTeacherSubjects
                    .filter((ts: any) => ts.teacher_id === p.id)
                    .map((ts: any) => subjects.find((s) => s.id === ts.subject_id)?.name)
                    .filter(Boolean);

                  let roleBadge = p.role.toUpperCase();
                  if (p.role === "admin") {
                    roleBadge = "ADMIN";
                  } else if (teacherType === "bidang") {
                    roleBadge = "GURU BIDANG";
                  } else {
                    roleBadge = "GURU KELAS";
                  }

                  return (
                    <div key={p.id} className="rounded-2xl border-2 border-border bg-card p-4 space-y-2 flex flex-col justify-between shadow-sm">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm truncate">{p.full_name}</span>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-bold text-secondary-foreground">
                              {roleBadge}
                            </span>
                            {Boolean(p.is_proctor) && (
                              <span className="rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 text-[10px] font-bold border border-emerald-500/30">
                                + PENGAWAS
                              </span>
                            )}
                          </div>
                        </div>
                        <p className="text-xs text-muted-foreground truncate">{p.email}</p>

                        {isGuru && (() => {
                          const userAssigns = allTeacherAssignments.filter((ta: any) => ta.teacher_id === p.id);
                          const bySubj = new Map<string, string[]>();
                          userAssigns.forEach((ta: any) => {
                            const sName = subjects.find((s) => s.id === ta.subject_id)?.name || ta.subject_id;
                            const cName = classes.find((c) => c.id === ta.class_id)?.name;
                            if (!cName) return;
                            const list = bySubj.get(sName) || [];
                            if (!list.includes(cName)) list.push(cName);
                            bySubj.set(sName, list);
                          });
                          const entries = Array.from(bySubj.entries());
                          return (
                            <div className="space-y-0.5 mt-1">
                              {entries.length === 0 ? (
                                <p className="text-xs font-medium text-muted-foreground">
                                  Penugasan: <b>Belum dipetakan</b>
                                </p>
                              ) : (
                                entries.map(([sName, cList]) => (
                                  <p key={sName} className="text-xs font-medium text-primary">
                                    {sName}: <b>Kelas {cList.join(", ")}</b>
                                  </p>
                                ))
                              )}
                            </div>
                          );
                        })()}

                        {Boolean(p.is_proctor) && (
                          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400 mt-1">
                            Mengawasi:{" "}
                            <b>
                              {(() => {
                                const assignedScheds = proctors
                                  .filter((pr: any) => pr.proctor_id === p.id)
                                  .map((pr: any) => pr.exam_schedules?.classes?.name)
                                  .filter(Boolean);
                                return assignedScheds.length > 0
                                  ? `Kelas ${[...new Set(assignedScheds)].join(", ")}`
                                  : "Semua Kelas Ujian";
                              })()}
                            </b>
                          </p>
                        )}
                      </div>
                      <div className="flex items-center justify-end gap-2 pt-2 border-t">
                        <button
                          onClick={() => openEditUserModal(p)}
                          className="text-xs font-semibold text-primary hover:underline"
                        >
                          Edit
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
            )}
          </div>
        </div>
      )}

      {/* MODAL EDIT & PEMETAAN RUANG GURU */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-3xl border-2 border-border bg-card p-6 shadow-pop space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Edit Akun & Pemetaan Peran</h2>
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
                  value={editRoleCategory}
                  onChange={(e) => {
                    const nextCat = e.target.value as any;
                    setEditRoleCategory(nextCat);
                    if (nextCat !== "guru_kelas") setEditClassId("");
                  }}
                  className={input}
                >
                  <option value="guru_kelas">Guru Kelas</option>
                  <option value="guru_bidang">Guru Bidang</option>
                  {editingUser.role === "admin" && <option value="admin">Administrator</option>}
                </select>
              </label>

              {editRoleCategory === "guru_kelas" && (
                <label className="block text-xs font-semibold">
                  Wali Kelas untuk
                  <select
                    value={editClassId}
                    onChange={(e) => setEditClassId(e.target.value)}
                    className={input}
                  >
                    <option value="">-- Otomatis dari kelas pertama yang dipetakan --</option>
                    {classes.map((c: any) => (
                      <option key={c.id} value={c.id}>
                        Kelas {c.name}
                        {c.homeroom_name && c.homeroom_teacher_id !== editingUser.id
                          ? ` (Saat ini: ${c.homeroom_name})`
                          : ""}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {/* Checkbox: Merangkap Pengawas */}
              <label className="flex items-center gap-2.5 rounded-xl border-2 border-border bg-background p-3 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={editIsProctor}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setEditIsProctor(checked);
                    if (!checked) setEditProctorScheduleIds([]);
                  }}
                  className="h-4 w-4 rounded accent-primary"
                />
                <div>
                  <span className="block font-bold">Beri Peran Tambahan Sebagai Pengawas</span>
                  <span className="text-[11px] font-normal text-muted-foreground">
                    Memungkinkan guru ini membuka dashboard pengawas & mengawasi ujian di kelas lain.
                  </span>
                </div>
              </label>

              {/* Pemetaan Guru ke Kelas Lain Sebagai Pengawas (Edit) */}
              {editIsProctor && (
                <div className="space-y-2 rounded-xl border-2 border-emerald-500/30 bg-emerald-500/5 p-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                        Pilih Kelas Ujian yang Diawasi:
                      </span>
                      <p className="text-[11px] text-muted-foreground">
                        Petakan guru ini ke jadwal kelas yang ada ujiannya.
                      </p>
                    </div>
                  </div>

                  {schedules.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground italic">
                      Belum ada jadwal ujian aktif. Guru tetap dapat ditugaskan nanti lewat menu Jadwal.
                    </p>
                  ) : (
                    <label className="block text-xs font-semibold">
                      Dropdown Kelas Ujian
                      <select
                        value={editProctorScheduleIds[0] || ""}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditProctorScheduleIds(val ? [val] : []);
                        }}
                        className={input}
                      >
                        <option value="">-- Semua Kelas Ujian (Tanpa Batasan) --</option>
                        {schedules.map((s: any) => (
                          <option key={s.id} value={s.id}>
                            Kelas {s.classes?.name} — {s.subjects?.name} (Ruang: {s.room || "Kelas"})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              )}

              {(editRoleCategory === "guru_kelas" || editRoleCategory === "guru_bidang") && (
                <TeacherAssignmentPicker
                  classes={classes.map((c) => ({ id: c.id, name: c.name }))}
                  subjects={subjects.map((s) => ({ id: s.id, name: s.name }))}
                  value={editAssignments}
                  onChange={setEditAssignments}
                />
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

      {/* ============================================================== */}
      {/* TAB: MANAJEMEN MATA PELAJARAN (CRUD MAPEL)                     */}
      {/* ============================================================== */}
      {activeTab === "subjects" && (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Form Tambah Mapel */}
          <section className="rounded-3xl border-2 border-border bg-card p-5 shadow-pop space-y-4 h-fit">
            <div>
              <h2 className="text-lg font-bold">Tambah Mata Pelajaran</h2>
              <p className="text-xs text-muted-foreground">
                Tambahkan nama mata pelajaran baru yang diajarkan di sekolah.
              </p>
            </div>
            <form onSubmit={handleCreateSubject} className="space-y-3">
              <label className="block text-xs font-semibold">
                Nama Mata Pelajaran
                <input
                  required
                  value={newSubjectName}
                  onChange={(e) => setNewSubjectName(e.target.value)}
                  placeholder="Contoh: Matematika, Bahasa Arab, PJOK"
                  className={input}
                />
              </label>

              <label className="block text-xs font-semibold">
                Urutan Tampil (Opsional)
                <input
                  type="number"
                  min={0}
                  value={newSubjectSortOrder}
                  onChange={(e) => setNewSubjectSortOrder(e.target.value)}
                  placeholder="Otomatis di urutan terakhir"
                  className={input}
                />
              </label>

              <button
                type="submit"
                disabled={savingSubject}
                className="w-full rounded-2xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground shadow-pop disabled:opacity-60"
              >
                {savingSubject ? "Menyimpan..." : "+ Tambah Mata Pelajaran"}
              </button>
            </form>
          </section>

          {/* Daftar Mata Pelajaran */}
          <section className="lg:col-span-2 rounded-3xl border-2 border-border bg-card p-5 shadow-pop space-y-4">
            <div className="flex items-center justify-between gap-2 border-b pb-3">
              <div>
                <h2 className="text-lg font-bold">Daftar Mata Pelajaran ({subjects.length})</h2>
                <p className="text-xs text-muted-foreground">
                  Daftar ini digunakan pada pemetaan guru, jadwal ujian, dan bank soal.
                </p>
              </div>
            </div>

            {subjects.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Belum ada mata pelajaran terdaftar.
              </p>
            ) : (
              <div className="divide-y divide-border rounded-2xl border border-border overflow-hidden">
                {subjects.map((s: any, idx: number) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-3 bg-card px-4 py-3 hover:bg-muted/30 transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-xs font-bold text-primary">
                        {s.sort_order ?? idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="font-bold text-sm truncate">{s.name}</p>
                        <p className="text-[11px] font-mono text-muted-foreground truncate">
                          ID: {s.id}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSubject({
                            id: s.id,
                            name: s.name,
                            sort_order: Number(s.sort_order) || 0,
                          });
                          setEditSubjectName(s.name);
                          setEditSubjectSortOrder(String(s.sort_order ?? 0));
                        }}
                        className="rounded-xl border border-border bg-background px-3 py-1.5 text-xs font-semibold hover:border-primary hover:text-primary transition"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSubject({ id: s.id, name: s.name })}
                        className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive hover:text-destructive-foreground transition"
                      >
                        Hapus
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Modal Edit Mata Pelajaran */}
          {editingSubject && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
              <div className="w-full max-w-md rounded-3xl border-2 border-border bg-card p-6 shadow-pop space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold">Edit Mata Pelajaran</h2>
                  <button
                    type="button"
                    onClick={() => setEditingSubject(null)}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    Tutup
                  </button>
                </div>
                <form onSubmit={handleUpdateSubject} className="space-y-3">
                  <label className="block text-xs font-semibold">
                    Nama Mata Pelajaran
                    <input
                      required
                      value={editSubjectName}
                      onChange={(e) => setEditSubjectName(e.target.value)}
                      className={input}
                    />
                  </label>
                  <label className="block text-xs font-semibold">
                    Urutan Tampil
                    <input
                      type="number"
                      min={0}
                      value={editSubjectSortOrder}
                      onChange={(e) => setEditSubjectSortOrder(e.target.value)}
                      className={input}
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setEditingSubject(null)}
                      className="rounded-2xl border-2 border-border bg-card px-4 py-2.5 text-sm font-bold"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={updatingSubject}
                      className="rounded-2xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground shadow-pop disabled:opacity-60"
                    >
                      {updatingSubject ? "Menyimpan..." : "Simpan Perubahan"}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ============================================================== */}
      {/* TAB 5: BANK SOAL (CRUD LENGKAP & FILTER KELAS / MAPEL)         */}
      {/* ============================================================== */}
      {activeTab === "questions" && (
        <div className="space-y-4">
          {/* Header & Filter Bank Soal */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-border bg-card p-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold">Filter:</span>
              <select
                value={filterClassId}
                onChange={(e) => setFilterClassId(e.target.value)}
                className="rounded-xl border border-input bg-background px-3 py-1.5 text-xs outline-none"
              >
                <option value="all">Semua Kelas</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>Kelas {c.name}</option>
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

              <select
                value={filterQuestionKind}
                onChange={(e) => setFilterQuestionKind(e.target.value as any)}
                className="rounded-xl border border-input bg-background px-3 py-1.5 text-xs outline-none"
              >
                <option value="all">Semua Jenis Soal</option>
                <option value="pg">Pilihan Ganda</option>
                <option value="mc">Pilihan Ganda Kompleks</option>
                <option value="kategori">Kategori (Benar / Salah)</option>
                {essayEnabled && <option value="esai">Esai</option>}
              </select>

              <input
                type="text"
                placeholder="Cari pertanyaan..."
                value={questionSearch}
                onChange={(e) => setQuestionSearch(e.target.value)}
                className="rounded-xl border border-input bg-background px-3 py-1.5 text-xs outline-none min-w-[150px]"
              />

              {filterClassId !== "all" && filterSubjectId !== "all" && filteredQuestions.length > 0 && (
                <button
                  type="button"
                  onClick={handleDeleteAllAdminQuestions}
                  disabled={deletingAllQuestions}
                  title="Hapus soal pada kelas, mata pelajaran, dan jenis soal terpilih"
                  className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs font-bold text-destructive hover:bg-destructive hover:text-destructive-foreground disabled:opacity-50 transition shrink-0"
                >
                  {deletingAllQuestions
                    ? "Menghapus..."
                    : `Hapus ${
                        filterQuestionKind === "all"
                          ? "Semua"
                          : filterQuestionKind === "pg"
                            ? "PG"
                            : filterQuestionKind === "mc"
                              ? "MC"
                              : filterQuestionKind === "kategori"
                                ? "Kategori"
                                : "Esai"
                      } (${
                        (allQuestions as any[]).filter(
                          (q: any) =>
                            q.class_id === filterClassId &&
                            q.subject_id === filterSubjectId &&
                            (filterQuestionKind === "all" || q.kind === filterQuestionKind)
                        ).length
                      })`}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Toggle Pengaturan Soal Esai */}
              <div className="flex items-center gap-2 bg-muted/40 px-3 py-1 rounded-xl border border-border text-xs">
                <span className="font-semibold text-foreground">Fitur Esai:</span>
                <span className={`font-bold ${essayEnabled ? "text-emerald-600" : "text-muted-foreground"}`}>
                  {essayEnabled ? "Aktif" : "Nonaktif"}
                </span>
                <button
                  type="button"
                  onClick={() => handleToggleEssay(!essayEnabled)}
                  className={`rounded-lg px-2.5 py-0.5 text-xs font-bold transition border ${
                    essayEnabled
                      ? "border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300"
                      : "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                  }`}
                >
                  {essayEnabled ? "Nonaktifkan" : "Aktifkan"}
                </button>
              </div>

              {classes.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setDupSourceClassId(filterClassId !== "all" ? filterClassId : classes[0]?.id || "");
                    setDupSourceSubjectId(filterSubjectId !== "all" ? filterSubjectId : subjects[0]?.id || "");
                    setDuplicateTargetClassIds([]);
                    setDuplicateSkipExisting(true);
                    setShowDuplicateModal(true);
                  }}
                  className={`${btn} border-2 border-primary/50 bg-primary/10 text-primary hover:bg-primary/20`}
                >
                  Duplikat ke Kelas Lain
                </button>
              )}
              <button
                onClick={() => {
                  setImportClassId(filterClassId !== "all" ? filterClassId : classes[0]?.id || "");
                  setImportSubjectId(filterSubjectId !== "all" ? filterSubjectId : subjects[0]?.id || "");
                  setImportExtraClassIds([]);
                  setShowImportCopyClasses(false);
                  setIsImportingQuestions(true);
                }}
                className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700`}
              >
                Impor Soal (Word / PDF)
              </button>
              <button
                onClick={() => setIsAddingQuestion(true)}
                className={`${btn} bg-primary text-primary-foreground`}
              >
                + Tambah Soal
              </button>
            </div>
          </div>

          {loadingQuestions ? (
            <AppLoader label="Memuat bank soal…" />
          ) : filteredQuestions.length === 0 ? (
            <div className="rounded-2xl bg-muted p-8 text-center text-muted-foreground text-sm">
              Tidak ada soal yang ditemukan pada filter ini.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredQuestions.map((q: any, idx: number) => (
                <div key={q.id} className="rounded-2xl border-2 border-border bg-card p-4 space-y-2 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="rounded-full bg-primary/10 text-primary px-2.5 py-0.5 text-[11px] font-bold">
                          Kelas {q.classes?.name}
                        </span>
                        <span className="rounded-full bg-secondary text-secondary-foreground px-2.5 py-0.5 text-[11px] font-bold">
                          {q.subjects?.name}
                        </span>
                        <span className={`text-[10px] px-2 py-0.5 rounded font-bold uppercase ${q.kind === "pg"
                          ? "bg-blue-500/10 text-blue-600"
                          : q.kind === "mc"
                            ? "bg-emerald-500/10 text-emerald-600"
                            : q.kind === "kategori"
                              ? "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                              : "bg-purple-500/10 text-purple-600"
                          }`}>
                          {q.kind === "pg" ? "Pilihan Ganda" : q.kind === "mc" ? "Multiple Choice" : q.kind === "kategori" ? "Kategori (Benar/Salah)" : "Esai"}
                        </span>
                      </div>
                      <div className="font-semibold text-sm flex items-start gap-1.5 leading-relaxed">
                        <span className="shrink-0">{idx + 1}.</span>
                        <div className="whitespace-pre-wrap min-w-0">
                          <MathRenderer text={q.question} />
                        </div>
                      </div>
                      {q.image_url && (
                        <div className="mt-2 overflow-hidden rounded-xl border border-border bg-muted/30 p-2 inline-block max-h-40">
                          <img src={q.image_url} alt="Lampiran Soal" className="max-h-36 w-auto object-contain rounded-lg" />
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => openEditQuestionModal(q)}
                        className="rounded-lg border border-input px-2.5 py-1 text-xs font-semibold hover:bg-muted"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleDeleteQuestion(q.id)}
                        className="rounded-lg border border-destructive/30 text-destructive px-2.5 py-1 text-xs font-semibold hover:bg-destructive/10"
                      >
                        Hapus
                      </button>
                    </div>
                  </div>

                  {q.kind === "kategori" && Array.isArray(q.options) && (
                    <div className="pt-2 text-xs overflow-x-auto">
                      <table className="w-full border-collapse border border-border text-left rounded-xl overflow-hidden">
                        <thead>
                          <tr className="bg-muted/50 border-b border-border">
                            <th className="p-2 w-10 text-center font-bold">No</th>
                            <th className="p-2 font-bold">Pernyataan</th>
                            {(q.categories || ["Benar", "Salah"]).map((cat: string, cIdx: number) => (
                              <th key={cIdx} className="p-2 text-center font-bold w-24">{cat}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {q.options.map((stmt: string, sIdx: number) => {
                            const correctCatIdx = Array.isArray(q.answers) ? q.answers[sIdx] : null;
                            return (
                              <tr key={sIdx} className="border-b border-border/60 hover:bg-muted/20">
                                <td className="p-2 text-center text-muted-foreground font-semibold">{sIdx + 1}</td>
                                <td className="p-2 font-medium">
                                  <MathRenderer text={stmt} />
                                </td>
                                {(q.categories || ["Benar", "Salah"]).map((cat: string, cIdx: number) => {
                                  const isKey = correctCatIdx === cIdx;
                                  return (
                                    <td key={cIdx} className="p-2 text-center">
                                      {isKey ? (
                                        <span className="inline-flex items-center justify-center h-6 w-6 rounded-md bg-emerald-600 text-white text-xs font-bold shadow-sm">
                                          ✓
                                        </span>
                                      ) : (
                                        <span className="text-muted-foreground/30 font-bold">—</span>
                                      )}
                                    </td>
                                  );
                                })}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {(q.kind === "pg" || q.kind === "mc") && Array.isArray(q.options) && (
                    <div className="grid grid-cols-2 gap-2 text-xs pt-2">
                      {q.options.map((opt: string, optIdx: number) => {
                        const isAnswer =
                          q.kind === "pg"
                            ? optIdx === q.answer
                            : Array.isArray(q.answers) && q.answers.includes(optIdx);
                        const optImg = q.option_images?.[optIdx];
                        return (
                          <div
                            key={optIdx}
                            className={`p-2 rounded-xl border flex items-center gap-2 ${isAnswer
                              ? "border-emerald-500 bg-emerald-500/10 font-bold text-emerald-700 dark:text-emerald-300"
                              : "border-border"
                              }`}
                          >
                            {q.kind === "mc" ? (
                              <div
                                className={`h-4 w-4 rounded border flex items-center justify-center font-bold text-[10px] shrink-0 ${isAnswer
                                  ? "border-emerald-600 bg-emerald-600 text-white"
                                  : "border-muted-foreground/40"
                                  }`}
                              >
                                {isAnswer ? "✓" : ""}
                              </div>
                            ) : (
                              <span className="shrink-0">{String.fromCharCode(65 + optIdx)}.</span>
                            )}
                            {optImg && (
                              <img
                                src={optImg}
                                alt="Lampiran Opsi"
                                className="h-10 w-10 object-contain rounded-lg border border-border bg-card p-0.5 shrink-0"
                              />
                            )}
                            <span className="flex-1">
                              <MathRenderer text={opt} /> {isAnswer && "✓"}
                            </span>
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

      {/* MODAL UNGGAH FILE SOAL (WORD / PDF) */}
      {isImportingQuestions && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl rounded-3xl border-2 border-border bg-card p-6 shadow-pop space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h2 className="text-lg font-bold">Impor Soal dari Dokumen</h2>
                <p className="text-xs text-muted-foreground">
                  Unggah dokumen Word (.docx) atau PDF (.pdf) untuk mengekstrak soal dan menyimpannya ke bank soal.
                </p>
              </div>
              <button
                onClick={() => setIsImportingQuestions(false)}
                className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                ✕
              </button>
            </div>

            {/* Pemilihan Kelas dan Mata Pelajaran Tujuan */}
            <div className="space-y-3 bg-muted/40 p-4 rounded-2xl border">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1">Target Kelas Utama:</label>
                  <select
                    value={importClassId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setImportClassId(nextId);
                      setImportExtraClassIds((prev) => prev.filter((id) => id !== nextId));
                    }}
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs outline-none"
                  >
                    <option value="" disabled>-- Pilih Kelas --</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>Kelas {c.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">Target Mata Pelajaran:</label>
                  <select
                    value={importSubjectId}
                    onChange={(e) => setImportSubjectId(e.target.value)}
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs outline-none"
                  >
                    <option value="" disabled>-- Pilih Mapel --</option>
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Opsi Salin Sekaligus ke Kelas Lain (sama seperti di Portal Guru) */}
              {importClassId && classes.length > 1 && (
                <div className="rounded-xl border border-border bg-background/70 px-3 py-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs">
                      <span className="font-bold text-foreground">Salin soal hasil impor ke kelas lain:</span>{" "}
                      <span className="text-muted-foreground">
                        {importExtraClassIds.length === 0
                          ? `Hanya Kelas ${classes.find((c) => c.id === importClassId)?.name || "-"}`
                          : `Kelas ${classes.find((c) => c.id === importClassId)?.name || "-"}, ${importExtraClassIds
                              .map((id) => classes.find((c) => c.id === id)?.name)
                              .filter(Boolean)
                              .join(", ")}`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {importExtraClassIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setImportExtraClassIds([])}
                          className="text-xs font-semibold text-muted-foreground hover:underline"
                        >
                          Reset
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowImportCopyClasses((v) => !v)}
                        className="rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary hover:bg-primary/20 transition"
                      >
                        {showImportCopyClasses ? "Tutup" : importExtraClassIds.length > 0 ? "Ubah Kelas" : "+ Pilih Kelas"}
                      </button>
                    </div>
                  </div>

                  {showImportCopyClasses && (
                    <div className="pt-2 border-t border-border/60 space-y-2">
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            const others = classes.filter((c) => c.id !== importClassId).map((c) => c.id);
                            setImportExtraClassIds(importExtraClassIds.length === others.length ? [] : others);
                          }}
                          className="text-[11px] font-bold text-primary hover:underline"
                        >
                          {importExtraClassIds.length === classes.filter((c) => c.id !== importClassId).length
                            ? "Batal Pilih Semua"
                            : "Pilih Semua Kelas"}
                        </button>
                      </div>
                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                        {classes
                          .filter((c) => c.id !== importClassId)
                          .map((c) => {
                            const checked = importExtraClassIds.includes(c.id);
                            return (
                              <label
                                key={c.id}
                                className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-semibold cursor-pointer transition ${
                                  checked
                                    ? "border-primary bg-primary/10 text-primary"
                                    : "border-border bg-card hover:border-primary/50"
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setImportExtraClassIds((prev) =>
                                      prev.includes(c.id) ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                                    )
                                  }
                                  className="accent-primary"
                                />
                                <span>{c.name}</span>
                              </label>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Komponen Word / PDF Import */}
            {importClassId && importSubjectId ? (
              <WordImport
                classId={importClassId}
                className={classes.find((c) => c.id === importClassId)?.name || ""}
                subjectId={importSubjectId}
                subjectName={subjects.find((s) => s.id === importSubjectId)?.name || ""}
                availableClasses={classes.map((c) => ({ id: c.id, name: c.name }))}
                externalTargetClassIds={Array.from(new Set([importClassId, ...importExtraClassIds]))}
                essayEnabled={essayEnabled}
                onSaved={() => {
                  qc.invalidateQueries({ queryKey: ["admin-questions"] });
                  setImportExtraClassIds([]);
                  setIsImportingQuestions(false);
                  showSuccess("Berhasil Menyimpan Soal", "Semua soal hasil ekstraksi telah ditambahkan ke bank soal!");
                }}
              />
            ) : (
              <div className="p-4 text-center text-xs text-muted-foreground bg-muted/20 rounded-xl">
                Silakan pilih kelas dan mata pelajaran target terlebih dahulu untuk mengunggah berkas.
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL TAMBAH SOAL MANUAL */}
      {isAddingQuestion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-3xl border-2 border-border bg-card p-6 shadow-pop space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Tambah Soal Ujian Baru</h2>
              <button onClick={() => setIsAddingQuestion(false)} className="text-xs text-muted-foreground hover:text-foreground">
                Tutup
              </button>
            </div>
            <form onSubmit={handleCreateQuestion} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs font-semibold">
                  Kelas
                  <select
                    required
                    value={newQClassId}
                    onChange={(e) => setNewQClassId(e.target.value)}
                    className={input}
                  >
                    <option value="">-- Pilih Kelas --</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>Kelas {c.name}</option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-semibold">
                  Mata Pelajaran
                  <select
                    required
                    value={newQSubjectId}
                    onChange={(e) => setNewQSubjectId(e.target.value)}
                    className={input}
                  >
                    <option value="">-- Pilih Mapel --</option>
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </label>
              </div>

              {classes.length > 1 && (
                <div className="space-y-1.5 rounded-2xl border border-border bg-muted/30 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-foreground">
                      Terapkan juga ke kelas lain ({new Set([newQClassId, ...newQExtraClassIds].filter(Boolean)).size} kelas):
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setNewQExtraClassIds(classes.map((c) => c.id).filter((id) => id !== newQClassId))}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        Pilih Semua
                      </button>
                      {newQExtraClassIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setNewQExtraClassIds([])}
                          className="text-xs font-semibold text-muted-foreground hover:underline"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {classes.map((c) => {
                      const isMain = c.id === newQClassId;
                      const selected = isMain || newQExtraClassIds.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          disabled={isMain}
                          onClick={() =>
                            setNewQExtraClassIds((prev) =>
                              prev.includes(c.id) ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                            )
                          }
                          className={`rounded-xl border px-2.5 py-1 text-xs font-semibold transition ${
                            selected
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-card text-foreground hover:bg-muted"
                          } ${isMain ? "opacity-80 cursor-default" : ""}`}
                        >
                          {selected ? "✓ " : ""}{c.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="block text-xs font-semibold">
                Jenis Soal
                <div className="flex flex-wrap gap-2 mt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setNewQKind("pg");
                      if (newQOpts.length < 4) {
                        setNewQOpts([...newQOpts, ...Array(4 - newQOpts.length).fill("")]);
                        setNewQOptionImages([...newQOptionImages, ...Array(4 - newQOptionImages.length).fill(null)]);
                      }
                    }}
                    className={`flex-1 min-w-[110px] rounded-xl py-2 text-xs font-bold border-2 transition ${newQKind === "pg" ? "border-primary bg-primary text-primary-foreground" : "border-border"
                      }`}
                  >
                    Pilihan Ganda
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewQKind("mc");
                      if (newQOpts.length !== 3) {
                        setNewQOpts(newQOpts.length > 3 ? newQOpts.slice(0, 3) : [...newQOpts, ...Array(3 - newQOpts.length).fill("")]);
                        setNewQOptionImages(newQOptionImages.length > 3 ? newQOptionImages.slice(0, 3) : [...newQOptionImages, ...Array(3 - newQOptionImages.length).fill(null)]);
                      }
                    }}
                    className={`flex-1 min-w-[110px] rounded-xl py-2 text-xs font-bold border-2 transition ${newQKind === "mc" ? "border-primary bg-primary text-primary-foreground" : "border-border"
                      }`}
                  >
                    Pilihan Ganda Kompleks
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewQKind("kategori")}
                    className={`flex-1 min-w-[110px] rounded-xl py-2 text-xs font-bold border-2 transition ${newQKind === "kategori" ? "border-primary bg-primary text-primary-foreground" : "border-border"
                      }`}
                  >
                    Kategori (Benar/Salah)
                  </button>
                  {essayEnabled && (
                    <button
                      type="button"
                      onClick={() => setNewQKind("esai")}
                      className={`flex-1 min-w-[90px] rounded-xl py-2 text-xs font-bold border-2 transition ${newQKind === "esai" ? "border-primary bg-primary text-primary-foreground" : "border-border"
                        }`}
                    >
                      Esai
                    </button>
                  )}
                </div>
              </label>

              <div className="block text-xs font-semibold space-y-1">
                <span>Teks Pertanyaan / Narasi</span>
                <MathEditable multiline
                  rows={3}
                  value={newQText}
                  onChange={(__v: string) => setNewQText(__v)}
                  placeholder="Ketik pertanyaan atau teks narasi soal di sini..."
                  className={input}
                />
              </div>

              <ImageUploader
                value={newQImageUrl}
                onChange={setNewQImageUrl}
                label="Gambar Lampiran Soal"
              />

              {newQKind === "kategori" && (
                <div className="space-y-3 pt-2 border-t">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">
                      Tabel Pernyataan & Kunci Kategori:
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setNewQStatements((prev) => [...prev, ""]);
                        setNewQCategoryAnswers((prev) => [...prev, 0]);
                      }}
                      className="rounded-lg bg-primary/10 text-primary px-2.5 py-1 text-xs font-bold hover:bg-primary/20 transition"
                    >
                      + Tambah Baris
                    </button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Tuliskan pernyataan pada setiap baris dan pilih kunci jawaban kategori yang benar (Benar atau Salah).
                  </p>

                  <div className="space-y-2">
                    {newQStatements.map((stmt, sIdx) => {
                      const curAns = newQCategoryAnswers[sIdx] ?? 0;
                      return (
                        <div key={sIdx} className="rounded-xl border border-border p-3 space-y-2 bg-muted/20">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-xs text-foreground">
                              Pernyataan {sIdx + 1}
                            </span>
                            <div className="flex items-center gap-2">
                              {/* Pilihan Kunci Kategori */}
                              <div className="flex items-center gap-1">
                                {newQCategories.map((cat, cIdx) => {
                                  const isSelected = curAns === cIdx;
                                  return (
                                    <button
                                      key={cIdx}
                                      type="button"
                                      onClick={() => {
                                        const updated = [...newQCategoryAnswers];
                                        updated[sIdx] = cIdx;
                                        setNewQCategoryAnswers(updated);
                                      }}
                                      className={`rounded-lg px-2.5 py-1 text-xs font-bold border transition ${
                                        isSelected
                                          ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                                          : "border-border bg-card text-foreground hover:border-primary/50"
                                      }`}
                                    >
                                      {cat} {isSelected && "✓"}
                                    </button>
                                  );
                                })}
                              </div>

                              {newQStatements.length > 2 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setNewQStatements((prev) => prev.filter((_, i) => i !== sIdx));
                                    setNewQCategoryAnswers((prev) => prev.filter((_, i) => i !== sIdx));
                                  }}
                                  className="text-destructive hover:bg-destructive/10 rounded-md p-1 text-xs font-bold"
                                  title="Hapus baris ini"
                                >
                                  ✕
                                </button>
                              )}
                            </div>
                          </div>

                          <MathEditable multiline
                            rows={2}
                            value={stmt}
                            onChange={(__v: string) => {
                              const updated = [...newQStatements];
                              updated[sIdx] = __v;
                              setNewQStatements(updated);
                            }}
                            placeholder={`Tuliskan pernyataan ${sIdx + 1} di sini...`}
                            className={input}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {(newQKind === "pg" || newQKind === "mc") && (
                <div className="space-y-2 pt-1 border-t">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold block">
                      {newQKind === "mc"
                        ? "Pilih satu atau lebih kotak centang (checkbox) untuk kunci jawaban benar:"
                        : "Pilihan Jawaban, Kunci & Gambar Opsi:"}
                    </span>
                    {newQKind === "mc" && (
                      <button
                        type="button"
                        onClick={() => {
                          setNewQOpts((prev) => [...prev, ""]);
                          setNewQOptionImages((prev) => [...prev, null]);
                        }}
                        className="rounded-lg bg-primary/10 text-primary px-2.5 py-1 text-xs font-bold hover:bg-primary/20 transition shrink-0"
                      >
                        + Tambah Opsi
                      </button>
                    )}
                  </div>
                  {newQOpts.map((_, idx) => {
                    const label = String.fromCharCode(65 + idx);
                    const isChecked = newQKind === "pg" ? newQAnswer === idx : newQAnswers.includes(idx);
                    const toggleAnswer = () => {
                      if (newQKind === "pg") {
                        setNewQAnswer(idx);
                      } else {
                        setNewQAnswers((prev) =>
                          prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx].sort((a, b) => a - b)
                        );
                      }
                    };

                    const removeOption = () => {
                      setNewQOpts((prev) => prev.filter((_, i) => i !== idx));
                      setNewQOptionImages((prev) => prev.filter((_, i) => i !== idx));
                      setNewQAnswers((prev) =>
                        prev.filter((i) => i !== idx).map((i) => (i > idx ? i - 1 : i))
                      );
                    };

                    return (
                      <div key={idx} className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={toggleAnswer}
                          className={`h-7 w-7 shrink-0 transition flex items-center justify-center font-bold text-xs ${newQKind === "mc"
                            ? `rounded-lg border-2 ${isChecked
                              ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                              : "border-muted-foreground/40 bg-card hover:border-primary"
                            }`
                            : `rounded-full border-2 ${isChecked
                              ? "border-primary bg-primary text-primary-foreground shadow-sm"
                              : "border-border bg-card hover:border-primary"
                            }`
                            }`}
                          title={`Pilih sebagai kunci jawaban benar (${label})`}
                        >
                          {newQKind === "mc" ? (isChecked ? "✓" : "") : label}
                        </button>
                        <MathEditable
                          value={newQOpts[idx] ?? ""}
                          onChange={(__v: string) => {
                            const updated = [...newQOpts];
                            updated[idx] = __v;
                            setNewQOpts(updated);
                          }}
                          placeholder={newQKind === "mc" ? `Pilihan jawaban ${idx + 1}` : `Jawaban opsi ${label}`}
                          className={input}
                        />
                        <ImageUploader
                          compact
                          value={newQOptionImages[idx] ?? null}
                          onChange={(url) => {
                            const updated = [...newQOptionImages];
                            updated[idx] = url;
                            setNewQOptionImages(updated);
                          }}
                          label={newQKind === "mc" ? `Gambar Opsi ${idx + 1}` : `Gambar Opsi ${label}`}
                        />
                        {newQKind === "mc" && newQOpts.length > 2 && (
                          <button
                            type="button"
                            onClick={removeOption}
                            title={`Hapus opsi ${idx + 1}`}
                            className="text-destructive hover:bg-destructive/10 rounded-lg p-1 text-xs font-bold transition shrink-0"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    );
                  })}
                  <p className="text-[11px] text-muted-foreground">
                    * {newQKind === "mc" ? "Centang kotak di kiri semua pilihan yang benar." : "Klik radio button di sebelah kiri opsi kunci jawaban benar."}
                  </p>
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddingQuestion(false)}
                  className="w-1/2 rounded-xl border border-input py-2 text-xs font-bold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingQuestion}
                  className="w-1/2 rounded-xl bg-primary text-primary-foreground py-2 text-xs font-bold"
                >
                  {savingQuestion ? "Menyimpan…" : "Simpan Soal"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL EDIT SOAL */}
      {editingQuestion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-3xl border-2 border-border bg-card p-6 shadow-pop space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Edit Soal Ujian</h2>
              <button onClick={() => setEditingQuestion(null)} className="text-xs text-muted-foreground hover:text-foreground">
                Tutup
              </button>
            </div>
            <form onSubmit={handleUpdateQuestion} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs font-semibold">
                  Kelas
                  <select
                    required
                    value={editQClassId}
                    onChange={(e) => setEditQClassId(e.target.value)}
                    className={input}
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>Kelas {c.name}</option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-semibold">
                  Mata Pelajaran
                  <select
                    required
                    value={editQSubjectId}
                    onChange={(e) => setEditQSubjectId(e.target.value)}
                    className={input}
                  >
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block text-xs font-semibold">
                Jenis Soal
                <div className="flex flex-wrap gap-2 mt-1">
                  <button
                    type="button"
                    onClick={() => setEditQKind("pg")}
                    className={`flex-1 min-w-[110px] rounded-xl py-2 text-xs font-bold border-2 transition ${editQKind === "pg" ? "border-primary bg-primary text-primary-foreground" : "border-border"
                      }`}
                  >
                    Pilihan Ganda
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditQKind("mc")}
                    className={`flex-1 min-w-[110px] rounded-xl py-2 text-xs font-bold border-2 transition ${editQKind === "mc" ? "border-primary bg-primary text-primary-foreground" : "border-border"
                      }`}
                  >
                    Pilihan Ganda Kompleks
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditQKind("kategori")}
                    className={`flex-1 min-w-[110px] rounded-xl py-2 text-xs font-bold border-2 transition ${editQKind === "kategori" ? "border-primary bg-primary text-primary-foreground" : "border-border"
                      }`}
                  >
                    Kategori (Benar/Salah)
                  </button>
                  {(essayEnabled || editingQuestion?.kind === "esai") && (
                    <button
                      type="button"
                      onClick={() => setEditQKind("esai")}
                      className={`flex-1 min-w-[90px] rounded-xl py-2 text-xs font-bold border-2 transition ${editQKind === "esai" ? "border-primary bg-primary text-primary-foreground" : "border-border"
                        }`}
                    >
                      Esai
                    </button>
                  )}
                </div>
              </label>

              <div className="block text-xs font-semibold space-y-1">
                <span>Teks Pertanyaan / Narasi</span>
                <MathEditable multiline
                  rows={3}
                  value={editQText}
                  onChange={(__v: string) => setEditQText(__v)}
                  className={input}
                />
              </div>

              <ImageUploader
                value={editQImageUrl}
                onChange={setEditQImageUrl}
                label="Gambar Lampiran Soal"
              />

              {editQKind === "kategori" && (
                <div className="space-y-3 pt-2 border-t">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">
                      Tabel Pernyataan & Kunci Kategori:
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditQStatements((prev) => [...prev, ""]);
                        setEditQCategoryAnswers((prev) => [...prev, 0]);
                      }}
                      className="rounded-lg bg-primary/10 text-primary px-2.5 py-1 text-xs font-bold hover:bg-primary/20 transition"
                    >
                      + Tambah Baris
                    </button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Tuliskan pernyataan pada setiap baris dan pilih kunci jawaban kategori yang benar (Benar atau Salah).
                  </p>

                  <div className="space-y-2">
                    {editQStatements.map((stmt, sIdx) => {
                      const curAns = editQCategoryAnswers[sIdx] ?? 0;
                      return (
                        <div key={sIdx} className="rounded-xl border border-border p-3 space-y-2 bg-muted/20">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-xs text-foreground">
                              Pernyataan {sIdx + 1}
                            </span>
                            <div className="flex items-center gap-2">
                              {/* Pilihan Kunci Kategori */}
                              <div className="flex items-center gap-1">
                                {editQCategories.map((cat, cIdx) => {
                                  const isSelected = curAns === cIdx;
                                  return (
                                    <button
                                      key={cIdx}
                                      type="button"
                                      onClick={() => {
                                        const updated = [...editQCategoryAnswers];
                                        updated[sIdx] = cIdx;
                                        setEditQCategoryAnswers(updated);
                                      }}
                                      className={`rounded-lg px-2.5 py-1 text-xs font-bold border transition ${
                                        isSelected
                                          ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                                          : "border-border bg-card text-foreground hover:border-primary/50"
                                      }`}
                                    >
                                      {cat} {isSelected && "✓"}
                                    </button>
                                  );
                                })}
                              </div>

                              {editQStatements.length > 2 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditQStatements((prev) => prev.filter((_, i) => i !== sIdx));
                                    setEditQCategoryAnswers((prev) => prev.filter((_, i) => i !== sIdx));
                                  }}
                                  className="text-destructive hover:bg-destructive/10 rounded-md p-1 text-xs font-bold"
                                  title="Hapus baris ini"
                                >
                                  ✕
                                </button>
                              )}
                            </div>
                          </div>

                          <MathEditable multiline
                            rows={2}
                            value={stmt}
                            onChange={(__v: string) => {
                              const updated = [...editQStatements];
                              updated[sIdx] = __v;
                              setEditQStatements(updated);
                            }}
                            placeholder={`Tuliskan pernyataan ${sIdx + 1} di sini...`}
                            className={input}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {(editQKind === "pg" || editQKind === "mc") && (
                <div className="space-y-2 pt-1 border-t">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold block">
                      {editQKind === "mc"
                        ? "Pilih satu atau lebih kotak centang (checkbox) untuk kunci jawaban benar:"
                        : "Pilihan Jawaban, Kunci & Gambar Opsi:"}
                    </span>
                    {editQKind === "mc" && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditQOpts((prev) => [...prev, ""]);
                          setEditQOptionImages((prev) => [...prev, null]);
                        }}
                        className="rounded-lg bg-primary/10 text-primary px-2.5 py-1 text-xs font-bold hover:bg-primary/20 transition shrink-0"
                      >
                        + Tambah Opsi
                      </button>
                    )}
                  </div>
                  {editQOpts.map((_, idx) => {
                    const label = String.fromCharCode(65 + idx);
                    const isChecked = editQKind === "pg" ? editQAnswer === idx : editQAnswers.includes(idx);
                    const toggleAnswer = () => {
                      if (editQKind === "pg") {
                        setEditQAnswer(idx);
                      } else {
                        setEditQAnswers((prev) =>
                          prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx].sort((a, b) => a - b)
                        );
                      }
                    };

                    const removeOption = () => {
                      setEditQOpts((prev) => prev.filter((_, i) => i !== idx));
                      setEditQOptionImages((prev) => prev.filter((_, i) => i !== idx));
                      setEditQAnswers((prev) =>
                        prev.filter((i) => i !== idx).map((i) => (i > idx ? i - 1 : i))
                      );
                    };

                    return (
                      <div key={idx} className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={toggleAnswer}
                          className={`h-7 w-7 shrink-0 transition flex items-center justify-center font-bold text-xs ${editQKind === "mc"
                            ? `rounded-lg border-2 ${isChecked
                              ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                              : "border-muted-foreground/40 bg-card hover:border-primary"
                            }`
                            : `rounded-full border-2 ${isChecked
                              ? "border-primary bg-primary text-primary-foreground shadow-sm"
                              : "border-border bg-card hover:border-primary"
                            }`
                            }`}
                          title={`Pilih sebagai kunci jawaban benar (${label})`}
                        >
                          {editQKind === "mc" ? (isChecked ? "✓" : "") : label}
                        </button>
                        <MathEditable
                          value={editQOpts[idx] || ""}
                          onChange={(__v: string) => {
                            const updated = [...editQOpts];
                            updated[idx] = __v;
                            setEditQOpts(updated);
                          }}
                          placeholder={editQKind === "mc" ? `Pilihan jawaban ${idx + 1}` : `Pilihan ${label}`}
                          className={input}
                        />
                        <ImageUploader
                          compact
                          value={editQOptionImages[idx] ?? null}
                          onChange={(url) => {
                            const updated = [...editQOptionImages];
                            updated[idx] = url;
                            setEditQOptionImages(updated);
                          }}
                          label={editQKind === "mc" ? `Gambar Opsi ${idx + 1}` : `Gambar Opsi ${label}`}
                        />
                        {editQKind === "mc" && editQOpts.length > 2 && (
                          <button
                            type="button"
                            onClick={removeOption}
                            title={`Hapus opsi ${idx + 1}`}
                            className="text-destructive hover:bg-destructive/10 rounded-lg p-1 text-xs font-bold transition shrink-0"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    );
                  })}
                  <p className="text-[11px] text-muted-foreground">
                    * {editQKind === "mc" ? "Centang kotak di kiri semua pilihan yang benar." : "Klik radio button di sebelah kiri opsi kunci jawaban benar."}
                  </p>
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingQuestion(null)}
                  className="w-1/2 rounded-xl border border-input py-2 text-xs font-bold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={updatingQuestion}
                  className="w-1/2 rounded-xl bg-primary text-primary-foreground py-2 text-xs font-bold"
                >
                  {updatingQuestion ? "Menyimpan…" : "Simpan Perubahan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Duplikat Soal ke Kelas Lain (Admin) */}
      {showDuplicateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border-2 border-border bg-card p-6 shadow-pop space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="text-lg font-bold">Duplikat Soal ke Kelas Lain</h3>
                <p className="text-xs text-muted-foreground">
                  Salin bank soal dari satu kelas ke kelas lain tanpa upload ulang.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDuplicateModal(false)}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Tutup
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 rounded-2xl border border-border bg-muted/40 p-3 text-xs">
              <label className="block font-bold">
                Kelas Sumber
                <select
                  value={dupSourceClassId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setDupSourceClassId(nextId);
                    setDuplicateTargetClassIds((prev) => prev.filter((id) => id !== nextId));
                  }}
                  className="mt-1 w-full rounded-xl border border-input bg-background px-2.5 py-1.5 text-xs font-semibold outline-none"
                >
                  {classes.map((c: any) => (
                    <option key={c.id} value={c.id}>
                      Kelas {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block font-bold">
                Mapel Sumber
                <select
                  value={dupSourceSubjectId}
                  onChange={(e) => setDupSourceSubjectId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-input bg-background px-2.5 py-1.5 text-xs font-semibold outline-none"
                >
                  {subjects.map((s: any) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>

              {filterQuestionKind !== "all" && (
                <div className="col-span-2 text-[11px] text-muted-foreground">
                  Filter jenis soal aktif: <b>{filterQuestionKind.toUpperCase()}</b> (hanya jenis ini yang disalin).
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground">Pilih Kelas Tujuan:</span>
                <button
                  type="button"
                  onClick={() => {
                    const others = classes.filter((c: any) => c.id !== dupSourceClassId).map((c: any) => c.id);
                    setDuplicateTargetClassIds(
                      duplicateTargetClassIds.length === others.length ? [] : others
                    );
                  }}
                  className="text-[11px] font-bold text-primary hover:underline"
                >
                  {duplicateTargetClassIds.length === classes.filter((c: any) => c.id !== dupSourceClassId).length
                    ? "Batal Pilih Semua"
                    : "Pilih Semua Kelas"}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
                {classes
                  .filter((c: any) => c.id !== dupSourceClassId)
                  .map((c: any) => {
                    const checked = duplicateTargetClassIds.includes(c.id);
                    return (
                      <label
                        key={c.id}
                        className={`flex items-center gap-2 rounded-xl border-2 px-3 py-2 text-xs font-semibold cursor-pointer transition ${
                          checked
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border bg-background hover:border-primary/50"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setDuplicateTargetClassIds((prev) =>
                              prev.includes(c.id)
                                ? prev.filter((id) => id !== c.id)
                                : [...prev, c.id]
                            )
                          }
                          className="accent-primary"
                        />
                        <span>Kelas {c.name}</span>
                      </label>
                    );
                  })}
              </div>
            </div>

            <label className="flex items-start gap-2 rounded-xl border border-border bg-muted/30 p-3 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={duplicateSkipExisting}
                onChange={(e) => setDuplicateSkipExisting(e.target.checked)}
                className="mt-0.5 accent-primary"
              />
              <span>
                <b>Lewati soal yang sudah ada</b> di kelas tujuan (mencegah soal ganda bila sebagian soal sudah pernah disalin sebelumnya).
              </span>
            </label>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowDuplicateModal(false)}
                disabled={duplicatingQuestions}
                className="w-1/2 rounded-xl border border-input py-2.5 text-xs font-bold hover:bg-muted transition"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDuplicateAdminQuestions}
                disabled={duplicatingQuestions || duplicateTargetClassIds.length === 0}
                className="w-1/2 rounded-xl bg-primary text-primary-foreground py-2.5 text-xs font-bold hover:opacity-95 disabled:opacity-50 transition"
              >
                {duplicatingQuestions ? "Menyalin…" : "Duplikat Sekarang"}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
