import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import postgres from "postgres";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

// 1. Baca file .env manual jika ada
const envPath = path.join(rootDir, ".env");
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, "utf-8");
  for (const line of envContent.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx !== -1) {
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

// Cari URL Database dari berbagai kemungkinan nama environment variable
const dbUrl =
  process.env.DATABASE_URL ||
  process.env.SUPABASE_DB_URL ||
  process.env.POSTGRES_URL;

if (!dbUrl) {
  console.error(`
\x1b[31m[ERROR] Variabel DATABASE_URL belum diatur di file .env!\x1b[0m

Untuk menjalankan migrasi otomatis tanpa copas ke SQL Editor:
1. Buka Supabase Dashboard > Project Settings > Database.
2. Salin "Connection string" (URI / Transaction pooler atau Direct connection).
   Contoh format:
   DATABASE_URL="postgresql://postgres.[PROJECT_ID]:[YOUR_PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres"
3. Tempelkan baris DATABASE_URL tersebut ke file .env Anda.
4. Jalankan kembali:
   \x1b[32mnpm run db:migrate\x1b[0m

Atau gunakan Supabase CLI langsung:
   \x1b[36mnpx supabase db push\x1b[0m
`);
  process.exit(1);
}

const sql = postgres(dbUrl, {
  ssl: { rejectUnauthorized: false },
  max: 1,
  idle_timeout: 5,
  connect_timeout: 10,
});

async function runMigrations() {
  console.log("\x1b[36m🚀 Memulai proses migrasi Supabase...\x1b[0m\n");

  try {
    // 1. Buat tabel tracking migrasi jika belum ada
    await sql`
      create table if not exists public._schema_migrations (
        version text primary key,
        applied_at timestamptz not null default now()
      );
    `;

    // 2. Ambil daftar migrasi yang sudah pernah diaplikasikan
    const appliedRows = await sql`select version from public._schema_migrations;`;
    const appliedSet = new Set(appliedRows.map((r) => r.version));

    // 3. Baca semua file migrasi di folder supabase/migrations
    const migrationsDir = path.join(rootDir, "supabase", "migrations");
    if (!fs.existsSync(migrationsDir)) {
      console.error(`\x1b[31mFolder migrasi tidak ditemukan: ${migrationsDir}\x1b[0m`);
      process.exit(1);
    }

    const migrationFiles = fs
      .readdirSync(migrationsDir)
      .filter((file) => file.endsWith(".sql"))
      .sort();

    let countApplied = 0;

    for (const file of migrationFiles) {
      if (appliedSet.has(file)) {
        console.log(`\x1b[90m⏭️  Sudah pernah diterapkan: ${file}\x1b[0m`);
        continue;
      }

      console.log(`\x1b[33m⚡ Menerapkan migrasi: ${file}...\x1b[0m`);
      const filePath = path.join(migrationsDir, file);
      const sqlContent = fs.readFileSync(filePath, "utf-8");

      // Jalankan skrip SQL di database
      await sql.unsafe(sqlContent);

      // Catat ke tabel tracking
      await sql`
        insert into public._schema_migrations (version)
        values (${file})
        on conflict (version) do nothing;
      `;

      console.log(`\x1b[32m✅ Berhasil: ${file}\x1b[0m`);
      countApplied++;
    }

    console.log(`\n\x1b[32m🎉 Selesai! Sebanyak ${countApplied} migrasi baru berhasil diterapkan.\x1b[0m`);
  } catch (err) {
    console.error(`\n\x1b[31m❌ Migrasi gagal: ${err.message}\x1b[0m`);
    process.exit(1);
  } finally {
    await sql.end();
  }
}

runMigrations();
