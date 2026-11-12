# Ujian Ceria Cilik 🎓

Aplikasi Ujian Berbasis Komputer (CBT / Computer-Based Test) yang ramah anak, interaktif, dan aman untuk jenjang sekolah dasar. Dilengkapi pengawasan ujian realtime, anti-curang (tab-switch detection & lockout), penilaian otomatis & esai, sinkronisasi token dinamis, serta manajemen data lengkap (Admin, Guru, Pengawas, dan Siswa).

---

## 🛠️ Tech Stack

- **Frontend & Fullstack Framework**: [TanStack Start](https://tanstack.com/start) (React 19, Vite, Nitro Server, TanStack Router)
- **Styling & UI**: Tailwind CSS, Lucide React, SweetAlert2
- **Database & Auth**: [Supabase](https://supabase.com) (PostgreSQL, Row-Level Security, Realtime Pub/Sub WebSocket, GoTrue Auth)
- **AI Integration**: AI SDK (Google Gemini / OpenAI) untuk ekstraksi soal dari dokumen Microsoft Word (`.docx`)

---

## 🚀 Panduan Setup dari Awal

### 1. Prasyarat Sistem
- **Node.js**: Versi `18.x` atau `20.x` ke atas
- **NPM**: Bawaan Node.js (atau pnpm / yarn)
- **Akun Supabase**: Akun gratis di [supabase.com](https://supabase.com)

---

### 2. Clone dan Install Dependensi

Buka terminal di komputer Anda:
```bash
# Clone repositori
git clone https://github.com/mypersonalocta/cilik-cheerful-challenge.git
cd cilik-cheerful-challenge

# Install dependensi proyek
npm install
```

---

### 3. Konfigurasi Database Supabase

1. Masuk ke [Supabase Dashboard](https://supabase.com/dashboard) dan buat project baru.
2. Di menu **Project Settings -> API**, salin:
   - **Project URL**
   - **Project API Anon/Publishable Key**
   - **service_role Key** (Secret)
3. Matikan konfirmasi email agar akun Guru/Pegawai yang dibuat Admin langsung aktif:
   - Buka menu **Authentication -> Providers -> Email**
   - Nonaktifkan opsi **"Confirm email"**, lalu klik **Save**.
4. Eksekusi Skrip Database:
   - Buka menu **SQL Editor** di Supabase Dashboard.
   - Buka file `supabase/SETUP_DATABASE_LENGKAP.sql` pada proyek ini, salin seluruh isinya, tempel ke SQL Editor Supabase, lalu klik **Run**.
   - *Skrip ini otomatis menyiapkan*:
     - Seluruh tabel database & constraint.
     - Aturan keamanan & RLS (Row Level Security).
     - Trigger pencegah bentrok ruangan dan jadwal ujian pada jam yang sama.
     - Master data 12 kelas (Kelas IV A-D, V A-D, VI A-D) dan 9 mata pelajaran.
     - Akun default Administrator (`admin@sekolah.id` / `admin123456`).
     - Data dummy siswa (NIS: `1001`, `1002`, dst.) dan jadwal ujian aktif dengan token `CERIA1`.
5. Aktifkan Supabase Realtime (Wajib untuk fitur Auto-Unlock & Sync Token):
   - Buka menu **Database -> Replication**.
   - Pada tabel `exam_sessions` dan `exam_schedules`, pastikan toggle **Source** diaktifkan (Realtime ON).

---

### 4. Konfigurasi Environment Variable (`.env`)

Salin file contoh konfigurasi:
```bash
cp .env.example .env
```

Buka file `.env` dan sesuaikan nilainya:
```env
# Supabase Configuration
SUPABASE_PROJECT_ID="project-id-anda"
SUPABASE_PUBLISHABLE_KEY="anon-key-anda"
SUPABASE_URL="https://project-id-anda.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="service-role-secret-key-anda"

VITE_SUPABASE_PROJECT_ID="project-id-anda"
VITE_SUPABASE_PUBLISHABLE_KEY="anon-key-anda"
VITE_SUPABASE_URL="https://project-id-anda.supabase.co"

# AI Provider Configuration (Opsional - Ekstraksi Soal Word .docx)
GEMINI_API_KEY="api-key-gemini-anda"
GEMINI_MODEL="gemini-1.5-flash"

OPENAI_API_KEY=""
OPENAI_MODEL="gpt-4o-mini"
```

---

### 5. Menjalankan Aplikasi

Jalankan server development:
```bash
npm run dev
```

Buka browser di alamat yang muncul di terminal (biasanya `http://localhost:3000`).

---

## 🔑 Akun & Cara Masuk (Default)

| Peran | Alamat Masuk | Kredensial | Keterangan |
| :--- | :--- | :--- | :--- |
| **Admin** | `/login` | Email: `admin@sekolah.id`<br>Password: `admin123456` | Kelola master kelas, mapel, siswa, jadwal ujian, penugasan pengawas, pengguna & bank soal. |
| **Guru** | `/login` | Dibuat oleh Admin di tab *Pengguna* | CRUD soal, import soal AI via docx, dan penilaian nilai ujian/esai. |
| **Pengawas** | `/login` | Dibuat oleh Admin di tab *Pengguna* | Memantau peserta ujian, rilis/rotate token ujian, buka blokir/kunci murid realtime. |
| **Siswa** | Halaman Utama (`/`) | **NIS**: `1001`<br>**Token**: `CERIA1` | Mengerjakan ujian, navigasi soal, pencegah kecurangan otomatis. |

---

## 📦 Perintah Script Tambahan

- `npm run dev` : Menjalankan server development lokal.
- `npm run build` : Melakukan kompilasi produksi (Nitro & Vite bundle).
- `npm run start` : Menjalankan build produksi (`node .output/server/index.mjs`).
- `npm run typecheck` : Validasi type TypeScript.
- `npm run lint` : Menjalankan linter ESLint.

