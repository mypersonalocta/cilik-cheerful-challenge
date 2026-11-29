import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, useCallback, useRef } from "react";
import hero from "@/assets/exam-classroom.jpg";
import logo from "@/assets/logo-sekolah.png";
import {
  studentLoginFn,
  getStudentSessionFn,
  getStudentSessionStatusFn,
  studentAnswerFn,
  studentViolationFn,
  studentUnlockFn,
  studentFinishFn,
  studentLogoutFn,
} from "@/lib/student-exam.functions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { showConfirm, showError, showSuccess, showWarning } from "@/lib/swal";
import { MathRenderer } from "@/components/MathRenderer";
import { AppLoader } from "@/components/AppLoader";
import { computeScoreBreakdown, type ScoreBreakdown } from "@/lib/score-breakdown";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Ujian Ceria Cilik — Ujian Siswa" },
      { name: "description", content: "Platform Ujian Terstandar Siswa SD" },
    ],
  }),
  component: IndexExamPage,
});

const btn = "rounded-2xl px-6 py-3 font-bold shadow-pop transition active:translate-y-1 active:shadow-none disabled:opacity-50";
const chip = (on: boolean) =>
  `rounded-2xl border-2 px-4 py-3 text-left font-semibold transition ${on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:border-primary"}`;

const getBackupKey = (sessionId: string) => `exam_backup_answers_${sessionId}`;

function readLocalBackup(sessionId?: string | null): Record<string, any> {
  if (!sessionId || typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(getBackupKey(sessionId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalBackup(sessionId: string | null | undefined, map: Record<string, any>) {
  if (!sessionId || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(getBackupKey(sessionId), JSON.stringify(map));
  } catch {
    // Abaikan jika storage penuh / private mode
  }
}

function clearLocalBackup(sessionId?: string | null) {
  if (!sessionId || typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(getBackupKey(sessionId));
  } catch {
    // Abaikan
  }
}

/** Deteksi error lonjakan batas koneksi hosting (Apache/CloudLinux HTTP 508, 502, 503, 504, 429, atau jaringan putus sesaat) */
function isTransientOverloadError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || "");
  return (
    /508|502|503|504|429|Resource Limit|Unexpected token '<'|Failed to fetch|NetworkError|Load failed|fetch failed/i.test(
      msg
    )
  );
}

/** Jalankan fungsi server dengan auto-retry ber-jitter saat hosting menyentuh batas Entry Processes (HTTP 508) */
async function withOverloadRetry<T>(fn: () => Promise<T>, maxRetries = 4): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt >= maxRetries || !isTransientOverloadError(err)) {
        throw err;
      }
      const backoffMs = (attempt + 1) * 900 + Math.floor(Math.random() * 1600);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }
  throw lastErr;
}

function IndexExamPage() {
  const navigate = useNavigate();

  // State Login Siswa
  const [nis, setNis] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  // State Sesi Ujian Siswa
  const [session, setSession] = useState<any>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [step, setStep] = useState<"login" | "rules" | "exam" | "finished">("login");

  // State Soal & Pengerjaan
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number | string | number[]>>({});
  const [savingAnswer, setSavingAnswer] = useState(false);
  const [finishingExam, setFinishingExam] = useState(false);
  const pendingSavesRef = useRef(0);
  const [timeLeftSeconds, setTimeLeftSeconds] = useState<number | null>(null);

  // State Keamanan & Penalti Kunci
  const [isLocked, setIsLocked] = useState(false);
  const [violationCount, setViolationCount] = useState(0);
  const [unlockTokenInput, setUnlockTokenInput] = useState("");
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlockLoading, setUnlockLoading] = useState(false);
  const [needsFullscreenReenter, setNeedsFullscreenReenter] = useState(false);

  // Warning Dialog
  const [warningOpen, setWarningOpen] = useState(false);
  const [warningMessage, setWarningMessage] = useState("");
  const [showFinishedReview, setShowFinishedReview] = useState(false);
  const [loadingFinishedReview, setLoadingFinishedReview] = useState(false);
  const reviewLoadedRef = useRef(false);
  const lastQuestionsFingerprintRef = useRef<string | null>(null);
  const [examZoom, setExamZoom] = useState<number>(100);
  const examZoomRef = useRef<number>(100);
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);

  useEffect(() => {
    examZoomRef.current = examZoom;
  }, [examZoom]);

  const zoomIn = useCallback(() => setExamZoom((z) => Math.min(160, z + 10)), []);
  const zoomOut = useCallback(() => setExamZoom((z) => Math.max(70, z - 10)), []);
  const resetZoom = useCallback(() => setExamZoom(100), []);

  // Dukungan gesture pinch-to-zoom (2 jari di layar sentuh & trackpad) walaupun sedang mode fullscreen
  useEffect(() => {
    if (step !== "exam" || isLocked) return;

    const getTouchDist = (t1: Touch, t2: Touch) =>
      Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        pinchStartRef.current = {
          dist: getTouchDist(e.touches[0]!, e.touches[1]!),
          zoom: examZoomRef.current,
        };
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStartRef.current && pinchStartRef.current.dist > 0) {
        e.preventDefault();
        const curDist = getTouchDist(e.touches[0]!, e.touches[1]!);
        const scale = curDist / pinchStartRef.current.dist;
        const nextZoom = Math.round(
          Math.max(70, Math.min(160, pinchStartRef.current.zoom * scale))
        );
        setExamZoom(nextZoom);
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchStartRef.current = null;
      }
    };

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
        setExamZoom((z) => {
          const delta = e.deltaY < 0 ? 5 : -5;
          return Math.max(70, Math.min(160, z + delta));
        });
      }
    };

    document.addEventListener("touchstart", handleTouchStart, { passive: true });
    document.addEventListener("touchmove", handleTouchMove, { passive: false });
    document.addEventListener("touchend", handleTouchEnd, { passive: true });
    document.addEventListener("touchcancel", handleTouchEnd, { passive: true });
    document.addEventListener("wheel", handleWheel, { passive: false });

    return () => {
      document.removeEventListener("touchstart", handleTouchStart);
      document.removeEventListener("touchmove", handleTouchMove);
      document.removeEventListener("touchend", handleTouchEnd);
      document.removeEventListener("touchcancel", handleTouchEnd);
      document.removeEventListener("wheel", handleWheel);
    };
  }, [step, isLocked]);

  const autoFinishTriggered = useRef(false);
  const isFinishingRef = useRef(false);
  const isUnlockedAlertShownRef = useRef(false);
  const serverOffsetMsRef = useRef(0);
  const sessionIdRef = useRef<string | null>(null);
  const handleFinishExamRef = useRef<(isAuto?: boolean) => Promise<void>>(async () => {});

  useEffect(() => {
    sessionIdRef.current = session?.sessionId || null;
  }, [session?.sessionId]);

  const syncServerClock = useCallback((serverNow?: string | null) => {
    if (!serverNow) return;
    const serverMs = Date.parse(serverNow);
    if (!Number.isNaN(serverMs)) {
      serverOffsetMsRef.current = serverMs - Date.now();
    }
  }, []);

  const calcRemainingSeconds = useCallback((deadlineAt?: string | null) => {
    if (!deadlineAt) return null;
    const deadlineMs = Date.parse(deadlineAt);
    if (Number.isNaN(deadlineMs)) return null;
    const syncedNowMs = Date.now() + serverOffsetMsRef.current;
    return Math.max(0, Math.ceil((deadlineMs - syncedNowMs) / 1000));
  }, []);

  // Bersihkan seluruh state sesi di browser jika jadwal/akun/sesi dihapus agar siswa tidak terjebak (termasuk saat terkunci)
  const resetSessionToLogin = useCallback((reason?: string) => {
    for (const timer of Object.values(saveTimersRef.current)) {
      clearTimeout(timer);
    }
    saveTimersRef.current = {};
    queuedAnswersRef.current = {};
    pendingSavesRef.current = 0;
    autoFinishTriggered.current = false;
    isFinishingRef.current = false;
    isUnlockedAlertShownRef.current = false;
    clearLocalBackup(sessionIdRef.current);

    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        void document.exitFullscreen().catch(() => {});
      }
    } catch {}

    setSavingAnswer(false);
    setFinishingExam(false);
    setIsLocked(false);
    setWarningOpen(false);
    setNeedsFullscreenReenter(false);
    setUnlockTokenInput("");
    setUnlockError(null);
    setTimeLeftSeconds(null);
    setShowFinishedReview(false);
    setLoadingFinishedReview(false);
    reviewLoadedRef.current = false;
    lastQuestionsFingerprintRef.current = null;
    setSession(null);
    setAnswers({});
    setCurrentIdx(0);
    setStep("login");

    if (reason) {
      showWarning("Sesi Ujian Dihentikan", reason);
    }
  }, []);

  // Pulihkan jawaban cadangan dari localStorage jika ada yang belum sempat terkirim ke server (misal HP mati / sinyal putus)
  const hydrateAndSyncAnswers = useCallback(
    (sessInfo: any) => {
      const serverAnswers: Record<string, any> = sessInfo.answers || {};
      if (sessInfo.status === "finished") {
        clearLocalBackup(sessInfo.sessionId);
        setAnswers(serverAnswers);
        return;
      }

      const localBackup = readLocalBackup(sessInfo.sessionId);
      const validQuestionIds = new Set<string>((sessInfo.questions || []).map((q: any) => q.id));
      const merged: Record<string, any> = { ...serverAnswers };
      const unsyncedEntries: [string, any][] = [];

      for (const [qid, localVal] of Object.entries(localBackup)) {
        if (!validQuestionIds.has(qid)) continue;
        const serverVal = serverAnswers[qid];
        if (JSON.stringify(serverVal) !== JSON.stringify(localVal)) {
          merged[qid] = localVal;
          unsyncedEntries.push([qid, localVal]);
        }
      }

      setAnswers(merged);
      writeLocalBackup(sessInfo.sessionId, merged);

      // Segera kirim ulang ke server jawaban yang hanya ada di localStorage
      if (unsyncedEntries.length > 0 && sessInfo.status === "active") {
        for (const [qid, val] of unsyncedEntries) {
          queuedAnswersRef.current[qid] = val;
        }
        Promise.all(
          unsyncedEntries.map(([qid, val]) =>
            studentAnswerFn({ data: { questionId: qid, answer: val } })
              .then((r: any) => {
                if (r?.success !== false && queuedAnswersRef.current[qid] === val) {
                  delete queuedAnswersRef.current[qid];
                }
              })
              .catch(() => {})
          )
        );
      }
    },
    []
  );

  // 1. Cek sesi saat pertama kali dimuat
  const checkActiveSession = useCallback(async () => {
    try {
      const res = await getStudentSessionFn();
      if (res.sessionInfo) {
        syncServerClock(res.sessionInfo.serverNow);
        autoFinishTriggered.current = false;
        isFinishingRef.current = false;
        setSession(res.sessionInfo);
        setTimeLeftSeconds(calcRemainingSeconds(res.sessionInfo.deadlineAt));
        hydrateAndSyncAnswers(res.sessionInfo);
        setViolationCount(res.sessionInfo.violationCount || 0);
        setCurrentIdx(0);
        if (res.sessionInfo.status === "finished") {
          setIsLocked(false);
          setStep("finished");
        } else if (res.sessionInfo.status === "locked") {
          setIsLocked(true);
          setStep("exam");
        } else {
          setIsLocked(false);
          setStep("exam");
        }
      } else {
        setStep("login");
      }
    } catch {
      setStep("login");
    } finally {
      setInitialLoading(false);
    }
  }, [hydrateAndSyncAnswers, syncServerClock, calcRemainingSeconds]);

  useEffect(() => {
    checkActiveSession();
  }, [checkActiveSession]);

  // 2. Timer hitung mundur tersinkronisasi jam server + auto-kumpulkan andal (termasuk saat terkunci / layar bangun dari sleep)
  useEffect(() => {
    if ((step !== "exam" && step !== "rules") || !session?.deadlineAt) return;

    const tick = () => {
      const remaining = calcRemainingSeconds(session.deadlineAt);
      if (remaining === null) return;
      setTimeLeftSeconds(remaining);

      if (remaining <= 0 && !autoFinishTriggered.current) {
        autoFinishTriggered.current = true;
        void handleFinishExamRef.current(true);
      }
    };

    // Hitung segera saat masuk halaman tanpa menunggu 1 detik pertama
    tick();
    const interval = setInterval(tick, 1000);

    const handleWakeUp = () => {
      if (document.visibilityState === "visible") {
        tick();
      }
    };
    document.addEventListener("visibilitychange", handleWakeUp);
    window.addEventListener("focus", tick);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleWakeUp);
      window.removeEventListener("focus", tick);
    };
  }, [step, session?.sessionId, session?.deadlineAt, calcRemainingSeconds]);

  // Request Layar Penuh
  const requestFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch { }
  }, []);

  // 3. Keamanan Anti-Cheat saat Ujian Berlangsung:
  // Pelanggaran ke-1 = Warning (kuning di pengawas), Pelanggaran ke-2 dst = Lock (merah di pengawas & butuh token)
  const isReportingRef = useRef(false);

  useEffect(() => {
    if (step !== "exam" || isFinishingRef.current) return;

    const reportViolation = async (violation: string) => {
      // Debounce cegah spam trigger dalam milidetik yang sama atau saat proses selesai/terkunci
      if (isReportingRef.current || isLocked || isFinishingRef.current) return;
      isReportingRef.current = true;

      try {
        const res = await studentViolationFn({ data: { violationType: violation } });
        const count = res.violationCount || violationCount + 1;
        setViolationCount(count);

        if (res.locked) {
          // Terkunci pada pelanggaran ke-2 dst
          setIsLocked(true);
          setWarningMessage(
            `Pelanggaran ke-${count}: ${violation}. Sesi ujian Anda dikunci. Silakan lapor ke pengawas ruangan untuk membuka kunci.`
          );
          setWarningOpen(true);
        } else {
          // Warning pertama
          setWarningMessage(
            `Peringatan (${count}/2): ${violation}. Tetap di layar ujian. Jika melanggar sekali lagi, ujian akan dikunci.`
          );
          setWarningOpen(true);
        }
      } catch (e) {
        console.error("Gagal mencatat pelanggaran:", e);
      } finally {
        setTimeout(() => {
          isReportingRef.current = false;
        }, 800);
      }
    };

    const handleFullscreenChange = () => {
      if (document.fullscreenElement) {
        setNeedsFullscreenReenter(false);
      } else if (!isLocked && !isFinishingRef.current) {
        setNeedsFullscreenReenter(true);
        reportViolation("Mencoba keluar dari mode Layar Penuh (Full Screen)");
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden && !isLocked && !isFinishingRef.current) {
        reportViolation("Membuka tab baru atau meminimalkan browser");
      }
    };

    const handleWindowBlur = () => {
      if (!isLocked && !isFinishingRef.current) {
        reportViolation("Kehilangan fokus layar ujian (berpindah aplikasi)");
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const handleCopyPaste = (e: ClipboardEvent) => {
      e.preventDefault();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F12" || (e.ctrlKey && e.shiftKey && ["I", "J", "C"].includes(e.key.toUpperCase()))) {
        e.preventDefault();
        reportViolation("Membuka Developer Tools / Inspect Element");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && ["c", "v", "x", "u"].includes(e.key.toLowerCase())) {
        e.preventDefault();
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        if (e.key === "+" || e.key === "=" || e.code === "NumpadAdd") {
          e.preventDefault();
          zoomIn();
          return;
        }
        if (e.key === "-" || e.key === "_" || e.code === "NumpadSubtract") {
          e.preventDefault();
          zoomOut();
          return;
        }
        if (e.key === "0" || e.code === "Numpad0") {
          e.preventDefault();
          resetZoom();
          return;
        }
      }
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("blur", handleWindowBlur);
    document.addEventListener("contextmenu", handleContextMenu);
    document.addEventListener("copy", handleCopyPaste);
    document.addEventListener("cut", handleCopyPaste);
    document.addEventListener("paste", handleCopyPaste);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("blur", handleWindowBlur);
      document.removeEventListener("contextmenu", handleContextMenu);
      document.removeEventListener("copy", handleCopyPaste);
      document.removeEventListener("cut", handleCopyPaste);
      document.removeEventListener("paste", handleCopyPaste);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [step, isLocked]);

  // 4. Sinkronisasi Status Sesi Super Ringan (Tanpa WebSocket Realtime di sisi siswa -> hemat 500+ koneksi Supabase Realtime)
  //    - Saat terkunci: cek tiap 4 detik agar pembukaan kunci / penghapusan jadwal langsung terdeteksi.
  //    - Saat aktif (rules/exam): cek tiap 25-35 detik dengan jitter acak (payload ~150 byte, 1 roundtrip RPC).
  //    - Hanya mengunduh ulang paket soal penuh jika fingerprint daftar soal benar-benar berubah.
  useEffect(() => {
    if (!session?.sessionId || (step !== "exam" && step !== "rules")) return;

    let cancelled = false;
    let checking = false;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let questionSyncTimer: ReturnType<typeof setTimeout> | null = null;

    if (isLocked) {
      isUnlockedAlertShownRef.current = false;
    }

    const syncLatestQuestions = async () => {
      if (cancelled) return;
      try {
        const res = await getStudentSessionFn();
        if (cancelled) return;
        if (res.sessionInvalidated || !res.sessionInfo) {
          resetSessionToLogin(
            res.error || "Sesi ujian telah berakhir karena jadwal ujian atau akun dihapus."
          );
          return;
        }
        syncServerClock(res.sessionInfo.serverNow);
        const nextQuestions = res.sessionInfo.questions || [];
        const nextDeadlineAt = res.sessionInfo.deadlineAt;
        setSession((prev: any) => {
          if (!prev) return prev;
          const prevSig = JSON.stringify(prev.questions || []);
          const nextSig = JSON.stringify(nextQuestions);
          const deadlineChanged = nextDeadlineAt && prev.deadlineAt !== nextDeadlineAt;
          if (prevSig === nextSig && !deadlineChanged) return prev;
          return {
            ...prev,
            questions: nextQuestions,
            ...(deadlineChanged ? { deadlineAt: nextDeadlineAt } : {}),
          };
        });
      } catch (err) {
        console.warn("Gagal sinkronisasi pembaruan soal:", err);
      }
    };

    const scheduleNextPoll = () => {
      if (cancelled) return;
      if (pollTimer) clearTimeout(pollTimer);
      // Saat terkunci: 4 detik; saat aktif: 25 - 35 detik acak agar 500 siswa tersebar merata
      const delayMs = isLocked ? 4000 : 25_000 + Math.floor(Math.random() * 10_000);
      pollTimer = setTimeout(() => {
        void checkStatus();
      }, delayMs);
    };

    const checkStatus = async () => {
      if (cancelled || checking || isFinishingRef.current) {
        scheduleNextPoll();
        return;
      }
      // Jangan polling saat tab sedang tersembunyi (kecuali saat terkunci)
      if (!isLocked && document.visibilityState !== "visible") {
        scheduleNextPoll();
        return;
      }

      checking = true;
      try {
        const res = await getStudentSessionStatusFn();
        if (cancelled) return;

        if (!res.valid || res.sessionInvalidated) {
          resetSessionToLogin(
            res.error || "Sesi ujian telah berakhir karena jadwal ujian atau akun dihapus."
          );
          return;
        }

        syncServerClock(res.serverNow);

        // Sinkronkan perubahan waktu selesai jadwal secara instan
        if (res.deadlineAt) {
          setSession((prev: any) => {
            if (!prev) return prev;
            if (prev.deadlineAt === res.deadlineAt && prev.durationMinutes === (res.durationMinutes ?? prev.durationMinutes)) {
              return prev;
            }
            return {
              ...prev,
              deadlineAt: res.deadlineAt,
              durationMinutes: res.durationMinutes ?? prev.durationMinutes,
            };
          });
          setTimeLeftSeconds(calcRemainingSeconds(res.deadlineAt));
        }

        if (res.status === "finished") {
          setIsLocked(false);
          setWarningOpen(false);
          try {
            const fullRes = await getStudentSessionFn();
            if (!cancelled && fullRes.sessionInfo) {
              reviewLoadedRef.current = true;
              setSession(fullRes.sessionInfo);
              setAnswers(fullRes.sessionInfo.answers || {});
            }
          } catch {}
          if (!cancelled) setStep("finished");
          return;
        }

        if (isLocked && res.status === "active") {
          setIsLocked(false);
          setWarningOpen(false);
          setUnlockTokenInput("");
          setUnlockError(null);
          if (step === "exam") {
            setNeedsFullscreenReenter(true);
            requestFullscreen();
          }
          if (!isUnlockedAlertShownRef.current) {
            isUnlockedAlertShownRef.current = true;
            showSuccess("Ujian Dibuka", "Pengawas telah membuka kunci ujian Anda. Silakan lanjutkan mengerjakan.");
          }
        } else if (!isLocked && res.status === "locked") {
          isUnlockedAlertShownRef.current = false;
          setIsLocked(true);
        }

        // Deteksi perubahan bank soal via fingerprint ringan (tanpa mengunduh soal jika tidak ada perubahan)
        if (res.questionsFingerprint) {
          if (lastQuestionsFingerprintRef.current === null) {
            lastQuestionsFingerprintRef.current = res.questionsFingerprint;
          } else if (lastQuestionsFingerprintRef.current !== res.questionsFingerprint) {
            lastQuestionsFingerprintRef.current = res.questionsFingerprint;
            if (questionSyncTimer) clearTimeout(questionSyncTimer);
            // Jeda acak 1-4.5 detik agar 500 siswa tidak mengunduh soal di milidetik yang sama
            const jitterMs = 1000 + Math.floor(Math.random() * 3500);
            questionSyncTimer = setTimeout(() => {
              questionSyncTimer = null;
              void syncLatestQuestions();
            }, jitterMs);
          }
        }
      } catch (err) {
        console.warn("Gagal mengecek status sesi:", err);
      } finally {
        checking = false;
        if (!cancelled) scheduleNextPoll();
      }
    };

    // Mulai polling (saat terkunci cek cepat 4 detik; saat aktif beri jeda awal acak 8-22 detik agar tidak menumpuk saat login massal)
    const initialDelayMs = isLocked ? 4000 : 8_000 + Math.floor(Math.random() * 14_000);
    pollTimer = setTimeout(() => {
      void checkStatus();
    }, initialDelayMs);

    const handleVisibilityResume = () => {
      if (document.visibilityState === "visible" && !checking && !isFinishingRef.current) {
        if (pollTimer) clearTimeout(pollTimer);
        void checkStatus();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityResume);

    return () => {
      cancelled = true;
      if (pollTimer) clearTimeout(pollTimer);
      if (questionSyncTimer) clearTimeout(questionSyncTimer);
      document.removeEventListener("visibilitychange", handleVisibilityResume);
    };
  }, [session?.sessionId, step, isLocked, requestFullscreen, resetSessionToLogin, syncServerClock, calcRemainingSeconds]);

  // Submit Login Siswa
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginLoading(true);

    try {
      const res: any = await withOverloadRetry(
        () => studentLoginFn({ data: { nis, token: tokenInput } }),
        4
      );
      if (!res.success) {
        if (res.inactiveStudent) {
          showWarning("Akses Dibatasi", "Akun Anda belum diaktifkan untuk mengikuti ujian. Silakan hubungi pengawas ruangan.");
        } else {
          setLoginError(res.error || "Gagal masuk.");
        }
        setLoginLoading(false);
        return;
      }

      // Gunakan sessionInfo yang langsung dikirim dari server saat login (hemat 1 roundtrip HTTP)
      let sessionInfo = res.sessionInfo || null;
      let loadError: string | null = null;
      if (!sessionInfo) {
        const sessRes = await withOverloadRetry(() => getStudentSessionFn(), 3);
        sessionInfo = sessRes.sessionInfo || null;
        loadError = sessRes.error || null;
      }

      if (sessionInfo) {
        syncServerClock(sessionInfo.serverNow);
        autoFinishTriggered.current = false;
        isFinishingRef.current = false;
        setSession(sessionInfo);
        setTimeLeftSeconds(calcRemainingSeconds(sessionInfo.deadlineAt));
        hydrateAndSyncAnswers(sessionInfo);
        setViolationCount(sessionInfo.violationCount || 0);
        setCurrentIdx(0);
        if (sessionInfo.status === "finished") {
          setIsLocked(false);
          setStep("finished");
        } else if (sessionInfo.status === "locked") {
          setIsLocked(true);
          setStep("exam");
        } else {
          setIsLocked(false);
          setStep("rules");
        }
      } else {
        setLoginError(loadError || "Sesi berhasil dibuat tapi gagal dimuat.");
      }
    } catch (err: any) {
      console.error("Login exception:", err);
      if (isTransientOverloadError(err)) {
        setLoginError("Server sedang sibuk melayani antrean peserta. Silakan tekan tombol Masuk sekali lagi.");
      } else {
        setLoginError(err?.message || "Terjadi kesalahan pada server saat verifikasi.");
      }
    } finally {
      setLoginLoading(false);
    }
  };

  // Mulai Ujian dari Tata Tertib
  const handleStartExam = async () => {
    await requestFullscreen();
    setCurrentIdx(0);
    setStep("exam");
  };

  // Debounce autosave per soal (esai: 800ms, PG/MC/Kategori: 150ms) + auto-retry jika sinyal HP putus sesaat
  const saveTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const queuedAnswersRef = useRef<Record<string, number | string | number[]>>({});

  const sendAnswerToServer = useCallback(async (questionId: string, value: number | string | number[], retryCount = 0) => {
    // Hapus dari antrean hanya jika nilainya masih sama dengan yang akan dikirim
    if (queuedAnswersRef.current[questionId] === value) {
      delete queuedAnswersRef.current[questionId];
    }
    pendingSavesRef.current += 1;
    setSavingAnswer(true);
    try {
      const res: any = await studentAnswerFn({ data: { questionId, answer: value } });
      if (res && res.success === false) {
        if (res.sessionInvalidated) {
          resetSessionToLogin(res.error || "Sesi ujian telah berakhir karena jadwal ujian atau akun dihapus.");
          return;
        }
        const errMsg = String(res.error || "Gagal menyimpan jawaban");
        const isTerminal =
          errMsg.includes("berakhir") ||
          errMsg.includes("terkunci") ||
          errMsg.includes("selesai") ||
          errMsg.includes("dihapus") ||
          errMsg.includes("tidak valid") ||
          errMsg.includes("tidak terdaftar");
        if (isTerminal) {
          // Jangan retry terus-menerus jika ujian memang sudah berakhir / terkunci
          return;
        }
        throw new Error(errMsg);
      }
    } catch (err) {
      console.warn("Gagal autosave jawaban, menjadwalkan kirim ulang:", err);
      // Kembalikan ke antrean jika belum ada jawaban baru yang lebih mutakhir untuk soal ini
      if (!(questionId in queuedAnswersRef.current)) {
        queuedAnswersRef.current[questionId] = value;
      }
      if (retryCount < 5 && !isFinishingRef.current) {
        if (saveTimersRef.current[questionId]) {
          clearTimeout(saveTimersRef.current[questionId]);
        }
        const retryDelayMs = (retryCount + 1) * 1800 + Math.floor(Math.random() * 1500);
        saveTimersRef.current[questionId] = setTimeout(() => {
          delete saveTimersRef.current[questionId];
          const latestVal = queuedAnswersRef.current[questionId];
          if (latestVal !== undefined) {
            sendAnswerToServer(questionId, latestVal, retryCount + 1);
          }
        }, retryDelayMs);
      }
    } finally {
      pendingSavesRef.current = Math.max(0, pendingSavesRef.current - 1);
      if (
        pendingSavesRef.current === 0 &&
        Object.keys(saveTimersRef.current).length === 0 &&
        Object.keys(queuedAnswersRef.current).length === 0
      ) {
        setSavingAnswer(false);
      }
    }
  }, []);

  const flushPendingAnswers = useCallback(async () => {
    const entries = Object.entries(queuedAnswersRef.current);
    for (const [qid] of entries) {
      if (saveTimersRef.current[qid]) {
        clearTimeout(saveTimersRef.current[qid]);
        delete saveTimersRef.current[qid];
      }
    }
    if (entries.length > 0) {
      await Promise.all(entries.map(([qid, val]) => sendAnswerToServer(qid, val, 0)));
    }
  }, [sendAnswerToServer]);

  // Kirim ulang otomatis semua jawaban tertunda begitu sinyal internet HP siswa kembali online
  useEffect(() => {
    if (step !== "exam") return;
    const handleOnline = () => {
      flushPendingAnswers();
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [step, flushPendingAnswers]);

  // Simpan Jawaban Soal (backup instan ke localStorage + debounce singkat ke server)
  const handleSelectAnswer = (questionId: string, value: number | string | number[]) => {
    setAnswers((prev) => {
      const next = { ...prev, [questionId]: value };
      writeLocalBackup(session?.sessionId, next);
      return next;
    });
    queuedAnswersRef.current[questionId] = value;
    setSavingAnswer(true);

    if (saveTimersRef.current[questionId]) {
      clearTimeout(saveTimersRef.current[questionId]);
    }
    const delayMs = typeof value === "string" ? 800 : 150;
    saveTimersRef.current[questionId] = setTimeout(() => {
      delete saveTimersRef.current[questionId];
      sendAnswerToServer(questionId, value);
    }, delayMs);
  };

  // Submit Buka Kunci Penalti
  const handleUnlockSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError(null);
    setUnlockLoading(true);

    let res: any;
    try {
      res = await withOverloadRetry(
        () => studentUnlockFn({ data: { token: unlockTokenInput } }),
        3
      );
    } catch {
      setUnlockLoading(false);
      setUnlockError("Server sedang sibuk. Silakan coba klik Buka Kunci sekali lagi.");
      return;
    }
    setUnlockLoading(false);

    if (!res.success) {
      if (res.sessionInvalidated) {
        resetSessionToLogin(res.error || "Sesi ujian telah berakhir karena jadwal ujian atau akun dihapus.");
        return;
      }
      setUnlockError(res.error || "Token pembuka salah.");
      return;
    }

    setIsLocked(false);
    setUnlockTokenInput("");
    await requestFullscreen();
    if (!document.fullscreenElement) {
      setNeedsFullscreenReenter(true);
    } else {
      setNeedsFullscreenReenter(false);
    }
  };

  // Selesai Ujian (manual maupun otomatis saat waktu habis)
  const handleFinishExam = async (isAuto = false) => {
    if (isFinishingRef.current) return;
    isFinishingRef.current = true;
    setFinishingExam(true);
    try {
      // Pastikan semua jawaban yang masih antre di debounce / localStorage tersimpan ke server sebelum dinilai.
      // Saat auto-finish, beri batas waktu flush maks 2.5 detik lalu sebar submit dengan jitter acak 0-15 detik
      // agar 300-500 siswa tetap di bawah batas Entry Processes (HTTP 508) pada shared hosting.
      if (isAuto) {
        await Promise.race([
          flushPendingAnswers().catch(() => {}),
          new Promise<void>((resolve) => setTimeout(resolve, 2500)),
        ]);
        const submitJitterMs = Math.floor(Math.random() * 15_000);
        if (submitJitterMs > 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, submitJitterMs));
        }
      } else {
        await flushPendingAnswers();
      }

      // Jika masih ada jawaban yang gagal terkirim karena HP benar-benar offline (dan bukan auto-finish waktu habis),
      // hentikan sementara agar ujian tidak dinilai dengan jawaban kosong!
      if (!isAuto && Object.keys(queuedAnswersRef.current).length > 0 && !autoFinishTriggered.current) {
        isFinishingRef.current = false;
        showError(
          "Koneksi Internet Terputus",
          "Beberapa jawaban belum terkirim ke server. Pastikan koneksi internet aktif lalu klik Selesai kembali. Jawaban Anda tetap aman tersimpan di perangkat."
        );
        return;
      }

      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          await document.exitFullscreen().catch(() => { });
        }
      } catch { }

      // Retry otomatis hingga 5x dengan jitter acak jika terkena limit koneksi hosting (HTTP 508/503) baik saat auto maupun manual
      let res: any = null;
      const maxAttempts = 5;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          res = await studentFinishFn();
          if (res?.success) break;
        } catch (finErr) {
          res = null;
          if (!isAuto && !isTransientOverloadError(finErr) && attempt >= 1) {
            break;
          }
        }
        if (attempt < maxAttempts - 1) {
          const backoffMs = 1200 + attempt * 1000 + Math.floor(Math.random() * 2000);
          await new Promise((r) => setTimeout(r, backoffMs));
        }
      }

      if (res?.success) {
        // Bersihkan seluruh timer & antrean autosave yang tersisa
        for (const timer of Object.values(saveTimersRef.current)) {
          clearTimeout(timer);
        }
        saveTimersRef.current = {};
        queuedAnswersRef.current = {};
        setSavingAnswer(false);
        setIsLocked(false);
        setWarningOpen(false);
        setShowFinishedReview(false);
        reviewLoadedRef.current = false;
        clearLocalBackup(session?.sessionId);

        // Langsung tampilkan nilai dari respons studentFinishFn tanpa memicu 500 request getStudentSessionFn serentak!
        // Kunci jawaban & riwayat soal dimuat secara lazy hanya saat siswa menekan "Lihat Riwayat Jawaban".
        setSession((prev: any) => ({
          ...prev,
          status: "finished",
          mc_correct: res.mcCorrect,
          mc_total: res.mcTotal,
          mcCorrect: res.mcCorrect,
          mcTotal: res.mcTotal,
          final_score: res.score,
          finalScore: res.score,
          scoreBreakdown: res.scoreBreakdown ?? prev?.scoreBreakdown ?? null,
        }));
        setStep("finished");
      } else {
        isFinishingRef.current = false;
        if (isAuto) {
          // Izinkan timer mencoba auto-kumpulkan lagi 5 detik kemudian jika koneksi sempat terputus
          setTimeout(() => {
            autoFinishTriggered.current = false;
          }, 5000);
        } else {
          showError("Gagal Menyelesaikan Ujian", res?.error || "Silakan coba klik Selesai kembali.");
        }
      }
    } catch {
      isFinishingRef.current = false;
      if (isAuto) {
        setTimeout(() => {
          autoFinishTriggered.current = false;
        }, 5000);
      } else {
        showError(
          "Koneksi Internet Terputus",
          "Gagal mengirim hasil ujian ke server. Periksa koneksi internet Anda lalu klik Selesai kembali. Jawaban Anda tetap aman tersimpan di perangkat."
        );
      }
    } finally {
      setFinishingExam(false);
    }
  };

  // Selalu arahkan ref ke closure terbaru agar interval timer tidak memanggil fungsi basi
  handleFinishExamRef.current = handleFinishExam;

  // Keluar / Selesai Sesi
  const handleLogout = async () => {
    for (const timer of Object.values(saveTimersRef.current)) {
      clearTimeout(timer);
    }
    saveTimersRef.current = {};
    queuedAnswersRef.current = {};
    autoFinishTriggered.current = false;
    isFinishingRef.current = false;
    setSavingAnswer(false);
    setIsLocked(false);
    setWarningOpen(false);
    setTimeLeftSeconds(null);
    clearLocalBackup(session?.sessionId);
    await studentLogoutFn();
    setShowFinishedReview(false);
    setLoadingFinishedReview(false);
    reviewLoadedRef.current = false;
    lastQuestionsFingerprintRef.current = null;
    setSession(null);
    setStep("login");
    setNis("");
    setTokenInput("");
    setCurrentIdx(0);
    setAnswers({});
  };

  // Selalu pastikan pengerjaan soal dimulai dari nomor 1 (index 0) saat sesi baru aktif
  useEffect(() => {
    setCurrentIdx(0);
  }, [session?.sessionId]);

  // Jika currentIdx berada di luar rentang soal yang valid, kembalikan ke 0
  const questions = session?.questions || [];
  useEffect(() => {
    if (questions.length > 0 && currentIdx >= questions.length) {
      setCurrentIdx(0);
    }
  }, [questions.length, currentIdx]);

  if (initialLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center">
        <AppLoader label="Memuat sistem ujian…" />
      </main>
    );
  }

  const currentQuestion = questions[currentIdx];
  const mm = timeLeftSeconds != null ? String(Math.floor(timeLeftSeconds / 60)).padStart(2, "0") : "00";
  const ss = timeLeftSeconds != null ? String(timeLeftSeconds % 60).padStart(2, "0") : "00";

  return (
    <main className={`min-h-screen ${step === "exam" ? "select-none" : ""}`}>
      {/* Dialog Peringatan Pelanggaran */}
      <AlertDialog open={warningOpen} onOpenChange={setWarningOpen}>
        <AlertDialogContent className="rounded-3xl border-4 border-destructive bg-card p-6 shadow-pop">
          <AlertDialogHeader>
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
              </svg>
            </div>
            <AlertDialogTitle className="text-center text-xl font-bold text-destructive">
              {isLocked ? "Ujian Terkunci!" : "Peringatan Tata Tertib"}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-center text-base font-medium text-foreground">
              {warningMessage}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-4 sm:justify-center">
            <AlertDialogAction
              onClick={() => {
                setWarningOpen(false);
                if (!isLocked) {
                  requestFullscreen();
                }
              }}
              className="w-full rounded-2xl bg-destructive px-6 py-3 font-bold text-destructive-foreground hover:bg-destructive/90"
            >
              {isLocked ? "Masukkan Token Pembuka" : "Saya Mengerti & Lanjutkan Ujian"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Indikator Floating Autosave Jawaban (tidak menumpuk di header HP) */}
      {step === "exam" && savingAnswer && !finishingExam && (
        <div
          className="pointer-events-none fixed bottom-4 left-1/2 z-40 -translate-x-1/2 animate-in fade-in slide-in-from-bottom-2 duration-150"
          role="status"
          aria-live="polite"
        >
          <span className="inline-flex items-center gap-2.5 rounded-full border-2 border-primary/30 bg-card/95 px-4 py-1.5 text-xs font-bold text-primary shadow-pop backdrop-blur-sm">
            <span className="inline-flex h-4 w-4 items-center justify-center overflow-visible">
              <span className="loader text-primary scale-[0.26]" />
            </span>
            <span>Menyimpan jawaban...</span>
          </span>
        </div>
      )}

      {/* Overlay Loading saat Mengumpulkan / Menyimpan Ujian */}
      {finishingExam && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-background/85 backdrop-blur-sm animate-in fade-in duration-200"
          role="status"
          aria-live="polite"
        >
          <div className="rounded-3xl border-2 border-border bg-card px-10 py-8 shadow-pop">
            <AppLoader label="Menyimpan & menghitung nilai ujian..." className="py-2" />
          </div>
        </div>
      )}

      {/* Header Utama */}
      <header className="border-b-4 border-primary bg-card px-4 py-3">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <img src={logo} alt="Logo Sekolah" className="h-10 w-auto min-w-0 md:h-14" />
          <div className="flex items-center gap-2">
            {step === "login" && (
              <Link to="/auth" className="shrink-0 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
                Portal Guru & Pengawas
              </Link>
            )}
            {session && step !== "login" && (
              <span className="text-sm font-semibold text-muted-foreground hidden sm:inline">
                {session.studentName} ({session.className})
              </span>
            )}
          </div>
        </div>
      </header>

      <div className="px-4 py-6 md:py-10">
        <div className="mx-auto max-w-4xl">
          {/* STEP 1: FORM LOGIN SISWA (NIS & TOKEN) */}
          {step === "login" && (
            <div className="grid gap-8 lg:grid-cols-2 lg:items-center">
              <section className="space-y-4">
                <span className="inline-block rounded-full bg-secondary px-4 py-1 text-sm font-bold text-secondary-foreground">
                  UJIAN SEKOLAH DASAR
                </span>
                <h1 className="text-3xl font-bold leading-tight md:text-5xl">Portal Ujian Siswa</h1>
                <p className="text-muted-foreground">
                  Masukkan Nomor Induk Siswa (NIS) dan kode token dari pengawas ruangan untuk mulai mengerjakan soal.
                </p>
                <img src={hero} alt="Suasana Ujian" className="w-full rounded-3xl shadow-pop max-h-56 object-cover md:max-h-none" />
              </section>

              <section className="rounded-3xl border-2 border-border bg-card p-6 shadow-pop md:p-8">
                <h2 className="text-2xl font-bold">Masuk Ujian</h2>
                <p className="text-sm text-muted-foreground mb-4">Isi NIS dan token sesuai arahan pengawas.</p>

                <form onSubmit={handleLogin} className="space-y-4">
                  <label className="block font-semibold">
                    Nomor Induk Siswa (NIS)
                    <input
                      type="text"
                      required
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      value={nis}
                      onChange={(e) => setNis(e.target.value.replace(/[\s\u00A0\u200B-\u200D\uFEFF]+/g, ""))}
                      placeholder="Contoh: 12345"
                      className="mt-1 w-full rounded-xl border-2 border-input bg-background px-4 py-3 outline-none focus:border-ring uppercase"
                    />
                  </label>

                  <label className="block font-semibold">
                    Token Ujian
                    <input
                      type="text"
                      required
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                      value={tokenInput}
                      onChange={(e) => setTokenInput(e.target.value.replace(/[\s\u00A0\u200B-\u200D\uFEFF]+/g, ""))}
                      placeholder="Masukkan kode token"
                      className="mt-1 w-full rounded-xl border-2 border-input bg-background px-4 py-3 outline-none focus:border-ring uppercase font-mono tracking-widest"
                    />
                  </label>

                  {loginError && <p className="text-sm font-semibold text-destructive">{loginError}</p>}

                  <button
                    disabled={loginLoading || !nis.trim() || !tokenInput.trim()}
                    type="submit"
                    className={`${btn} flex w-full items-center justify-center gap-2 bg-primary text-primary-foreground`}
                  >
                    {loginLoading && (
                      <span className="loader-btn-wrap" aria-hidden="true">
                        <span className="loader-btn" />
                      </span>
                    )}
                    <span>{loginLoading ? "Memverifikasi..." : "Masuk"}</span>
                  </button>
                </form>
              </section>
            </div>
          )}

          {/* STEP 2: TATA TERTIB & PERATURAN */}
          {step === "rules" && session && (
            <div className="rounded-3xl border-2 border-border bg-card p-6 shadow-pop md:p-8 space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4">
                <div>
                  <span className="text-sm font-bold text-accent">Data Peserta</span>
                  <h2 className="text-2xl font-bold mt-1">{session.studentName}</h2>
                  <p className="text-muted-foreground">
                    NIS: <b>{session.nis}</b> · Kelas: <b>{session.className}</b> · Mata Pelajaran: <b>{session.subjectName}</b>
                  </p>
                  {session.room && <p className="text-sm text-muted-foreground">Ruang: {session.room}</p>}
                </div>
                {timeLeftSeconds != null && (
                  <span
                    className={`rounded-full px-4 py-1.5 font-bold text-xs sm:text-sm font-mono whitespace-nowrap shrink-0 ${
                      timeLeftSeconds < 300
                        ? "bg-destructive text-destructive-foreground animate-pulse"
                        : "bg-secondary text-secondary-foreground"
                    }`}
                  >
                    Sisa Waktu: {mm}:{ss}
                  </span>
                )}
              </div>

              <div>
                <h3 className="text-xl font-bold mb-3">Petunjuk Pengerjaan</h3>
                <ul className="space-y-3">
                  {[
                    timeLeftSeconds != null && timeLeftSeconds < session.durationMinutes * 60
                      ? `Durasi ujian ${session.durationMinutes} menit (sisa waktu mengikuti jadwal saat ini: ${mm}:${ss}).`
                      : `Waktu pengerjaan adalah ${session.durationMinutes} menit.`,
                    "Ujian berlangsung dalam mode layar penuh.",
                    "Jangan keluar dari layar penuh, menutup jendela, atau berpindah tab.",
                    "Ujian akan otomatis terkunci jika Anda berpindah halaman.",
                    "Jika layar terkunci, lapor ke pengawas ruangan untuk membukanya kembali.",
                    " Setiap jawaban yang Anda pilih akan langsung tersimpan otomatis.",
                    "Periksa kembali seluruh jawaban sebelum mengumpulkan ujian.",
                  ].map((rule, idx) => (
                    <li key={idx} className="flex gap-3 rounded-xl bg-muted p-3 text-sm">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-secondary font-bold text-secondary-foreground text-xs">
                        {idx + 1}
                      </span>
                      <span>{rule}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex gap-3">
                <button onClick={handleLogout} className={`${btn} border-2 border-border bg-card`}>
                  Keluar
                </button>
                <button onClick={handleStartExam} className={`${btn} flex-1 bg-accent text-accent-foreground`}>
                  Mulai Kerjakan
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: HALAMAN PENGERJAAN SOAL */}
          {step === "exam" && session && (
            <div>
              {/* MODAL WAJIB LAYAR PENUH SETELAH BUKA KUNCI */}
              {!isLocked && needsFullscreenReenter && !document.fullscreenElement && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/95 backdrop-blur-md p-4">
                  <div className="max-w-md w-full rounded-3xl border-4 border-primary bg-card p-6 shadow-pop text-center space-y-4 animate-in fade-in zoom-in-95">
                    <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 3.75v4.5m0-4.5h4.5m-4.5 0L9 9M3.75 20.25v-4.5m0 4.5h4.5m-4.5 0L9 15M20.25 3.75h-4.5m4.5 0v4.5m0-4.5L15 9m5.25 11.25h-4.5m4.5 0v-4.5m0 4.5L15 15" />
                      </svg>
                    </div>
                    <h2 className="text-2xl font-bold text-foreground">Kembali ke Layar Penuh</h2>
                    <p className="text-sm text-muted-foreground">
                      Kunci ujian telah dibuka. Anda wajib kembali ke mode Layar Penuh (Full Screen) untuk melanjutkan pengerjaan soal.
                    </p>
                    <button
                      type="button"
                      onClick={async () => {
                        await requestFullscreen();
                        if (document.fullscreenElement) {
                          setNeedsFullscreenReenter(false);
                        }
                      }}
                      className="w-full py-3 px-6 rounded-2xl bg-primary text-primary-foreground font-bold shadow-md hover:opacity-90 transition-all cursor-pointer"
                    >
                      Masuk ke Layar Penuh & Lanjutkan
                    </button>
                  </div>
                </div>
              )}
              {/* MODAL / LAYAR TERKUNCI (PENALTI KECURANGAN) */}
              {isLocked ? (
                <div className="rounded-3xl border-4 border-destructive bg-card p-6 shadow-pop text-center space-y-4 my-8">
                  <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                    <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
                    </svg>
                  </div>
                  <h2 className="text-2xl font-bold text-destructive">Ujian Terkunci</h2>
                  <p className="text-muted-foreground max-w-lg mx-auto">
                    Anda keluar dari layar ujian atau berpindah halaman. Lapor ke <b>Pengawas Ruangan</b> untuk membuka kembali layar ujian, atau masukkan kode pembuka di bawah:
                  </p>

                  <div className="flex items-center justify-center gap-2 rounded-xl bg-muted/60 py-2 px-4 max-w-md mx-auto text-xs text-muted-foreground font-medium">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                    Menunggu pengawas membuka kunci...
                  </div>

                  <form onSubmit={handleUnlockSession} className="max-w-md mx-auto space-y-3 pt-2">
                    <input
                      type="text"
                      required
                      value={unlockTokenInput}
                      onChange={(e) => setUnlockTokenInput(e.target.value)}
                      placeholder="Kode Pembuka dari Pengawas"
                      className="w-full text-center text-xl font-mono uppercase tracking-widest rounded-xl border-2 border-input bg-background px-4 py-3 outline-none focus:border-ring"
                    />
                    {unlockError && <p className="text-sm font-semibold text-destructive">{unlockError}</p>}
                    <button
                      type="submit"
                      disabled={unlockLoading || !unlockTokenInput.trim()}
                      className={`${btn} w-full bg-destructive text-destructive-foreground`}
                    >
                      {unlockLoading ? "Memeriksa..." : "Buka Kunci"}
                    </button>
                  </form>
                </div>
              ) : (
                <div className="rounded-3xl border-2 border-border bg-card p-6 shadow-pop md:p-8 space-y-6">
                  {/* Top Bar Ujian */}
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b pb-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        {currentQuestion && (
                          <span className="inline-block rounded-full bg-accent px-3 py-0.5 text-xs font-bold uppercase tracking-wide text-accent-foreground">
                            {{ pg: "Pilihan Ganda", mc: "Multiple Choice", esai: "Esai", kategori: "Kategori" }[currentQuestion.kind as string] ?? "Soal"}
                          </span>
                        )}
                        <span className="text-xs text-muted-foreground truncate">
                          {session.subjectName} · {session.className}
                        </span>
                      </div>
                      <h2 className="text-xl font-bold leading-tight">
                        Soal {currentIdx + 1} dari {questions.length}
                      </h2>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                      {/* Kontrol Zoom In / Zoom Out (berfungsi di mode fullscreen maupun mobile) */}
                      <div
                        className="inline-flex items-center rounded-full border-2 border-border bg-muted/50 p-0.5 text-xs font-bold shrink-0"
                        title="Perbesar / perkecil tampilan soal (Ctrl + / Ctrl -)"
                      >
                        <button
                          type="button"
                          onClick={zoomOut}
                          disabled={examZoom <= 70}
                          className="h-7 w-7 rounded-full hover:bg-card disabled:opacity-40 transition flex items-center justify-center"
                          aria-label="Perkecil tampilan"
                        >
                          −
                        </button>
                        <button
                          type="button"
                          onClick={resetZoom}
                          className="px-2 h-7 rounded-full hover:bg-card transition font-mono text-[11px] whitespace-nowrap"
                          title="Reset ukuran ke 100%"
                        >
                          {examZoom}%
                        </button>
                        <button
                          type="button"
                          onClick={zoomIn}
                          disabled={examZoom >= 160}
                          className="h-7 w-7 rounded-full hover:bg-card disabled:opacity-40 transition flex items-center justify-center"
                          aria-label="Perbesar tampilan"
                        >
                          +
                        </button>
                      </div>
                      <span className={`rounded-full px-3.5 py-1.5 font-bold text-xs sm:text-sm font-mono whitespace-nowrap shrink-0 ${timeLeftSeconds != null && timeLeftSeconds < 300 ? "bg-destructive text-destructive-foreground animate-pulse" : "bg-secondary text-secondary-foreground"}`}>
                        Sisa Waktu: {mm}:{ss}
                      </span>
                    </div>
                  </div>

                  {/* Navigasi Nomor Soal */}
                  <div className="flex flex-wrap gap-1.5">
                    {questions.map((q: any, i: number) => {
                      const ans = answers[q.id];
                      const answered =
                        ans !== undefined &&
                        ans !== null &&
                        (Array.isArray(ans)
                          ? q.kind === "kategori"
                            ? ans.some((x: any) => x !== null && x !== -1 && x !== undefined)
                            : ans.length > 0
                          : String(ans).trim() !== "");
                      return (
                        <button
                          key={q.id}
                          onClick={() => setCurrentIdx(i)}
                          className={`h-8 w-8 text-xs font-bold rounded-lg border-2 transition ${i === currentIdx
                            ? "border-accent bg-accent text-accent-foreground"
                            : answered
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-card text-foreground"
                            }`}
                        >
                          {i + 1}
                        </button>
                      );
                    })}
                  </div>

                  {/* Konten Soal */}
                  {currentQuestion ? (
                    <div className="space-y-4 overflow-x-auto" style={{ zoom: `${examZoom}%` } as any}>
                      <div lang="id" className="question-prose text-xl md:text-2xl font-medium leading-relaxed">
                        <MathRenderer text={currentQuestion.question} />
                      </div>

                      {/* Lampiran Gambar Soal (Jika ada) */}
                      {currentQuestion.image_url && (
                        <div className="overflow-hidden rounded-2xl border-2 border-border bg-card p-3 flex justify-center max-h-[460px] md:max-h-[520px] shadow-sm">
                          <img
                            src={currentQuestion.image_url}
                            alt="Lampiran Soal"
                            className="max-h-[440px] md:max-h-[500px] max-w-full w-auto object-contain rounded-xl"
                          />
                        </div>
                      )}

                      {currentQuestion.kind === "esai" ? (
                        <textarea
                          rows={6}
                          value={(answers[currentQuestion.id] as string) || ""}
                          onChange={(e) => handleSelectAnswer(currentQuestion.id, e.target.value)}
                          placeholder="Tuliskan jawaban esai Anda di sini…"
                          className="w-full rounded-2xl border-2 border-input bg-background p-4 outline-none focus:border-ring text-base"
                        />
                      ) : currentQuestion.kind === "kategori" ? (
                        <div className="space-y-3">
                          <p className="text-xs font-semibold text-muted-foreground bg-muted/40 p-2.5 rounded-xl border border-border">
                            <b>Soal Kategori:</b> Pilihlah satu kategori yang tepat untuk setiap baris pernyataan di bawah ini.
                          </p>
                          <div className="overflow-x-auto rounded-2xl border-2 border-border bg-card shadow-sm">
                            <table className="w-full border-collapse text-left text-sm">
                              <thead>
                                <tr className="border-b border-border bg-muted/60 text-xs font-bold text-foreground">
                                  <th className="p-3 w-12 text-center">No.</th>
                                  <th className="p-3">Pernyataan</th>
                                  {(currentQuestion.categories || ["Benar", "Salah"]).map((cat: string, catIdx: number) => (
                                    <th key={catIdx} className="p-3 text-center w-28 sm:w-32">
                                      {cat}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border">
                                {(currentQuestion.options || []).map((stmt: string, sIdx: number) => {
                                  const currentChoices = Array.isArray(answers[currentQuestion.id])
                                    ? (answers[currentQuestion.id] as number[])
                                    : [];
                                  const selectedCat = currentChoices[sIdx];
                                  const cats = currentQuestion.categories || ["Benar", "Salah"];

                                  return (
                                    <tr key={sIdx} className="hover:bg-muted/20 transition">
                                      <td className="p-3 text-center font-bold text-muted-foreground text-xs">
                                        {sIdx + 1}.
                                      </td>
                                      <td className="p-3 font-medium text-foreground whitespace-pre-wrap">
                                        <MathRenderer text={stmt} />
                                      </td>
                                      {cats.map((cat: string, cIdx: number) => {
                                        const isChosen = selectedCat === cIdx;
                                        const handlePick = () => {
                                          const next = [...currentChoices];
                                          while (next.length < (currentQuestion.options?.length || 0)) {
                                            next.push(-1);
                                          }
                                          next[sIdx] = cIdx;
                                          handleSelectAnswer(currentQuestion.id, next);
                                        };

                                        return (
                                          <td key={cIdx} className="p-3 text-center align-middle">
                                            <button
                                              type="button"
                                              onClick={handlePick}
                                              className={`mx-auto flex h-9 w-9 items-center justify-center rounded-xl border-2 transition font-bold text-xs ${isChosen
                                                ? "border-primary bg-primary text-primary-foreground shadow-sm scale-105"
                                                : "border-muted-foreground/30 bg-background hover:border-primary/60 text-transparent hover:text-muted-foreground/40"
                                                }`}
                                              title={`Pilih ${cat} untuk pernyataan ${sIdx + 1}`}
                                            >
                                              {isChosen ? "✓" : "○"}
                                            </button>
                                          </td>
                                        );
                                      })}
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ) : currentQuestion.kind === "mc" ? (
                        <div className="space-y-3">
                          <p className="text-xs font-semibold text-muted-foreground bg-muted/40 p-2.5 rounded-xl border border-border">
                            <b>Pilihan Ganda Kompleks:</b> Anda dapat memilih lebih dari satu jawaban yang benar.
                          </p>
                          <div className="grid gap-2">
                            {(currentQuestion.options || []).map((opt: string, optIdx: number) => {
                              const selectedList = (answers[currentQuestion.id] as number[]) || [];
                              const isChecked = selectedList.includes(optIdx);
                              const optImg = (currentQuestion as any).option_images?.[optIdx];

                              const toggleMulti = () => {
                                const next = isChecked
                                  ? selectedList.filter((idx) => idx !== optIdx)
                                  : [...selectedList, optIdx].sort((a, b) => a - b);
                                handleSelectAnswer(currentQuestion.id, next);
                              };

                              return (
                                <button
                                  key={optIdx}
                                  type="button"
                                  onClick={toggleMulti}
                                  className={`${chip(isChecked)} flex flex-wrap items-center gap-3 text-left`}
                                >
                                  <div
                                    className={`h-6 w-6 rounded-lg border-2 flex items-center justify-center font-bold text-sm shrink-0 transition ${isChecked
                                      ? "border-primary bg-primary text-primary-foreground shadow-sm"
                                      : "border-muted-foreground/50 bg-background hover:border-primary"
                                      }`}
                                  >
                                    {isChecked ? "✓" : ""}
                                  </div>
                                  {optImg && (
                                    <img
                                      src={optImg}
                                      alt="Lampiran Opsi"
                                      className="h-24 w-24 sm:h-32 sm:w-32 object-contain rounded-xl border border-border bg-card p-1.5 shrink-0"
                                    />
                                  )}
                                  <span className="flex-1">
                                    <MathRenderer text={opt} />
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ) : (
                        <div className="grid gap-2">
                          {(currentQuestion.options || []).map((opt: string, optIdx: number) => {
                            const isSelected = answers[currentQuestion.id] === optIdx;
                            const optImg = (currentQuestion as any).option_images?.[optIdx];
                            return (
                              <button
                                key={optIdx}
                                onClick={() => handleSelectAnswer(currentQuestion.id, optIdx)}
                                className={`${chip(isSelected)} flex flex-wrap items-center gap-3 text-left`}
                              >
                                <span className="font-bold">{String.fromCharCode(65 + optIdx)}.</span>
                                {optImg && (
                                  <img
                                    src={optImg}
                                    alt={`Pilihan ${String.fromCharCode(65 + optIdx)}`}
                                    className="h-24 w-24 sm:h-32 sm:w-32 object-contain rounded-xl border border-border bg-card p-1.5 shrink-0"
                                  />
                                )}
                                <span className="flex-1">
                                  <MathRenderer text={opt} />
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-muted-foreground">Belum ada soal pada ujian ini.</p>
                  )}

                  {/* Navigasi Bawah */}
                  <div className="flex gap-3 pt-4 border-t">
                    <button
                      disabled={currentIdx === 0}
                      onClick={() => setCurrentIdx(currentIdx - 1)}
                      className={`${btn} border-2 border-border bg-card`}
                    >
                      Sebelumnya
                    </button>

                    {currentIdx < questions.length - 1 ? (
                      <button
                        onClick={() => setCurrentIdx(currentIdx + 1)}
                        className={`${btn} flex-1 bg-primary text-primary-foreground`}
                      >
                        Berikutnya
                      </button>
                    ) : (
                      <button
                        onClick={async () => {
                          const confirmed = await showConfirm(
                            "Kumpulkan Jawaban?",
                            "Pastikan semua soal sudah diperiksa sebelum mengumpulkan ujian.",
                            "Ya, Kumpulkan",
                            "Periksa Lagi"
                          );
                          if (confirmed) {
                            handleFinishExam(false);
                          }
                        }}
                        className={`${btn} flex-1 bg-accent text-accent-foreground`}
                      >
                        Kumpulkan Ujian
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 4: SELESAI UJIAN (NILAI LANGSUNG MUNCUL) */}
          {step === "finished" && (
            <div className="rounded-3xl border-2 border-border bg-card p-6 shadow-pop md:p-8 text-center space-y-6">
              <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
                <svg className="w-12 h-12" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <h2 className="text-3xl font-bold">Ujian Selesai</h2>
              <p className="text-muted-foreground">
                Terima kasih, <b>{session?.studentName}</b>. Jawaban Anda telah tersimpan.
              </p>

              <div className="mx-auto flex h-32 w-32 items-center justify-center rounded-full bg-secondary text-4xl font-bold text-secondary-foreground shadow-pop font-display">
                {session?.final_score != null
                  ? session.final_score
                  : session?.finalScore != null
                    ? session.finalScore
                    : "—"}
              </div>

              <div className="space-y-2 text-sm font-semibold">
                {(session?.mc_total || session?.mcTotal) ? (
                  <p>
                    Total Poin Objektif: <b>{session.mc_correct ?? session.mcCorrect ?? 0}</b> dari <b>{session.mc_total ?? session.mcTotal}</b> poin
                  </p>
                ) : null}
                <p className="text-muted-foreground text-xs">
                  {session?.final_score != null || session?.finalScore != null
                    ? "Nilai akhir telah dihitung otomatis."
                    : "Soal esai akan dinilai oleh guru. Nilai akhir akan muncul setelah penilaian selesai."}
                </p>

                {/* Rincian Nilai Transparan per Jenis Soal */}
                {(() => {
                  const bd: ScoreBreakdown | null =
                    session?.scoreBreakdown ||
                    session?.score_breakdown ||
                    (questions.length > 0
                      ? computeScoreBreakdown(questions, answers, session?.essayScores || {}).breakdown
                      : null);
                  if (!bd) return null;
                  const items = [
                    bd.pg && {
                      label: "Pilihan Ganda",
                      score: bd.pg.score,
                      detail: `${bd.pg.correct}/${bd.pg.total} poin (${bd.pg.count} soal)`,
                      color: "border-primary/30 bg-primary/5 text-primary",
                    },
                    bd.mc && {
                      label: "PG Kompleks",
                      score: bd.mc.score,
                      detail: `${bd.mc.correct}/${bd.mc.total} poin (${bd.mc.count} soal)`,
                      color: "border-indigo-500/30 bg-indigo-500/5 text-indigo-700 dark:text-indigo-300",
                    },
                    bd.kategori && {
                      label: "Kategori (B/S)",
                      score: bd.kategori.score,
                      detail: `${bd.kategori.correct}/${bd.kategori.total} poin (${bd.kategori.count} soal)`,
                      color: "border-amber-500/30 bg-amber-500/5 text-amber-700 dark:text-amber-300",
                    },
                    bd.esai && {
                      label: "Esai",
                      score: bd.esai.score,
                      detail: bd.esai.score != null ? `${bd.esai.count} soal dinilai` : `${bd.esai.count} soal (menunggu guru)`,
                      color: "border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300",
                    },
                  ].filter(Boolean) as { label: string; score: number | null; detail: string; color: string }[];

                  if (items.length === 0) return null;
                  return (
                    <div className="pt-3 text-left">
                      <p className="text-xs font-bold text-muted-foreground mb-2 text-center">
                        Rincian Nilai per Jenis Soal:
                      </p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {items.map((it) => (
                          <div key={it.label} className={`rounded-2xl border p-3 flex items-center justify-between gap-2 ${it.color}`}>
                            <div>
                              <p className="text-xs font-bold">{it.label}</p>
                              <p className="text-[11px] opacity-80 font-normal">{it.detail}</p>
                            </div>
                            <span className="text-xl font-black font-display">
                              {it.score != null ? it.score : "—"}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Tombol Lihat Riwayat Pengerjaan Soal (lazy-load kunci jawaban agar tidak membebani server saat submit massal) */}
              {questions.length > 0 && (
                <div className="pt-2">
                  <button
                    type="button"
                    disabled={loadingFinishedReview}
                    onClick={async () => {
                      if (showFinishedReview) {
                        setShowFinishedReview(false);
                        return;
                      }
                      const hasKeys =
                        reviewLoadedRef.current ||
                        questions.some(
                          (q: any) =>
                            (q.kind === "pg" && q.answer !== undefined) ||
                            ((q.kind === "mc" || q.kind === "kategori") && Array.isArray(q.answers))
                        );
                      if (!hasKeys) {
                        setLoadingFinishedReview(true);
                        try {
                          const freshRes = await withOverloadRetry(() => getStudentSessionFn(), 3);
                          if (freshRes?.sessionInfo) {
                            reviewLoadedRef.current = true;
                            setSession(freshRes.sessionInfo);
                            setAnswers(freshRes.sessionInfo.answers || {});
                          }
                        } catch (err) {
                          console.warn("Gagal memuat riwayat kunci jawaban:", err);
                        } finally {
                          setLoadingFinishedReview(false);
                        }
                      }
                      setShowFinishedReview(true);
                    }}
                    className="inline-flex items-center gap-2 rounded-2xl border-2 border-primary bg-primary/10 px-5 py-2.5 text-sm font-bold text-primary transition hover:bg-primary/20 shadow-sm disabled:opacity-60"
                  >
                    <span>
                      {loadingFinishedReview
                        ? "Memuat Riwayat Jawaban..."
                        : showFinishedReview
                          ? "Tutup Riwayat Jawaban"
                          : "Lihat Riwayat Jawaban"}
                    </span>
                    {!loadingFinishedReview && <span>{showFinishedReview ? "▲" : "▼"}</span>}
                  </button>
                </div>
              )}

              {/* Komponen Riwayat Pengerjaan & Koreksi untuk Siswa */}
              {showFinishedReview && (
                <div className="text-left space-y-4 pt-4 border-t border-border">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-sm text-foreground">
                      Riwayat Jawaban ({questions.length} Soal)
                    </h3>
                    <span className="text-[11px] text-muted-foreground font-semibold">
                      Hanya Baca
                    </span>
                  </div>

                  <div className="space-y-3 max-h-[550px] overflow-y-auto pr-1">
                    {questions.map((q: any, idx: number) => {
                      const studentAns = answers[q.id];
                      const isPG = q.kind === "pg";
                      const isMC = q.kind === "mc";
                      const isKategori = q.kind === "kategori";
                      const isEsai = q.kind === "esai";

                      let isAnswered = false;
                      let isCorrect = false;
                      let isPartial = false;
                      let isWrong = false;
                      let isBlank = false;
                      let mcEarnedFraction = 0;
                      let mcCorrectCount = 0;
                      let mcKeyCount = 0;
                      let katCorrectCount = 0;
                      let katTotalCount = 0;

                      if (isPG) {
                        isAnswered = studentAns !== undefined && studentAns !== null && studentAns !== "";
                        isCorrect = isAnswered && q.answer !== undefined && Number(studentAns) === Number(q.answer);
                        isWrong = isAnswered && q.answer !== undefined && Number(studentAns) !== Number(q.answer);
                        isBlank = !isAnswered;
                      } else if (isMC) {
                        const ansList = Array.isArray(studentAns) ? studentAns : [];
                        isAnswered = ansList.length > 0;
                        if (isAnswered && Array.isArray(q.answers) && q.answers.length > 0) {
                          const studentSet = new Set(ansList.map((n: any) => Number(n)));
                          const keySet = new Set(q.answers.map((n: any) => Number(n)));
                          mcKeyCount = keySet.size;

                          let correctPicks = 0;
                          let wrongPicks = 0;
                          studentSet.forEach((val) => {
                            if (keySet.has(val)) correctPicks += 1;
                            else wrongPicks += 1;
                          });
                          mcCorrectCount = correctPicks;
                          const netPicks = Math.max(0, correctPicks - wrongPicks);
                          mcEarnedFraction = netPicks / keySet.size;

                          if (mcEarnedFraction >= 0.999 && studentSet.size === keySet.size) {
                            isCorrect = true;
                          } else if (mcEarnedFraction > 0) {
                            isPartial = true;
                          } else {
                            isWrong = true;
                          }
                        } else {
                          isWrong = isAnswered;
                          isBlank = !isAnswered;
                        }
                      } else if (isKategori) {
                        katTotalCount = Array.isArray(q.options) ? q.options.length : 0;
                        const ansList = Array.isArray(studentAns) ? studentAns : [];
                        const hasAns = ansList.some((x: any) => x !== null && x !== -1 && x !== undefined);
                        isAnswered = hasAns;
                        if (!hasAns) {
                          isBlank = true;
                        } else if (Array.isArray(q.answers)) {
                          for (let i = 0; i < q.answers.length; i++) {
                            const choice = ansList[i];
                            if (choice !== undefined && choice !== null && Number(choice) === Number(q.answers[i])) {
                              katCorrectCount++;
                            }
                          }
                          if (katCorrectCount === katTotalCount && katTotalCount > 0) {
                            isCorrect = true;
                          } else if (katCorrectCount > 0) {
                            isPartial = true;
                          } else {
                            isWrong = true;
                          }
                        } else {
                          isWrong = true;
                        }
                      }

                      return (
                        <div
                          key={q.id}
                          className={`rounded-2xl border p-4 text-xs transition ${isPG || isMC || isKategori
                            ? isCorrect
                              ? "border-emerald-500/50 bg-emerald-50/40 dark:bg-emerald-950/20"
                              : isPartial
                                ? "border-sky-500/50 bg-sky-50/40 dark:bg-sky-950/20"
                                : isWrong
                                  ? "border-red-500/50 bg-red-50/40 dark:bg-red-950/20"
                                  : "border-amber-500/50 bg-amber-50/40 dark:bg-amber-950/20"
                            : "border-border bg-muted/20"
                            }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="font-bold text-foreground">
                              Nomor {idx + 1}{" "}
                              <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                                ({isPG ? "Pilihan Ganda" : isMC ? "Multiple Choice" : isKategori ? "Kategori" : "Esai"})
                              </span>
                            </span>
                            <div>
                              {(isPG || isMC) && (
                                <>
                                  {isCorrect && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-0.5 font-bold text-white text-[11px]">
                                      ✓ Benar
                                    </span>
                                  )}
                                  {isPartial && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2 py-0.5 font-bold text-white text-[11px]">
                                      ◑ Sebagian Benar ({mcCorrectCount}/{mcKeyCount} opsi)
                                    </span>
                                  )}
                                  {isWrong && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2 py-0.5 font-bold text-white text-[11px]">
                                      ✕ Salah
                                    </span>
                                  )}
                                  {isBlank && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-2 py-0.5 font-bold text-white text-[11px]">
                                      — Tidak Dijawab
                                    </span>
                                  )}
                                </>
                              )}
                              {isKategori && (
                                <>
                                  {isCorrect && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-0.5 font-bold text-white text-[11px]">
                                      ✓ Benar ({katCorrectCount}/{katTotalCount} baris)
                                    </span>
                                  )}
                                  {isPartial && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2 py-0.5 font-bold text-white text-[11px]">
                                      ◑ Sebagian Benar ({katCorrectCount}/{katTotalCount} baris)
                                    </span>
                                  )}
                                  {isWrong && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2 py-0.5 font-bold text-white text-[11px]">
                                      ✕ Salah ({katCorrectCount}/{katTotalCount} baris)
                                    </span>
                                  )}
                                  {isBlank && (
                                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-2 py-0.5 font-bold text-white text-[11px]">
                                      — Tidak Dijawab
                                    </span>
                                  )}
                                </>
                              )}
                              {isEsai && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-secondary text-secondary-foreground px-2 py-0.5 font-bold text-[11px]">
                                  {session?.essayScores?.[q.id] != null
                                    ? `Nilai: ${session.essayScores[q.id]} / 100`
                                    : "Menunggu Penilaian Guru"}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="font-medium text-foreground whitespace-pre-wrap mb-2">
                            <MathRenderer text={q.question} />
                          </div>

                          {q.image_url && (
                            <div className="overflow-hidden rounded-xl border border-border bg-background p-2 flex justify-center max-h-44 my-2">
                              <img
                                src={q.image_url}
                                alt="Lampiran Soal"
                                className="max-h-44 w-auto object-contain rounded-lg"
                              />
                            </div>
                          )}

                          {/* Tampilan Opsi PG & MC */}
                          {(isPG || isMC) && Array.isArray(q.options) && (
                            <div className="mt-2 space-y-1.5 pt-1">
                              {q.options.map((optText: string, optIdx: number) => {
                                const optLetter = String.fromCharCode(65 + optIdx);
                                const isSelectedByStudent = isPG
                                  ? isAnswered && Number(studentAns) === optIdx
                                  : isAnswered && Array.isArray(studentAns) && studentAns.map(Number).includes(optIdx);
                                const isTheKey = isPG
                                  ? q.answer !== undefined && Number(q.answer) === optIdx
                                  : Array.isArray(q.answers) && q.answers.map(Number).includes(optIdx);

                                let optStyle = "border-border bg-background/60 text-muted-foreground";
                                if (isTheKey) {
                                  optStyle = "border-emerald-500 bg-emerald-100/70 text-emerald-950 font-bold dark:bg-emerald-900/40 dark:text-emerald-200";
                                } else if (isSelectedByStudent && !isTheKey) {
                                  optStyle = "border-red-500 bg-red-100/70 text-red-950 font-semibold line-through dark:bg-red-900/40 dark:text-red-200";
                                }

                                return (
                                  <div
                                    key={optIdx}
                                    className={`flex items-start gap-2.5 rounded-xl border px-3 py-2 ${optStyle}`}
                                  >
                                    {isMC ? (
                                      <div
                                        className={`h-5 w-5 rounded-md border-2 flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 ${isSelectedByStudent
                                          ? "border-current bg-current/10"
                                          : "border-muted-foreground/40"
                                          }`}
                                      >
                                        {isSelectedByStudent ? "✓" : ""}
                                      </div>
                                    ) : (
                                      <span className="font-bold shrink-0">{optLetter}.</span>
                                    )}
                                    <span className="flex-1 whitespace-pre-wrap">
                                      <MathRenderer text={optText} />
                                    </span>
                                    <div className="flex items-center gap-1 shrink-0 font-bold text-[10px]">
                                      {isSelectedByStudent && (
                                        <span className="rounded bg-primary/20 text-primary px-1.5 py-0.5">
                                          Pilihan Anda
                                        </span>
                                      )}
                                      {isTheKey && (
                                        <span className="rounded bg-emerald-600 text-white px-1.5 py-0.5">
                                          Kunci Benar
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* Tampilan Soal Kategori Review */}
                          {isKategori && Array.isArray(q.options) && (
                            <div className="mt-3 overflow-x-auto rounded-xl border border-border">
                              <table className="w-full border-collapse text-left text-xs">
                                <thead>
                                  <tr className="border-b border-border bg-muted/50 font-bold">
                                    <th className="p-2 w-8 text-center">No</th>
                                    <th className="p-2">Pernyataan</th>
                                    <th className="p-2 text-center w-28">Pilihan Anda</th>
                                    <th className="p-2 text-center w-28">Kunci Benar</th>
                                    <th className="p-2 text-center w-20">Status</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                  {q.options.map((stmt: string, sIdx: number) => {
                                    const cats = q.categories || ["Benar", "Salah"];
                                    const studentChoiceIdx = Array.isArray(studentAns) && typeof studentAns[sIdx] === "number" ? studentAns[sIdx] : -1;
                                    const keyChoiceIdx = Array.isArray(q.answers) && typeof q.answers[sIdx] === "number" ? q.answers[sIdx] : -1;
                                    const studentChoiceText = studentChoiceIdx !== undefined && studentChoiceIdx >= 0 && studentChoiceIdx < cats.length ? cats[studentChoiceIdx] : "—";
                                    const keyChoiceText = keyChoiceIdx !== undefined && keyChoiceIdx >= 0 && keyChoiceIdx < cats.length ? cats[keyChoiceIdx] : "—";
                                    const isRowCorrect = studentChoiceIdx !== -1 && studentChoiceIdx === keyChoiceIdx;

                                    return (
                                      <tr key={sIdx} className={isRowCorrect ? "bg-emerald-50/40 dark:bg-emerald-950/20" : studentChoiceIdx === -1 ? "" : "bg-red-50/40 dark:bg-red-950/20"}>
                                        <td className="p-2 text-center text-muted-foreground">{sIdx + 1}</td>
                                        <td className="p-2 font-medium">
                                          <MathRenderer text={stmt} />
                                        </td>
                                        <td className={`p-2 text-center font-bold ${studentChoiceIdx === -1 ? "text-muted-foreground" : isRowCorrect ? "text-emerald-700 dark:text-emerald-300" : "text-red-600 dark:text-red-400"}`}>
                                          {studentChoiceText}
                                        </td>
                                        <td className="p-2 text-center font-bold text-emerald-700 dark:text-emerald-300">
                                          {keyChoiceText}
                                        </td>
                                        <td className="p-2 text-center">
                                          {studentChoiceIdx === -1 ? (
                                            <span className="text-amber-600 font-bold text-[10px]">Kosong</span>
                                          ) : isRowCorrect ? (
                                            <span className="text-emerald-600 font-bold text-[11px]">✓</span>
                                          ) : (
                                            <span className="text-red-600 font-bold text-[11px]">✕</span>
                                          )}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {/* Tampilan Jawaban Esai Siswa */}
                          {isEsai && (
                            <div className="mt-2 rounded-xl bg-background p-3 text-xs border border-border">
                              <span className="text-[11px] text-muted-foreground block font-bold mb-1">
                                Jawaban Anda:
                              </span>
                              <p className="font-sans whitespace-pre-wrap text-foreground">
                                {studentAns || <i className="text-muted-foreground">Tidak menjawab</i>}
                              </p>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <button onClick={handleLogout} className={`${btn} w-full bg-primary text-primary-foreground`}>
                Selesai & Keluar
              </button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
