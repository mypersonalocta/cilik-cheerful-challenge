import { useEffect, useRef, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { showWarning } from "@/lib/swal";

// 1.5 jam (1 jam 30 menit) dalam milidetik = 90 menit * 60 detik * 1000 ms = 5.400.000 ms
export const DEFAULT_IDLE_TIMEOUT_MS = 90 * 60 * 1000;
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
 * Jika tidak ada aktivitas mouse, keyboard, touch, scroll selama timeoutMs (default 1.5 jam),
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
        await showWarning(
          "Sesi Berakhir",
          "Anda telah otomatis keluar dari sistem karena tidak ada aktivitas selama 1,5 jam demi keamanan akun."
        );
        window.location.href = "/auth";
      }
    } catch (err) {
      console.error("Gagal melakukan auto-logout:", err);
      window.location.href = "/auth";
    }
  }, [options]);

  const updateActivity = useCallback(() => {
    if (typeof window === "undefined") return;
    localStorage.setItem(LAST_ACTIVITY_KEY, Date.now().toString());
  }, []);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    // Saat layout baru dimount pertama kali, selalu set aktivitas ke saat ini
    // untuk memastikan user yang baru login tidak memicu timeout dari sisa timestamp sebelumnya
    updateActivity();

    const checkTimeout = () => {
      const lastActiveStr = localStorage.getItem(LAST_ACTIVITY_KEY);
      if (!lastActiveStr) {
        updateActivity();
        return;
      }

      const lastActive = parseInt(lastActiveStr, 10);
      if (isNaN(lastActive)) {
        updateActivity();
        return;
      }

      const elapsed = Date.now() - lastActive;
      if (elapsed >= timeoutMs) {
        handleLogout();
      }
    };

    // Throttle update activity agar tidak menulis ke localStorage berulang-ulang setiap pixel mouse move
    let throttleTimer: any = null;
    const onUserActivity = () => {
      if (!throttleTimer) {
        updateActivity();
        throttleTimer = setTimeout(() => {
          throttleTimer = null;
        }, 1000); // maksimal 1x per detik
      }
    };

    // Event listener untuk berbagai aktivitas pengguna
    const events = [
      "mousedown",
      "mousemove",
      "keydown",
      "touchstart",
      "scroll",
      "click",
      "visibilitychange",
    ];

    events.forEach((event) => {
      window.addEventListener(event, onUserActivity, { passive: true });
    });

    // Periksa status idle secara berkala setiap 10 detik
    const intervalId = setInterval(checkTimeout, 10000);

    // Cek juga saat tab menjadi aktif kembali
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
