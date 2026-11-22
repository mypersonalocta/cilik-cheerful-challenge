import { useEffect, useRef, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { showWarning } from "@/lib/swal";

// 15 menit dalam milidetik = 15 menit * 60 detik * 1000 ms = 900.000 ms
export const DEFAULT_IDLE_TIMEOUT_MS = 15 * 60 * 1000;
export const LAST_ACTIVITY_KEY = "app_last_active_timestamp";

/**
 * Reset timestamp aktivitas terakhir ke waktu saat ini.
 * Dipanggil saat pengguna baru saja login agar tidak terkena timeout dari sesi lama.
 */
export function resetLastActivityTimestamp() {
  if (typeof window !== "undefined") {
    localStorage.setItem(LAST_ACTIVITY_KEY, Date.now().toString());
  }
}

/**
 * Hook untuk memonitor aktivitas pengguna.
 * Jika tidak ada aktivitas mouse, keyboard, touch, scroll selama timeoutMs (default 15 menit),
 * maka sesi otomatis di-logout dan diarahkan kembali ke halaman login.
 */
export function useSessionTimeout(options?: {
  timeoutMs?: number;
  onTimeout?: () => void | Promise<void>;
  enabled?: boolean;
}) {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  const enabled = options?.enabled ?? true;
  const isLoggingOutRef = useRef(false);

  const handleLogout = useCallback(async () => {
    if (isLoggingOutRef.current) return;
    isLoggingOutRef.current = true;

    try {
      localStorage.removeItem(LAST_ACTIVITY_KEY);
      if (options?.onTimeout) {
        await options.onTimeout();
      } else {
        await supabase.auth.signOut();
        const hours = Math.round(timeoutMs / (60 * 60 * 1000));
        const durationLabel =
          hours >= 1 && timeoutMs % (60 * 60 * 1000) === 0
            ? `${hours} jam`
            : `${Math.round(timeoutMs / (60 * 1000))} menit`;
        await showWarning(
          "Sesi Berakhir",
          `Sesi login Anda telah habis karena tidak ada aktivitas selama ${durationLabel}. Silakan login kembali.`
        );
        window.location.href = "/auth";
      }
    } catch (err) {
      console.error("Gagal melakukan auto-logout:", err);
      window.location.href = "/auth";
    }
  }, [options, timeoutMs]);

  const updateActivity = useCallback(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem(LAST_ACTIVITY_KEY, Date.now().toString());
  }, []);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    const checkTimeout = () => {
      const lastActiveStr = localStorage.getItem(LAST_ACTIVITY_KEY);
      if (!lastActiveStr) {
        updateActivity();
        return false;
      }

      const lastActive = parseInt(lastActiveStr, 10);
      if (isNaN(lastActive)) {
        updateActivity();
        return false;
      }

      const elapsed = Date.now() - lastActive;
      if (elapsed >= timeoutMs) {
        handleLogout();
        return true;
      }
      return false;
    };

    // Periksa terlebih dahulu saat mount (misalnya ketika user kembali membuka tab setelah > 15 menit)
    // Jika belum kedaluwarsa, baru perbarui timestamp aktivitas ke saat ini.
    if (checkTimeout()) return;
    updateActivity();

    // Throttle update activity agar tidak menulis ke localStorage berulang-ulang setiap pixel mouse move
    let throttleTimer: any = null;
    const onUserActivity = () => {
      if (isLoggingOutRef.current) return;
      if (!throttleTimer) {
        updateActivity();
        throttleTimer = setTimeout(() => {
          throttleTimer = null;
        }, 1000); // maksimal 1x per detik
      }
    };

    // Event listener untuk aktivitas nyata pengguna (tanpa visibilitychange agar kembali ke tab tetap dicek dulu)
    const events = [
      "mousedown",
      "mousemove",
      "keydown",
      "touchstart",
      "scroll",
      "click",
    ];

    events.forEach((event) => {
      window.addEventListener(event, onUserActivity, { passive: true });
    });

    // Periksa status idle secara berkala setiap 10 detik
    const intervalId = setInterval(checkTimeout, 10000);

    // Cek saat tab menjadi aktif kembali (misalnya setelah laptop sleep / pindah tab lama)
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        checkTimeout();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      if (throttleTimer) clearTimeout(throttleTimer);
      clearInterval(intervalId);
      events.forEach((event) => {
        window.removeEventListener(event, onUserActivity);
      });
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [enabled, timeoutMs, handleLogout, updateActivity]);
}
