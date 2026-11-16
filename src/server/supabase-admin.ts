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
  const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  const pubKey = process.env["SUPABASE_PUBLISHABLE_KEY"] || process.env["VITE_SUPABASE_PUBLISHABLE_KEY"];

  if (!serviceKey && pubKey) {
    console.warn(
      "[Security Notice] SUPABASE_SERVICE_ROLE_KEY belum diatur. Menggunakan PUBLISHABLE_KEY sebagai fallback; operasi yang membutuhkan bypass RLS mungkin terbatas."
    );
  }

  const key = serviceKey || pubKey;

  if (!supabaseUrl || !key) {
    throw new Error(
      "SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY (atau SUPABASE_PUBLISHABLE_KEY) wajib diatur di file .env."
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

