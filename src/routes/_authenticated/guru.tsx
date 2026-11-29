import { createFileRoute, Link, useNavigate, redirect } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useMemo, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { WordImport } from "@/components/WordImport";
import { ImageUploader } from "@/components/ImageUploader";
import { showSuccess, showError, showWarning, showDeleteConfirm } from "@/lib/swal";
import { formatIdDate, formatIdTimeRange } from "@/lib/date-format";
import { sortQuestionsByKind } from "@/lib/exam";
import { MathRenderer } from "@/components/MathRenderer";
import { MathEditable } from "@/components/MathEditable";
import { AppLoader } from "@/components/AppLoader";

export const Route = createFileRoute("/_authenticated/guru")({
  beforeLoad: async ({ context }: any) => {
    // Hanya akun dengan peran guru (role === "guru") yang boleh mengakses portal guru
    if (context.role !== "guru") {
      if (context.role === "admin") {
        throw redirect({ to: "/admin" });
      }
      if (context.role === "pegawai" || Boolean(context.profile?.is_proctor)) {
        throw redirect({ to: "/pengawas" });
      }
      throw redirect({ to: "/auth" });
    }
  },
  head: () => ({
    meta: [
      { title: "Kelola Soal — Portal Guru" },
      { name: "description", content: "Guru kelas mengunggah dan mengelola soal ujian untuk semua mata pelajaran." },
    ],
  }),
  component: GuruPage,
});

const input = "mt-1 w-full rounded-xl border-2 border-input bg-background px-4 py-3 outline-none focus:border-ring";
const chip = (on: boolean) =>
  `rounded-xl border-2 px-3 py-2 text-sm font-semibold transition ${on ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-card hover:border-primary"
  }`;

function GuruPage() {
  const { user, profile } = Route.useRouteContext() as { user: any; profile: any };
  const qc = useQueryClient();
  const navigate = useNavigate();

  // Query profil guru secara live untuk update instan jika ada perubahan role/pengawas
  const { data: liveProfile = profile } = useQuery({
    queryKey: ["current-guru-profile", user?.id],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("*").eq("id", user?.id).maybeSingle();
      return data || profile;
    },
    initialData: profile,
    refetchInterval: 30000,
  });

  // Query status penugasan pengawas langsung dari tabel exam_proctors
  const { data: proctorAssignments = [] } = useQuery({
    queryKey: ["current-guru-proctors", user?.id],
    queryFn: async () => {
      const { data } = await supabase.from("exam_proctors").select("schedule_id").eq("proctor_id", user?.id);
      return data || [];
    },
    refetchInterval: 30000,
  });

  const isProctorActive = Boolean(liveProfile?.is_proctor || proctorAssignments.length > 0);

  // Sinkronisasi realtime instan untuk guru (perubahan profil, penugasan pengawas, dan kelas)
  useEffect(() => {
    if (!user?.id) return;
    const channel = supabase
      .channel(`guru-sync-${user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "profiles", filter: `id=eq.${user.id}` },
        () => {
          qc.invalidateQueries({ queryKey: ["current-guru-profile", user.id] });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "exam_proctors", filter: `proctor_id=eq.${user.id}` },
        () => {
          qc.invalidateQueries({ queryKey: ["current-guru-proctors", user.id] });
          qc.invalidateQueries({ queryKey: ["current-guru-profile", user.id] });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "teacher_classes", filter: `teacher_id=eq.${user.id}` },
        () => {
          qc.invalidateQueries({ queryKey: ["guru-teacher-classes", user.id] });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "teacher_subjects", filter: `teacher_id=eq.${user.id}` },
        () => {
          qc.invalidateQueries({ queryKey: ["guru-teacher-subjects", user.id] });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "teacher_assignments", filter: `teacher_id=eq.${user.id}` },
        () => {
          qc.invalidateQueries({ queryKey: ["guru-teacher-assignments", user.id] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, qc]);

  // 1. Ambil daftar kelas yang diampu oleh guru ini
  const { data: allClasses = [] } = useQuery<any[]>({
    queryKey: ["classes"],
    queryFn: async () => {
      const { data, error } = await supabase.from("classes").select("*").order("grade").order("section");
      if (error) throw error;
      return data || [];
    },
  });

  // Query kelas yang diampu guru (berlaku untuk guru kelas maupun guru bidang)
  const { data: subjectTeacherClassRows = [] } = useQuery<any[]>({
    queryKey: ["guru-teacher-classes", user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("teacher_classes")
        .select("class_id")
        .eq("teacher_id", user?.id);
      if (error) {
        console.warn("Gagal load teacher_classes:", error);
        return [];
      }
      return data || [];
    },
  });

  // Query mata pelajaran yang diampu guru
  const { data: teacherSubjectRows = [] } = useQuery<any[]>({
    queryKey: ["guru-teacher-subjects", user?.id],
    queryFn: async () => {
      const { data, error } = await (supabase.from("teacher_subjects") as any)
        .select("subject_id")
        .eq("teacher_id", user?.id);
      if (error) {
        console.warn("Gagal load teacher_subjects:", error);
        return [];
      }
      return data || [];
    },
  });

  // Query penugasan ketat (class_id, subject_id) untuk guru ini
  const { data: teacherAssignments = [] } = useQuery<any[]>({
    queryKey: ["guru-teacher-assignments", user?.id],
    queryFn: async () => {
      const { data, error } = await (supabase.from("teacher_assignments") as any)
        .select("class_id, subject_id")
        .eq("teacher_id", user?.id);
      if (error) {
        console.warn("Gagal load teacher_assignments:", error);
        return [];
      }
      return data || [];
    },
  });

  // Tentukan kelas & mapel yang diampu guru dari teacher_assignments (default kosong jika belum dipetakan)
  const isSubjectTeacher = profile?.teacher_type === "bidang";
  const assignedClasses = useMemo(() => {
    const allowedIds = new Set<string>(teacherAssignments.map((r: any) => r.class_id));
    if (allowedIds.size > 0) {
      return allClasses.filter((c: any) => allowedIds.has(c.id));
    }
    return [];
  }, [allClasses, teacherAssignments]);

  const classes = assignedClasses;

  // 2. Ambil daftar semua mata pelajaran
  const { data: allSubjects = [] } = useQuery<any[]>({
    queryKey: ["subjects"],
    queryFn: async () => {
      const { data, error } = await supabase.from("subjects").select("*").order("sort_order");
      if (error) throw error;
      return data || [];
    },
  });

  const allAssignedSubjects = useMemo(() => {
    const allowedIds = new Set<string>(teacherAssignments.map((r: any) => r.subject_id));
    if (allowedIds.size > 0) {
      return allSubjects.filter((s: any) => allowedIds.has(s.id));
    }
    return [];
  }, [allSubjects, teacherAssignments]);

  // State Pilihan Kelas & Mapel (selalu dijaga agar membentuk pasangan valid di teacher_assignments)
  const [selectedClassId, setSelectedClassId] = useState<string>("");
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("");

  const activeClass = useMemo(
    () => classes.find((c: any) => c.id === selectedClassId) || classes[0] || null,
    [classes, selectedClassId]
  );

  // Mapel yang tersedia untuk activeClass berdasarkan teacher_assignments
  const subjects = useMemo(() => {
    if (!activeClass || teacherAssignments.length === 0) return [];
    const allowedSubjectIds = new Set<string>(
      teacherAssignments
        .filter((r: any) => r.class_id === (activeClass as any).id)
        .map((r: any) => r.subject_id)
    );
    return allSubjects.filter((s: any) => allowedSubjectIds.has(s.id));
  }, [allSubjects, teacherAssignments, activeClass]);

  const activeSubject = useMemo(
    () => subjects.find((s: any) => s.id === selectedSubjectId) || subjects[0] || null,
    [subjects, selectedSubjectId]
  );

  // Kelas yang dipetakan untuk activeSubject berdasarkan teacher_assignments
  const classesForActiveSubject = useMemo(() => {
    if (!activeSubject || teacherAssignments.length === 0) return [];
    const allowedClassIds = new Set<string>(
      teacherAssignments
        .filter((r: any) => r.subject_id === (activeSubject as any).id)
        .map((r: any) => r.class_id)
    );
    return classes.filter((c: any) => allowedClassIds.has(c.id));
  }, [classes, teacherAssignments, activeSubject]);

  // Kelas lain yang diampu guru (pada mapel berbeda) agar tetap bisa berpindah tanpa deadlock
  const otherAssignedClasses = useMemo(() => {
    const activeIds = new Set(classesForActiveSubject.map((c: any) => c.id));
    return classes.filter((c: any) => !activeIds.has(c.id));
  }, [classes, classesForActiveSubject]);

  // Mapel lain yang diampu guru (pada kelas berbeda) agar tetap bisa berpindah tanpa deadlock
  const otherAssignedSubjects = useMemo(() => {
    const activeIds = new Set(subjects.map((s: any) => s.id));
    return allAssignedSubjects.filter((s: any) => !activeIds.has(s.id));
  }, [allAssignedSubjects, subjects]);

  const handleSelectClass = (nextClassId: string) => {
    setSelectedClassId(nextClassId);
    setExtraClassIds((prev) => prev.filter((id) => id !== nextClassId));
    const currentSubId = (activeSubject as any)?.id || selectedSubjectId;
    const validSubIds = teacherAssignments
      .filter((r: any) => r.class_id === nextClassId)
      .map((r: any) => r.subject_id);
    if (!validSubIds.includes(currentSubId)) {
      const firstSub = allSubjects.find((s: any) => validSubIds.includes(s.id));
      setSelectedSubjectId(firstSub ? firstSub.id : "");
    }
  };

  const handleSelectSubject = (nextSubjectId: string) => {
    setSelectedSubjectId(nextSubjectId);
    const currentClsId = (activeClass as any)?.id || selectedClassId;
    const validClassIds = teacherAssignments
      .filter((r: any) => r.subject_id === nextSubjectId)
      .map((r: any) => r.class_id);
    if (!validClassIds.includes(currentClsId)) {
      const firstCls = classes.find((c: any) => validClassIds.includes(c.id));
      if (firstCls) {
        setSelectedClassId(firstCls.id);
        setExtraClassIds((prev) => prev.filter((id) => id !== firstCls.id));
      }
    }
  };

  // Kelas lain yang boleh menerima salinan soal HANYA kelas yang juga diampu untuk activeSubject!
  const copyableClasses = useMemo(() => {
    if (!activeClass || !activeSubject) return [];
    return classesForActiveSubject.filter((c: any) => c.id !== (activeClass as any).id);
  }, [classesForActiveSubject, activeClass, activeSubject]);

  // 3. Ambil jadwal ujian yang dibuat admin untuk kelas-kelas yang diampu guru ini (sebagai informasi tambahan)
  const assignedClassIds = useMemo(() => classes.map((c: any) => c.id), [classes]);
  const { data: teacherSchedules = [], isLoading: loadingSchedules } = useQuery<any[]>({
    queryKey: ["guru-exam-schedules", assignedClassIds],
    enabled: assignedClassIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("exam_schedules")
        .select(`
          id, class_id, subject_id, starts_at, ends_at, duration_minutes, room, access_token,
          classes (id, name, grade),
          subjects (id, name)
        `)
        .in("class_id", assignedClassIds)
        .order("starts_at", { ascending: true });
      if (error) {
        console.warn("Gagal memuat jadwal ujian:", error);
        return [];
      }
      return data || [];
    },
    refetchInterval: 30000,
  });

  // Cek apakah ada jadwal ujian yang cocok dengan kelas & mapel yang sedang dipilih
  const matchedSchedule = useMemo(() => {
    if (!activeClass || !activeSubject) return null;
    const list = (teacherSchedules as any[]).filter(
      (s: any) => s.class_id === (activeClass as any).id && s.subject_id === (activeSubject as any).id
    );
    if (list.length === 0) return null;
    const now = Date.now();
    const upcoming = list
      .filter((s: any) => new Date(s.ends_at).getTime() >= now)
      .sort((a: any, b: any) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());
    if (upcoming.length > 0) return upcoming[0];
    return [...list].sort((a: any, b: any) => new Date(b.ends_at).getTime() - new Date(a.ends_at).getTime())[0];
  }, [teacherSchedules, activeClass, activeSubject]);

  // Pengaturan Global Aplikasi
  const { data: appSettings = {} } = useQuery({
    queryKey: ["app_settings"],
    queryFn: async () => {
      const { data, error } = await supabase.from("app_settings").select("*");
      if (error) {
        console.warn("app_settings query error:", error);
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

  // Form State Tambah Manual
  const [kind, setKind] = useState<"pg" | "esai" | "mc" | "kategori">("pg");
  const [qText, setQText] = useState("");
  const [extraClassIds, setExtraClassIds] = useState<string[]>([]);
  const [showCopyClasses, setShowCopyClasses] = useState(false);

  // Pastikan extraClassIds selalu hanya berisi kelas yang memang valid untuk activeSubject
  useEffect(() => {
    const validIds = new Set(copyableClasses.map((c: any) => c.id));
    setExtraClassIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [copyableClasses]);
  const [opts, setOpts] = useState(["", "", "", ""]);
  const [answer, setAnswer] = useState(0);
  const [answers, setAnswers] = useState<number[]>([0]);
  const [qCategories, setQCategories] = useState<string[]>(["Benar", "Salah"]);
  const [qStatements, setQStatements] = useState<string[]>([
    "Gaya dapat mengubah bentuk benda.",
    "Gaya dapat mengubah arah gerak benda.",
    "Gaya tidak dapat membuat benda diam menjadi bergerak."
  ]);
  const [qCategoryAnswers, setQCategoryAnswers] = useState<number[]>([0, 0, 1]);
  const [qImageUrl, setQImageUrl] = useState<string | null>(null);
  const [qOptionImages, setQOptionImages] = useState<(string | null)[]>([null, null, null, null]);
  const [saving, setSaving] = useState(false);

  // Filter & Search Soal
  const [filterKind, setFilterKind] = useState<"all" | "pg" | "esai" | "mc" | "kategori">("all");
  const [searchQuestion, setSearchQuestion] = useState("");

  useEffect(() => {
    if (!essayEnabled && filterKind === "esai") {
      setFilterKind("all");
    }
  }, [essayEnabled, filterKind]);

  // Duplikat Soal yang Sudah Ada ke Kelas Lain
  const [showDuplicateModal, setShowDuplicateModal] = useState(false);
  const [duplicateTargetClassIds, setDuplicateTargetClassIds] = useState<string[]>([]);
  const [duplicateSkipExisting, setDuplicateSkipExisting] = useState(true);
  const [duplicatingQuestions, setDuplicatingQuestions] = useState(false);
  const [deletingAllQuestions, setDeletingAllQuestions] = useState(false);

  // Edit Soal State
  const [editingQuestion, setEditingQuestion] = useState<any | null>(null);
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

  // 3. Query Soal sesuai kelas dan mapel terpilih
  const queryKey = ["questions", (activeClass as any)?.id, (activeSubject as any)?.id];
  const { data: questionList = [], isLoading } = useQuery<any[]>({
    queryKey,
    enabled: !!(activeClass as any)?.id && !!(activeSubject as any)?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("questions")
        .select("*")
        .eq("class_id", (activeClass as any)!.id)
        .eq("subject_id", (activeSubject as any)!.id)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data || [];
    },
  });

  const filteredQuestions = useMemo(() => {
    const list = questionList.filter((it: any) => {
      const matchKind = filterKind === "all" || it.kind === filterKind;
      const s = searchQuestion.trim().toLowerCase();
      const matchSearch = !s || it.question?.toLowerCase().includes(s);
      return matchKind && matchSearch;
    });
    return sortQuestionsByKind(list);
  }, [questionList, filterKind, searchQuestion]);

  const isAddingQuestionRef = useRef(false);

  // Simpan Soal Manual (Create)
  const handleAddQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isAddingQuestionRef.current || saving) return;
    if (!activeClass || !activeSubject) return;

    if (!qText.trim()) {
      showWarning("Pertanyaan Kosong", "Tuliskan pertanyaan soal.");
      return;
    }
    if ((kind === "pg" || kind === "mc") && opts.some((o) => !o.trim())) {
      showWarning("Opsi Belum Lengkap", "Lengkapi semua 4 opsi pilihan jawaban.");
      return;
    }
    if (kind === "mc" && answers.length === 0) {
      showWarning("Kunci Jawaban Kosong", "Pilih minimal satu kunci jawaban yang benar untuk Multiple Choice.");
      return;
    }
    if (kind === "kategori") {
      if (qStatements.some((s) => !s.trim())) {
        showWarning("Pernyataan Belum Lengkap", "Harap isi semua teks baris pernyataan.");
        return;
      }
      if (qStatements.length < 2) {
        showWarning("Pernyataan Kurang", "Minimal masukkan 2 pernyataan untuk soal kategori.");
        return;
      }
    }

    isAddingQuestionRef.current = true;
    setSaving(true);
    const activeClassId = (activeClass as any).id;
    const activeSubjectId = (activeSubject as any).id;

    const insertPayload: any =
      kind === "pg"
        ? {
          class_id: activeClassId,
          subject_id: activeSubjectId,
          kind: "pg" as const,
          question: qText.trim(),
          options: opts.map((o) => o.trim()),
          answer,
          answers: null,
          created_by: user?.id,
        }
        : kind === "mc"
          ? {
            class_id: activeClassId,
            subject_id: activeSubjectId,
            kind: "mc" as const,
            question: qText.trim(),
            options: opts.map((o) => o.trim()),
            answer: null,
            answers: [...answers].sort((a, b) => a - b),
            created_by: user?.id,
          }
          : kind === "kategori"
            ? {
              class_id: activeClassId,
              subject_id: activeSubjectId,
              kind: "kategori" as const,
              question: qText.trim(),
              options: qStatements.map((s) => s.trim()),
              categories: qCategories,
              answers: qStatements.map((_, i) => (qCategoryAnswers[i] ?? 0)),
              answer: null,
              created_by: user?.id,
            }
            : {
              class_id: activeClassId,
              subject_id: activeSubjectId,
              kind: "esai" as const,
              question: qText.trim(),
              options: null,
              answer: null,
              answers: null,
              created_by: user?.id,
            };

    if (qImageUrl) {
      insertPayload.image_url = qImageUrl;
    }
    if ((kind === "pg" || kind === "mc") && qOptionImages.some(Boolean)) {
      insertPayload.option_images = qOptionImages;
    }

    const targetClassIds = Array.from(new Set([activeClassId, ...extraClassIds].filter(Boolean)));
    const rowsToInsert = targetClassIds.map((cid) => ({ ...insertPayload, class_id: cid }));
    let error: any = null;
    try {
      const res = await (supabase.from("questions") as any).insert(rowsToInsert);
      error = res.error;
    } finally {
      isAddingQuestionRef.current = false;
      setSaving(false);
    }

    if (error) {
      console.error(error);
      const isColumnErr =
        error.message.includes("image_url") ||
        error.message.includes("option_images") ||
        error.message.includes("categories") ||
        error.message.includes("schema cache") ||
        (error.message.includes("column") && error.message.includes("does not exist"));

      if (isColumnErr) {
        showError(
          "Perlu Migrasi Database",
          "Kolom database belum diperbarui. Pastikan skrip migrasi soal kategori sudah dijalankan."
        );
      } else {
        showError("Gagal Menyimpan Soal", error.message || "Pastikan Anda memiliki hak akses.");
      }
      return;
    }

    showSuccess("Soal Ditambahkan", "Soal baru berhasil disimpan ke bank soal!");
    setQText("");
    setOpts(["", "", "", ""]);
    setAnswer(0);
    setAnswers([0]);
    setQStatements(["", "", ""]);
    setQCategoryAnswers([0, 0, 0]);
    setQImageUrl(null);
    setQOptionImages([null, null, null, null]);
    qc.invalidateQueries({ queryKey });
  };

  // Buka Modal Edit Soal
  const openEditModal = (q: any) => {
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

  // Simpan Perubahan Soal (Update)
  const handleUpdateQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingQuestion) return;

    if (!editQText.trim()) {
      showWarning("Pertanyaan Kosong", "Tuliskan pertanyaan soal.");
      return;
    }
    if ((editQKind === "pg" || editQKind === "mc") && editQOpts.some((o) => !o.trim())) {
      showWarning("Opsi Belum Lengkap", "Lengkapi semua opsi pilihan jawaban.");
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
          kind: "pg" as const,
          question: editQText.trim(),
          options: editQOpts.map((o) => o.trim()),
          categories: null,
          answer: editQAnswer,
          answers: null,
        }
        : editQKind === "mc"
          ? {
            kind: "mc" as const,
            question: editQText.trim(),
            options: editQOpts.map((o) => o.trim()),
            categories: null,
            answer: null,
            answers: [...editQAnswers].sort((a, b) => a - b),
          }
          : editQKind === "kategori"
            ? {
              kind: "kategori" as const,
              question: editQText.trim(),
              options: editQStatements.map((s) => s.trim()),
              categories: editQCategories,
              answers: editQStatements.map((_, i) => (editQCategoryAnswers[i] ?? 0)),
              answer: null,
            }
            : {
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
        error.message.includes("schema cache") ||
        (error.message.includes("column") && error.message.includes("does not exist"));

      if (isColumnErr) {
        showError(
          "Perlu Migrasi Database",
          "Kolom gambar belum ada di database Supabase Anda. Silakan jalankan 'npm run db:migrate' di terminal server."
        );
      } else {
        showError("Gagal Memperbarui Soal", error.message);
      }
    } else {
      showSuccess("Soal Diperbarui", "Perubahan soal ujian berhasil disimpan!");
      setEditingQuestion(null);
      qc.invalidateQueries({ queryKey });
    }
  };

  // Hapus Soal (Delete)
  const handleRemove = async (id: string) => {
    const confirmed = await showDeleteConfirm("soal ujian ini");
    if (!confirmed) return;
    const { error } = await supabase.from("questions").delete().eq("id", id);
    if (error) {
      showError("Gagal Menghapus Soal", error.message);
    } else {
      showSuccess("Soal Dihapus", "Soal berhasil dihapus dari bank soal.");
      qc.invalidateQueries({ queryKey });
    }
  };

  // Hapus Semua Soal berdasarkan Kelas, Mapel, dan Jenis Soal yang dipilih
  const handleRemoveAllQuestions = async () => {
    if (!activeClass || !activeSubject) return;
    const targetQuestions =
      filterKind === "all"
        ? questionList
        : questionList.filter((q: any) => q.kind === filterKind);
    if (targetQuestions.length === 0) return;

    const kindLabelMap: Record<string, string> = {
      all: "",
      pg: "Pilihan Ganda ",
      mc: "Pilihan Ganda Kompleks ",
      kategori: "Kategori (Benar/Salah) ",
      esai: "Esai ",
    };
    const kindLabel = kindLabelMap[filterKind] ?? "";

    const confirmed = await showDeleteConfirm(
      `SEMUA, ${targetQuestions.length} soal ${kindLabel}mata pelajaran ${(activeSubject as any).name} untuk Kelas ${(activeClass as any).name}`
    );
    if (!confirmed) return;

    setDeletingAllQuestions(true);
    try {
      let delQuery = supabase
        .from("questions")
        .delete()
        .eq("class_id", (activeClass as any).id)
        .eq("subject_id", (activeSubject as any).id);
      if (filterKind !== "all") {
        delQuery = delQuery.eq("kind", filterKind);
      }
      const { error } = await delQuery;
      if (error) {
        showError("Gagal Menghapus Soal", error.message);
      } else {
        showSuccess(
          "Soal Berhasil Dihapus",
          `${targetQuestions.length} soal ${kindLabel}${(activeSubject as any).name} untuk Kelas ${(activeClass as any).name} berhasil dihapus.`
        );
        qc.invalidateQueries({ queryKey: ["questions"] });
      }
    } finally {
      setDeletingAllQuestions(false);
    }
  };

  // Duplikat soal yang sedang tampil (sesuai kelas, mapel, dan filter) ke kelas lain yang diampu
  const handleDuplicateQuestions = async () => {
    if (!activeClass || !activeSubject || filteredQuestions.length === 0) return;
    const allowedIds = new Set(copyableClasses.map((c: any) => c.id));
    const targetIds = duplicateTargetClassIds.filter((id) => allowedIds.has(id));
    if (targetIds.length === 0) {
      showWarning("Pilih Kelas Tujuan", "Pilih minimal satu kelas tujuan untuk menduplikat soal.");
      return;
    }

    setDuplicatingQuestions(true);
    try {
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
          .eq("subject_id", (activeSubject as any).id);
        for (const r of existingRows || []) {
          existingKeys.add(buildQuestionSig(r.class_id, r));
        }
      }

      const rowsToInsert: any[] = [];
      let skippedCount = 0;

      for (const targetClassId of targetIds) {
        for (const q of filteredQuestions) {
          const key = buildQuestionSig(targetClassId, q);
          if (duplicateSkipExisting && existingKeys.has(key)) {
            skippedCount++;
            continue;
          }
          rowsToInsert.push({
            class_id: targetClassId,
            subject_id: (activeSubject as any).id,
            kind: q.kind,
            question: q.question,
            options: q.options ?? null,
            categories: q.categories ?? null,
            answer: q.answer ?? null,
            answers: q.answers ?? null,
            image_url: q.image_url ?? null,
            option_images: q.option_images ?? null,
            created_by: user?.id,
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
        .map((id) => copyableClasses.find((c: any) => c.id === id)?.name)
        .filter(Boolean)
        .join(", ");

      qc.invalidateQueries({ queryKey: ["questions"] });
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

  const signOut = async () => {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-6">
      {/* Header Guru */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <span className="inline-block rounded-full bg-primary/10 text-primary px-3 py-1 text-xs font-bold mb-1">
            {isSubjectTeacher ? "PORTAL GURU BIDANG" : "PORTAL GURU KELAS"}
          </span>
          <h1 className="text-2xl md:text-3xl font-bold">Kelola Soal Ujian</h1>
          <p className="text-xs text-muted-foreground">{user?.email}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isProctorActive && (
            <Link
              to="/pengawas"
              className="rounded-xl border-2 border-emerald-600 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 px-3 py-2 text-sm font-semibold hover:bg-emerald-500/20 transition flex items-center gap-1.5"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              Dashboard Pengawas
            </Link>
          )}
          <Link to="/guru/nilai" className="rounded-xl bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 transition">
            Rekap Nilai & Export
          </Link>
          <button onClick={signOut} className="rounded-xl border-2 border-border bg-card px-3 py-2 text-sm font-semibold hover:bg-muted transition">
            Keluar
          </button>
        </div>
      </header>

      {/* Pemilihan Kelas yang Diampu & Mata Pelajaran */}
      <section className="space-y-4 rounded-3xl border-2 border-border bg-card p-5 md:p-6 shadow-pop">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
          <div>
            <h2 className="font-bold text-lg">Pilih Kelas yang Diampu</h2>
            <p className="text-xs text-muted-foreground">
              Pilih kelas dan mata pelajaran untuk membuat dan mengelola soal ujian.
            </p>
          </div>
          {(activeClass as any)?.homeroom_name && (
            <span className="text-xs text-muted-foreground bg-muted/60 px-3 py-1.5 rounded-xl border border-border">
              Wali Kelas {(activeClass as any).name}: <b>{(activeClass as any).homeroom_name}</b>
            </span>
          )}
        </div>

        {/* Pemilih Kelas & Mata Pelajaran yang Ringkas */}
        {classes.length === 0 || subjects.length === 0 ? (
          <div className="space-y-2">
            {classes.length === 0 && (
              <p className="rounded-xl border border-dashed border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                Belum ada kelas yang dipetakan untuk akun Anda. Silakan hubungi administrator.
              </p>
            )}
            {subjects.length === 0 && (
              <p className="rounded-xl border border-dashed border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                Belum ada mata pelajaran yang dipetakan untuk akun Anda. Silakan hubungi administrator.
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-bold text-muted-foreground">
                Kelas Aktif
                <select
                  value={(activeClass as any)?.id || ""}
                  onChange={(e) => handleSelectClass(e.target.value)}
                  className="mt-1 w-full rounded-xl border-2 border-input bg-background px-3 py-2.5 text-sm font-semibold text-foreground outline-none focus:border-ring"
                >
                  {otherAssignedClasses.length > 0 ? (
                    <>
                      <optgroup label={`Kelas untuk ${(activeSubject as any)?.name || "Mapel Aktif"}`}>
                        {classesForActiveSubject.map((c: any) => (
                          <option key={c.id} value={c.id}>
                            Kelas {c.name}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Kelas Lain yang Diampu (Otomatis Ganti Mapel)">
                        {otherAssignedClasses.map((c: any) => {
                          const subNames = teacherAssignments
                            .filter((r: any) => r.class_id === c.id)
                            .map((r: any) => allSubjects.find((s: any) => s.id === r.subject_id)?.name)
                            .filter(Boolean)
                            .join(", ");
                          return (
                            <option key={c.id} value={c.id}>
                              Kelas {c.name}{subNames ? ` (${subNames})` : ""}
                            </option>
                          );
                        })}
                      </optgroup>
                    </>
                  ) : (
                    classesForActiveSubject.map((c: any) => (
                      <option key={c.id} value={c.id}>
                        Kelas {c.name}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label className="block text-xs font-bold text-muted-foreground">
                Mata Pelajaran
                <select
                  value={(activeSubject as any)?.id || ""}
                  onChange={(e) => handleSelectSubject(e.target.value)}
                  className="mt-1 w-full rounded-xl border-2 border-input bg-background px-3 py-2.5 text-sm font-semibold text-foreground outline-none focus:border-ring"
                >
                  {otherAssignedSubjects.length > 0 ? (
                    <>
                      <optgroup label={`Mapel di Kelas ${(activeClass as any)?.name || "-"}`}>
                        {subjects.map((s: any) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Mapel Lain yang Diampu (Otomatis Ganti Kelas)">
                        {otherAssignedSubjects.map((s: any) => {
                          const clsNames = teacherAssignments
                            .filter((r: any) => r.subject_id === s.id)
                            .map((r: any) => classes.find((c: any) => c.id === r.class_id)?.name)
                            .filter(Boolean)
                            .join(", ");
                          return (
                            <option key={s.id} value={s.id}>
                              {s.name}{clsNames ? ` (Kelas ${clsNames})` : ""}
                            </option>
                          );
                        })}
                      </optgroup>
                    </>
                  ) : (
                    subjects.map((s: any) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))
                  )}
                </select>
              </label>
            </div>

            {/* Opsi Ringkas: Salin Soal Baru ke Kelas Lain (Hanya kelas yang juga diampu untuk mapel ini) */}
            {copyableClasses.length > 0 && activeClass && (
              <div className="rounded-2xl border border-border bg-muted/30 px-3.5 py-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs">
                    <span className="font-bold text-foreground">Salin soal baru ke kelas lain:</span>{" "}
                    <span className="text-muted-foreground">
                      {extraClassIds.length === 0
                        ? `Hanya Kelas ${(activeClass as any).name}`
                        : `Kelas ${(activeClass as any).name}, ${extraClassIds
                            .map((id) => copyableClasses.find((c: any) => c.id === id)?.name)
                            .filter(Boolean)
                            .join(", ")}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {extraClassIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setExtraClassIds([])}
                        className="text-xs font-semibold text-muted-foreground hover:underline"
                      >
                        Reset
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowCopyClasses((v) => !v)}
                      className="rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary hover:bg-primary/20 transition"
                    >
                      {showCopyClasses ? "Tutup" : extraClassIds.length > 0 ? "Ubah Kelas" : "+ Pilih Kelas"}
                    </button>
                  </div>
                </div>

                {showCopyClasses && (
                  <div className="pt-2 border-t border-border/60 space-y-2">
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          const others = copyableClasses.map((c: any) => c.id);
                          setExtraClassIds(extraClassIds.length === others.length ? [] : others);
                        }}
                        className="text-[11px] font-bold text-primary hover:underline"
                      >
                        {extraClassIds.length === copyableClasses.length ? "Batal Pilih Semua" : "Pilih Semua Kelas"}
                      </button>
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                      {copyableClasses.map((c: any) => {
                        const checked = extraClassIds.includes(c.id);
                        return (
                          <label
                            key={c.id}
                            className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-semibold cursor-pointer transition ${
                              checked
                                ? "border-primary bg-primary/10 text-primary"
                                : "border-border bg-card hover:bg-muted"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setExtraClassIds((prev) =>
                                  e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)
                                )
                              }
                              className="h-3.5 w-3.5 rounded accent-primary"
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
        )}

        {/* Status Keterhubungan Jadwal Ujian */}
        <div className={`mt-2 rounded-xl border p-3 text-xs flex flex-wrap items-center justify-between gap-2 ${matchedSchedule && new Date((matchedSchedule as any).ends_at).getTime() < Date.now() ? "border-2 border-red-500/70 bg-muted/70" : "bg-muted/40 border-border"}`}>
          <div>
            Sedang Mengelola: <b>{(activeSubject as any)?.name || "-"}</b> · <b>Kelas {(activeClass as any)?.name || "-"}</b>
          </div>
          <div>
            {matchedSchedule ? (
              new Date((matchedSchedule as any).ends_at).getTime() < Date.now() ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-red-600 dark:text-red-400 rounded-lg border-2 border-red-500/60 bg-red-500/10 px-2 py-1">
                  <span className="h-2 w-2 rounded-full bg-red-500" />
                  Sesi Selesai: {formatIdTimeRange((matchedSchedule as any).starts_at, (matchedSchedule as any).ends_at)} (Ruang: {(matchedSchedule as any).room || "-"})
                </span>
              ) : (
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                Jadwal Ujian: {formatIdTimeRange((matchedSchedule as any).starts_at, (matchedSchedule as any).ends_at)} (Ruang: {(matchedSchedule as any).room || "-"})
              </span>
              )
            ) : (
              <span className="text-muted-foreground">
                Belum ada jadwal ujian untuk kelas ini (soal tetap tersimpan di bank soal).
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Komponen Unggah Soal Word (AI Extraction) */}
      {activeClass && activeSubject && (
        <WordImport
          classId={(activeClass as any).id}
          className={(activeClass as any).name}
          subjectId={(activeSubject as any).id}
          subjectName={(activeSubject as any).name}
          availableClasses={classesForActiveSubject.map((c: any) => ({ id: c.id, name: c.name }))}
          externalTargetClassIds={Array.from(new Set([(activeClass as any).id, ...extraClassIds]))}
          essayEnabled={essayEnabled}
          onSaved={() => qc.invalidateQueries({ queryKey })}
        />
      )}

      {/* Form Tambah Soal Manual (Create) */}
      {activeClass && activeSubject && (
        <form onSubmit={handleAddQuestion} className="space-y-4 rounded-3xl border-2 border-border bg-card p-5 shadow-pop">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold">
              Tambah Soal Manual · {(activeSubject as any).name}
            </h2>
            <span className="rounded-xl bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground">
              Target: Kelas{" "}
              {Array.from(new Set([(activeClass as any).id, ...extraClassIds]))
                .map((id) => classes.find((c: any) => c.id === id)?.name)
                .filter(Boolean)
                .join(", ")}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setKind("pg");
                if (opts.length < 4) {
                  setOpts([...opts, ...Array(4 - opts.length).fill("")]);
                  setQOptionImages([...qOptionImages, ...Array(4 - qOptionImages.length).fill(null)]);
                }
              }}
              className={chip(kind === "pg")}
            >
              Pilihan Ganda
            </button>
            <button
              type="button"
              onClick={() => {
                setKind("mc");
                if (opts.length !== 3) {
                  setOpts(opts.length > 3 ? opts.slice(0, 3) : [...opts, ...Array(3 - opts.length).fill("")]);
                  setQOptionImages(qOptionImages.length > 3 ? qOptionImages.slice(0, 3) : [...qOptionImages, ...Array(3 - qOptionImages.length).fill(null)]);
                }
              }}
              className={chip(kind === "mc")}
            >
              Pilihan Ganda Kompleks
            </button>
            <button type="button" onClick={() => setKind("kategori")} className={chip(kind === "kategori")}>
              Kategori (Benar/Salah)
            </button>
            {essayEnabled && (
              <button type="button" onClick={() => setKind("esai")} className={chip(kind === "esai")}>
                Esai / Uraian
              </button>
            )}
          </div>

          <div className="block font-semibold space-y-1">
            <span>Teks Pertanyaan / Narasi</span>
            <MathEditable multiline
              rows={3}
              value={qText}
              onChange={(__v: string) => setQText(__v)}
              placeholder="Tulis pertanyaan atau teks narasi soal di sini..."
              className={input}
            />
          </div>

          <ImageUploader
            value={qImageUrl}
            onChange={setQImageUrl}
            label="Gambar Lampiran Soal"
          />

          {kind === "kategori" ? (
            <div className="space-y-3 pt-2 border-t">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold">
                  Tabel Pernyataan & Kunci Kategori:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setQStatements((prev) => [...prev, ""]);
                    setQCategoryAnswers((prev) => [...prev, 0]);
                  }}
                  className="rounded-xl bg-primary/10 text-primary px-3 py-1.5 text-xs font-bold hover:bg-primary/20 transition"
                >
                  + Tambah Baris Pernyataan
                </button>
              </div>
              <p className="text-xs text-muted-foreground">
                Tuliskan pernyataan pada setiap baris dan tentukan pilihan kategori yang benar (Benar atau Salah).
              </p>

              <div className="space-y-2.5">
                {qStatements.map((stmt, sIdx) => {
                  const curAns = qCategoryAnswers[sIdx] ?? 0;
                  return (
                    <div key={sIdx} className="rounded-2xl border border-border p-3.5 space-y-2 bg-muted/20">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-xs text-foreground">
                          Pernyataan {sIdx + 1}
                        </span>
                        <div className="flex items-center gap-2">
                          <div className="flex items-center gap-1.5">
                            {qCategories.map((cat, cIdx) => {
                              const isSelected = curAns === cIdx;
                              return (
                                <button
                                  key={cIdx}
                                  type="button"
                                  onClick={() => {
                                    const updated = [...qCategoryAnswers];
                                    updated[sIdx] = cIdx;
                                    setQCategoryAnswers(updated);
                                  }}
                                  className={`rounded-xl px-3 py-1 text-xs font-bold border-2 transition ${isSelected
                                      ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                                      : "border-border bg-card text-foreground hover:border-primary/50"
                                    }`}
                                >
                                  {cat} {isSelected && "✓"}
                                </button>
                              );
                            })}
                          </div>

                          {qStatements.length > 2 && (
                            <button
                              type="button"
                              onClick={() => {
                                setQStatements((prev) => prev.filter((_, i) => i !== sIdx));
                                setQCategoryAnswers((prev) => prev.filter((_, i) => i !== sIdx));
                              }}
                              className="text-destructive hover:bg-destructive/10 rounded-lg p-1.5 text-xs font-bold transition"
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
                          const updated = [...qStatements];
                          updated[sIdx] = __v;
                          setQStatements(updated);
                        }}
                        placeholder={`Tuliskan pernyataan ${sIdx + 1} di sini...`}
                        className={input}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          ) : kind === "esai" ? (
            <p className="text-sm text-muted-foreground bg-muted p-3.5 rounded-2xl">
              Jawaban esai siswa diperiksa dan dinilai melalui menu <b>Rekap Nilai</b>.
            </p>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">
                  {kind === "mc"
                    ? "Centang kotak di sebelah kiri untuk memilih kunci jawaban yang benar (bisa lebih dari satu):"
                    : "Klik huruf di sebelah kiri untuk memilih kunci jawaban yang benar:"}
                </p>
                {kind === "mc" && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpts((prev) => [...prev, ""]);
                      setQOptionImages((prev) => [...prev, null]);
                    }}
                    className="rounded-lg bg-primary/10 text-primary px-2.5 py-1 text-xs font-bold hover:bg-primary/20 transition shrink-0"
                  >
                    + Tambah Opsi
                  </button>
                )}
              </div>
              {opts.map((opt, i) => {
                const isSelected = kind === "pg" ? answer === i : answers.includes(i);
                const toggleAnswer = () => {
                  if (kind === "pg") {
                    setAnswer(i);
                  } else {
                    setAnswers((prev) =>
                      prev.includes(i) ? prev.filter((idx) => idx !== i) : [...prev, i].sort((a, b) => a - b)
                    );
                  }
                };

                const removeOption = () => {
                  setOpts((prev) => prev.filter((_, idx) => idx !== i));
                  setQOptionImages((prev) => prev.filter((_, idx) => idx !== i));
                  setAnswers((prev) =>
                    prev.filter((idx) => idx !== i).map((idx) => (idx > i ? idx - 1 : idx))
                  );
                };

                return (
                  <div key={i} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={toggleAnswer}
                      title={kind === "mc" ? "Centang sebagai kunci jawaban benar" : `Pilih ${String.fromCharCode(65 + i)} sebagai kunci jawaban benar`}
                      className={`h-11 w-11 shrink-0 font-bold transition flex items-center justify-center ${kind === "mc" ? "rounded-xl border-2 text-base" : "rounded-full border-2"
                        } ${isSelected
                          ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                          : "border-border bg-card hover:border-primary"
                        }`}
                    >
                      {kind === "mc" ? (isSelected ? "✓" : "") : String.fromCharCode(65 + i)}
                    </button>
                    <MathEditable
                      value={opt}
                      onChange={(__v: string) => setOpts(opts.map((v, j) => (j === i ? __v : v)))}
                      placeholder={kind === "mc" ? `Pilihan jawaban ${i + 1}` : `Pilihan ${String.fromCharCode(65 + i)}`}
                      className={`${input} mt-0`}
                    />
                    <ImageUploader
                      compact
                      value={qOptionImages[i]}
                      onChange={(url) => setQOptionImages(qOptionImages.map((img, j) => (j === i ? url : img)))}
                      label={kind === "mc" ? `Gambar Opsi ${i + 1}` : `Gambar Opsi ${String.fromCharCode(65 + i)}`}
                    />
                    {kind === "mc" && opts.length > 2 && (
                      <button
                        type="button"
                        onClick={removeOption}
                        title={`Hapus opsi ${i + 1}`}
                        className="text-destructive hover:bg-destructive/10 rounded-lg p-2 text-xs font-bold transition shrink-0"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-2xl bg-accent px-6 py-3.5 font-bold text-accent-foreground shadow-pop disabled:opacity-60 transition active:translate-y-0.5"
          >
            {saving ? "Menyimpan..." : "Simpan Soal"}
          </button>
        </form>
      )}

      {/* Daftar Soal yang Tersedia (Read, Filter, Search, Update, Delete) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold">
            Daftar Soal {activeSubject ? (activeSubject as any).name : ""} · Kelas {(activeClass as any)?.name || "-"} ({filteredQuestions.length})
          </h2>
          {filteredQuestions.length > 0 && copyableClasses.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setDuplicateTargetClassIds([]);
                setDuplicateSkipExisting(true);
                setShowDuplicateModal(true);
              }}
              className="rounded-xl border-2 border-primary/50 bg-primary/10 px-3.5 py-2 text-xs font-bold text-primary hover:bg-primary/20 transition"
            >
              Duplikat ke Kelas Lain ({filteredQuestions.length} Soal)
            </button>
          )}
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border-2 border-border bg-card p-3 text-xs shadow-sm">
          <span className="font-bold">Jenis Soal:</span>
          <select
            value={filterKind}
            onChange={(e) => setFilterKind(e.target.value as any)}
            className="rounded-xl border border-input bg-background px-3 py-1.5 text-xs outline-none"
          >
            <option value="all">Semua Jenis</option>
            <option value="pg">Pilihan Ganda</option>
            <option value="mc">Pilihan Ganda Kompleks</option>
            <option value="kategori">Kategori (Benar / Salah)</option>
            {essayEnabled && <option value="esai">Esai</option>}
          </select>

          <input
            type="text"
            placeholder="Cari pertanyaan..."
            value={searchQuestion}
            onChange={(e) => setSearchQuestion(e.target.value)}
            className="flex-1 rounded-xl border border-input bg-background px-3 py-1.5 text-xs outline-none min-w-[150px]"
          />

          {activeClass &&
            activeSubject &&
            (filterKind === "all"
              ? questionList.length > 0
              : questionList.some((q: any) => q.kind === filterKind)) && (
              <button
                type="button"
                onClick={handleRemoveAllQuestions}
                disabled={deletingAllQuestions}
                title={`Hapus semua soal ${filterKind === "all" ? "" : `jenis ${filterKind.toUpperCase()} `}${(activeSubject as any).name} di Kelas ${(activeClass as any).name}`}
                className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs font-bold text-destructive hover:bg-destructive hover:text-destructive-foreground disabled:opacity-50 transition shrink-0"
              >
                {deletingAllQuestions
                  ? "Menghapus..."
                  : `Hapus ${
                      filterKind === "all"
                        ? "Semua"
                        : filterKind === "pg"
                          ? "PG"
                          : filterKind === "mc"
                            ? "MC"
                            : filterKind === "kategori"
                              ? "Kategori"
                              : "Esai"
                    } (${
                      filterKind === "all"
                        ? questionList.length
                        : questionList.filter((q: any) => q.kind === filterKind).length
                    })`}
              </button>
            )}
        </div>

        {isLoading ? (
          <AppLoader label="Memuat soal..." />
        ) : filteredQuestions.length === 0 ? (
          <div className="rounded-2xl bg-muted p-6 text-center text-muted-foreground text-sm">
            {questionList.length === 0
              ? `Belum ada soal untuk Kelas ${(activeClass as any)?.name} pada mata pelajaran ini.`
              : "Tidak ada soal yang sesuai dengan pencarian."}
          </div>
        ) : (
          filteredQuestions.map((it: any, n: number) => (
            <div key={it.id} className="rounded-2xl border-2 border-border bg-card p-4 space-y-2 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className={`text-[10px] px-2 py-0.5 rounded font-bold uppercase ${it.kind === "pg"
                        ? "bg-blue-500/10 text-blue-600"
                        : it.kind === "mc"
                          ? "bg-emerald-500/10 text-emerald-600"
                          : it.kind === "kategori"
                            ? "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                            : "bg-purple-500/10 text-purple-600"
                      }`}>
                      {it.kind === "pg" ? "Pilihan Ganda" : it.kind === "mc" ? "Multiple Choice" : it.kind === "kategori" ? "Kategori (Benar/Salah)" : "Esai"}
                    </span>
                  </div>
                  <div className="font-semibold text-base flex items-start gap-1.5 leading-relaxed">
                    <span className="shrink-0">{n + 1}.</span>
                    <div className="whitespace-pre-wrap min-w-0">
                      <MathRenderer text={it.question} />
                    </div>
                  </div>
                  {it.image_url && (
                    <div className="mt-2 overflow-hidden rounded-xl border border-border bg-muted/30 p-2 inline-block max-h-40">
                      <img src={it.image_url} alt="Lampiran Soal" className="max-h-36 w-auto object-contain rounded-lg" />
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditModal(it)}
                    className="rounded-lg border border-input px-2.5 py-1 text-xs font-semibold hover:bg-muted transition"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove(it.id)}
                    className="rounded-lg border border-destructive/30 text-destructive px-2.5 py-1 text-xs font-semibold hover:bg-destructive/10 transition"
                  >
                    Hapus
                  </button>
                </div>
              </div>

              {it.kind === "kategori" && Array.isArray(it.options) && (
                <div className="pt-2 text-xs overflow-x-auto">
                  <table className="w-full border-collapse border border-border text-left rounded-xl overflow-hidden">
                    <thead>
                      <tr className="bg-muted/50 border-b border-border">
                        <th className="p-2 w-10 text-center font-bold">No</th>
                        <th className="p-2 font-bold">Pernyataan</th>
                        {(it.categories || ["Benar", "Salah"]).map((cat: string, cIdx: number) => (
                          <th key={cIdx} className="p-2 text-center font-bold w-24">{cat}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {it.options.map((stmt: string, sIdx: number) => {
                        const correctCatIdx = Array.isArray(it.answers) ? it.answers[sIdx] : null;
                        return (
                          <tr key={sIdx} className="border-b border-border/60 hover:bg-muted/20">
                            <td className="p-2 text-center text-muted-foreground font-semibold">{sIdx + 1}</td>
                            <td className="p-2 font-medium">
                              <MathRenderer text={stmt} />
                            </td>
                            {(it.categories || ["Benar", "Salah"]).map((cat: string, cIdx: number) => {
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

              {(it.kind === "pg" || it.kind === "mc") && it.options && (
                <ul className="grid gap-1.5 text-sm sm:grid-cols-2 pt-1">
                  {it.options.map((o: string, i: number) => {
                    const isCorrect =
                      it.kind === "pg"
                        ? i === it.answer
                        : Array.isArray(it.answers) && it.answers.includes(i);
                    const optImg = it.option_images?.[i];
                    return (
                      <li
                        key={i}
                        className={`p-2 rounded-xl border text-xs flex items-center gap-2 ${isCorrect
                            ? "font-bold text-emerald-700 bg-emerald-500/10 border-emerald-500/30 dark:text-emerald-300"
                            : "border-border bg-muted/20"
                          }`}
                      >
                        {it.kind === "mc" ? (
                          <div
                            className={`h-4 w-4 rounded border flex items-center justify-center font-bold text-[10px] shrink-0 ${isCorrect
                                ? "border-emerald-600 bg-emerald-600 text-white"
                                : "border-muted-foreground/40"
                              }`}
                          >
                            {isCorrect ? "✓" : ""}
                          </div>
                        ) : (
                          <span className="shrink-0">{String.fromCharCode(65 + i)}.</span>
                        )}
                        {optImg && (
                          <img
                            src={optImg}
                            alt="Lampiran Opsi"
                            className="h-10 w-10 object-contain rounded-lg border border-border bg-card p-0.5 shrink-0"
                          />
                        )}
                        <span className="flex-1">
                          <MathRenderer text={o} /> {isCorrect && "✓ (Kunci)"}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ))
        )}
      </section>

      {/* MODAL EDIT SOAL GURU (Update) */}
      {editingQuestion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-3xl border-2 border-border bg-card p-6 shadow-pop space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Edit Soal Ujian</h2>
              <button
                type="button"
                onClick={() => setEditingQuestion(null)}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Tutup
              </button>
            </div>

            <form onSubmit={handleUpdateQuestion} className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setEditQKind("pg")}
                  className={chip(editQKind === "pg")}
                >
                  Pilihan Ganda
                </button>
                <button
                  type="button"
                  onClick={() => setEditQKind("mc")}
                  className={chip(editQKind === "mc")}
                >
                  Pilihan Ganda Kompleks
                </button>
                <button
                  type="button"
                  onClick={() => setEditQKind("kategori")}
                  className={chip(editQKind === "kategori")}
                >
                  Kategori (Benar/Salah)
                </button>
                {(essayEnabled || editingQuestion?.kind === "esai") && (
                  <button
                    type="button"
                    onClick={() => setEditQKind("esai")}
                    className={chip(editQKind === "esai")}
                  >
                    Esai / Uraian
                  </button>
                )}
              </div>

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
                                      className={`rounded-lg px-2.5 py-1 text-xs font-bold border transition ${isSelected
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
                        ? "Centang kotak di sebelah kiri untuk memilih kunci jawaban yang benar:"
                        : "Klik huruf di sebelah kiri untuk mengganti kunci jawaban yang benar:"}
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
                    const isSelected =
                      editQKind === "pg"
                        ? editQAnswer === idx
                        : editQAnswers.includes(idx);

                    const toggleAnswer = () => {
                      if (editQKind === "pg") {
                        setEditQAnswer(idx);
                      } else {
                        setEditQAnswers((prev) =>
                          prev.includes(idx)
                            ? prev.filter((i) => i !== idx)
                            : [...prev, idx].sort((a, b) => a - b)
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
                          title={editQKind === "mc" ? "Centang sebagai kunci jawaban benar" : `Pilih ${label} sebagai kunci jawaban benar`}
                          className={`h-9 w-9 shrink-0 font-bold text-xs transition flex items-center justify-center ${editQKind === "mc" ? "rounded-xl border-2 text-sm" : "rounded-full border-2"
                            } ${isSelected
                              ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                              : "border-border bg-card"
                            }`}
                        >
                          {editQKind === "mc" ? (isSelected ? "✓" : "") : label}
                        </button>
                        <MathEditable
                          value={editQOpts[idx] || ""}
                          onChange={(__v: string) => {
                            const updated = [...editQOpts];
                            updated[idx] = __v;
                            setEditQOpts(updated);
                          }}
                          placeholder={editQKind === "mc" ? `Pilihan jawaban ${idx + 1}` : `Pilihan ${label}`}
                          className={`${input} mt-0 py-2 text-xs`}
                        />
                        <ImageUploader
                          compact
                          value={editQOptionImages[idx]}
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
                            className="text-destructive hover:bg-destructive/10 rounded-lg p-1.5 text-xs font-bold transition shrink-0"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingQuestion(null)}
                  className="w-1/2 rounded-xl border border-input py-2.5 text-xs font-bold hover:bg-muted transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={updatingQuestion}
                  className="w-1/2 rounded-xl bg-primary text-primary-foreground py-2.5 text-xs font-bold hover:opacity-95 transition"
                >
                  {updatingQuestion ? "Menyimpan…" : "Simpan Perubahan"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Duplikat Soal yang Sudah Ada ke Kelas Lain */}
      {showDuplicateModal && activeClass && activeSubject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border-2 border-border bg-card p-6 shadow-pop space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="text-lg font-bold">Duplikat Soal ke Kelas Lain</h3>
                <p className="text-xs text-muted-foreground">
                  Salin soal yang sudah ada tanpa perlu upload ulang.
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

            <div className="rounded-2xl border border-border bg-muted/40 p-3 text-xs space-y-1">
              <div>
                Sumber: <b>Kelas {(activeClass as any).name}</b> · <b>{(activeSubject as any).name}</b>
              </div>
              <div>
                Jumlah soal disalin: <b>{filteredQuestions.length} soal</b>
                {filterKind !== "all" ? ` (Filter: ${filterKind.toUpperCase()})` : ""}
                {searchQuestion.trim() ? ` · Pencarian: "${searchQuestion.trim()}"` : ""}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground">Pilih Kelas Tujuan:</span>
                <button
                  type="button"
                  onClick={() => {
                    const allIds = copyableClasses.map((c: any) => c.id);
                    setDuplicateTargetClassIds(
                      duplicateTargetClassIds.length === allIds.length ? [] : allIds
                    );
                  }}
                  className="text-[11px] font-bold text-primary hover:underline"
                >
                  {duplicateTargetClassIds.length === copyableClasses.length
                    ? "Batal Pilih Semua"
                    : "Pilih Semua Kelas"}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {copyableClasses.map((c: any) => {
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
                onClick={handleDuplicateQuestions}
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
