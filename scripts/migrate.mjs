import fs from "fs";
import path from "path";
import dns from "dns";
import { fileURLToPath } from "url";
import postgres from "postgres";

// Utamakan IPv4 dalam resolusi DNS Node.js untuk menghindari ENETUNREACH pada koneksi database
if (dns.setDefaultResultOrder) {
  dns.setDefaultResultOrder("ipv4first");
}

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
2. Salin "Connection string" (Mode: Session / Transaction Pooler dengan port 6543 atau 5432).
   \x1b[33mPENTING: Gunakan pooler (berisi 'pooler.supabase.com'), JANGAN direct host ('db.[id].supabase.co') karena direct host hanya menggunakan IPv6 yang sering diblokir ISP.\x1b[0m
   Contoh format IPv4:
   DATABASE_URL="postgresql://postgres.[PROJECT_ID]:[YOUR_PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres"
3. Tempelkan baris DATABASE_URL tersebut ke file .env Anda.
4. Jalankan kembali:
   \x1b[32mnpm run db:migrate\x1b[0m
`);
  process.exit(1);
}

// Cek jika user menggunakan direct connection (db.<ref>.supabase.co) yang berpotensi gagal karena IPv6
if (dbUrl.includes(".supabase.co") && !dbUrl.includes("pooler.supabase.com")) {
  console.warn(`
\x1b[33m[PERINGATAN IPv6]\x1b[0m
Tampaknya DATABASE_URL Anda menggunakan Direct Connection (\x1b[36mdb.*.supabase.co\x1b[0m).
Supabase Direct Connection menggunakan IPv6. Jika koneksi internet / WiFi Anda tidak mendukung routing IPv6, migrasi akan menghasilkan error \x1b[31mconnect ENETUNREACH\x1b[0m.

\x1b[32mSolusi:\x1b[0m
Buka Supabase Dashboard > Project Settings > Database > Connection Pooling.
Pilih mode **Session** atau **Transaction** (port 6543 atau 5432) dengan host \x1b[36m*.pooler.supabase.com\x1b[0m yang mendukung IPv4.
`);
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

    // Jika database sudah pernah di-setup manual sebelumnya (misal tabel profiles sudah ada),
    // tandai file skema awal (20261111000000_init.sql) sebagai sudah diterapkan agar tidak error duplikat tabel.
    const [existingTable] = await sql`
      select to_regclass('public.profiles') as exists;
    `;
    if (existingTable && existingTable.exists && !appliedSet.has("20261111000000_init.sql")) {
      console.log("\x1b[90mℹ️  Mendeteksi skema database awal sudah terpasang. Menandai migrasi dasar...\x1b[0m");
      await sql`
        insert into public._schema_migrations (version)
        values ('20261111000000_init.sql')
        on conflict (version) do nothing;
      `;
      appliedSet.add("20261111000000_init.sql");
    }

    // 3. Pengaman data: jangan pernah menjalankan migrasi pembersihan/seeding awal (000010 & 000011)
    //    pada database yang sudah memiliki data soal atau siswa agar data produksi 100% aman.
    const DESTRUCTIVE_LEGACY_MIGRATIONS = new Set([
      "20261113000010_clean_dummy_data_keep_admin.sql",
      "20261113000011_seed_all_teachers_and_homerooms.sql",
    ]);
    let hasExistingProductionData = false;
    try {
      const [qCount] = await sql`select count(*)::int as c from public.questions;`;
      const [sCount] = await sql`select count(*)::int as c from public.students;`;
      hasExistingProductionData = (qCount?.c ?? 0) > 0 || (sCount?.c ?? 0) > 0;
    } catch {
      hasExistingProductionData = false;
    }

    // 4. Baca semua file migrasi di folder supabase/migrations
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

      if (hasExistingProductionData && DESTRUCTIVE_LEGACY_MIGRATIONS.has(file)) {
        console.log(
          `\x1b[36m🛡️  Melewati migrasi seeding/reset lama (database sudah berisi data): ${file}\x1b[0m`
        );
        await sql`
          insert into public._schema_migrations (version)
          values (${file})
          on conflict (version) do nothing;
        `;
        appliedSet.add(file);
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
    if (err.message && (err.message.includes("ENETUNREACH") || err.message.includes("2406:"))) {
      console.error(`
\x1b[1m\x1b[33m[PENYEBAB & CARA MENGATASI ENETUNREACH]\x1b[0m
Error ini terjadi karena URL koneksi yang Anda pakai mencoba terhubung ke alamat IPv6 Supabase, 
sedangkan penyedia internet (ISP) atau router WiFi Anda belum mendukung routing IPv6.

\x1b[32mCara Mengatasinya (Gunakan Connection Pooler IPv4 Supabase):\x1b[0m
1. Buka \x1b[4mhttps://supabase.com/dashboard\x1b[0m -> Pilih Proyek Anda.
2. Klik ikon \x1b[1mProject Settings\x1b[0m (roda gigi di kiri bawah) -> pilih menu \x1b[1mDatabase\x1b[0m.
3. Scroll ke bawah ke bagian \x1b[1mConnection Pooling\x1b[0m (atau \x1b[1mConnecting to your database\x1b[0m).
4. Ubah dropdown Method dari **Direct connection** menjadi **Connection pooling** (atau pilih tab **URI** pada pooler).
5. Format host akan menjadi seperti:
   \x1b[36maws-0-[region].pooler.supabase.com:6543\x1b[0m atau port \x1b[36m5432\x1b[0m
6. Copy URL tersebut dan perbarui di file \x1b[1m.env\x1b[0m Anda:
   \x1b[32mDATABASE_URL="postgresql://postgres.[PROJECT-REF]:[YOUR-PASSWORD]@aws-0-[REGION].pooler.supabase.com:6543/postgres"\x1b[0m
7. Jalankan kembali:
   \x1b[1mnpm run db:migrate\x1b[0m
`);
    }
    process.exit(1);
  } finally {
    await sql.end();
  }
}

runMigrations();
