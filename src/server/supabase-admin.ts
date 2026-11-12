import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

let _adminClient: ReturnType<typeof createClient<Database>> | null = null;

/**
 * Service Role Client khusus Server Side (Bypass RLS)
 * Digunakan untuk:
 * - Autentikasi siswa (NIS & Token)
 * - Autosave jawaban ujian siswa & pinalti lock
 * - Mengambil soal TANPA kunci jawaban ke siswa
 * - Menghitung skor PG otomatis di server saat siswa selesai
 */
export function getSupabaseAdmin() {
  if (_adminClient) return _adminClient;

  const supabaseUrl = process.env["SUPABASE_URL"] || process.env["VITE_SUPABASE_URL"];
  // Gunakan SUPABASE_SERVICE_ROLE_KEY jika ada, jika belum ada fallback ke PUBLISHABLE_KEY agar siswa tetap bisa login
  const key =
    process.env["SUPABASE_SERVICE_ROLE_KEY"] ||
    process.env["SUPABASE_PUBLISHABLE_KEY"] ||
    process.env["VITE_SUPABASE_PUBLISHABLE_KEY"];

  if (!supabaseUrl || !key) {
    throw new Error(
      "SUPABASE_URL dan SUPABASE_PUBLISHABLE_KEY wajib diatur di file .env untuk operasi ujian siswa."
    );
  }

  _adminClient = createClient<Database>(supabaseUrl, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  return _adminClient;
}

