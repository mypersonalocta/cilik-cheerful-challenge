import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

let _adminClient: ReturnType<typeof createClient<Database>> | null = null;
let _envLoaded = false;

/** Muat .env secara otomatis saat berjalan di production (node .output/server/index.mjs / PM2) */
function ensureEnvLoaded() {
  if (_envLoaded) return;
  _envLoaded = true;
  if (process.env["SUPABASE_URL"] && process.env["SUPABASE_SERVICE_ROLE_KEY"]) return;

  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), ".env.local"),
    path.resolve(process.cwd(), ".env.production"),
  ];
  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) continue;
    try {
      const content = fs.readFileSync(envPath, "utf-8");
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIdx = trimmed.indexOf("=");
        if (eqIdx === -1) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (key && !process.env[key]) {
          process.env[key] = val;
        }
      }
    } catch {
      // Abaikan jika tidak bisa membaca file .env
    }
  }
}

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
  ensureEnvLoaded();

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

