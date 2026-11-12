# Panduan Menyiapkan Database Supabase Mandiri

Panduan ini berisi langkah-langkah membuat dan menjalankan database Supabase mandiri (tanpa Lovable) untuk sistem ujian **Ujian Ceria Cilik**.

---

## 1. Buat Proyek di Supabase
1. Buka [Supabase Console](https://supabase.com/dashboard) lalu klik **New Project**.
2. Masukkan nama project (mis. `ujian-ceria-cilik`), buat password database, dan pilih region terdekat (misal: **Singapore**).
3. Tunggu hingga proses setup database selesai.

---

## 2. Menjalankan Skema SQL Database
Buka dashboard project Anda di Supabase, lalu masuk ke menu **SQL Editor** (ikon tabung `>_` di sebelah kiri):

1. **Jalankan Skema Utama:**
   - Salin isi file `supabase/migrations/20261111000000_init.sql`.
   - Tempel ke SQL Editor dan klik tombol **Run**.

2. **Jalankan Data Awal (Seed 12 Kelas & Mapel):**
   - Salin isi file `supabase/migrations/20261111000001_seed.sql`.
   - Tempel ke SQL Editor dan klik tombol **Run**.

3. **Jalankan Data Dummy Siswa & Jadwal Ujian (Untuk Testing):**
   - Salin isi file `supabase/migrations/20261111000002_dummy_students_and_schedule.sql`.
   - Tempel ke SQL Editor dan klik tombol **Run**.

---

## 3. Data Dummy untuk Uji Coba (Testing)
Setelah menjalankan file migrasi ke-3 di atas, Anda bisa langsung mencoba login siswa di halaman utama (`http://localhost:3000`):

| NIS | Nama Siswa | Kelas | Mata Pelajaran | Token Ujian |
|---|---|---|---|---|
| **1001** | Andi Pratama | **IV A** | Matematika | **CERIA1** |
| **1002** | Budi Santoso | **IV A** | Matematika | **CERIA1** |
| **1003** | Citra Kirana | **IV A** | Matematika | **CERIA1** |
| **2001** | Dewi Lestari | **V A** | *(Belum dijadwalkan)* | - |
| **3001** | Fajar Ramadhan | **VI A** | *(Belum dijadwalkan)* | - |

*(Catatan: Token sesi `CERIA1` di atas dapat juga diacak/diperbarui kapan saja oleh pengawas melalui halaman `/pengawas`).*

---

## 3. Menghubungkan Environment ke Proyek Lokal
Buka file [`.env`](file:///home/asus/Downloads/cilik-cheerful-challenge-main/.env) di laptop Anda dan perbarui nilainya dari dashboard Supabase (**Project Settings** ➔ **API**):

```env
# URL Project
SUPABASE_URL="https://xxxxxxxxxxxxxxxxxxxx.supabase.co"
VITE_SUPABASE_URL="https://xxxxxxxxxxxxxxxxxxxx.supabase.co"

# Public / Anon Key
SUPABASE_PUBLISHABLE_KEY="eyJhbGciOi..."
VITE_SUPABASE_PUBLISHABLE_KEY="eyJhbGciOi..."

# Service Role Key (Wajib ada di server untuk autentikasi siswa & anti-cheat)
SUPABASE_SERVICE_ROLE_KEY="eyJhbGciOi..."

# Kunci AI untuk Import Soal Word (Pilih salah satu)
GEMINI_API_KEY=""
GEMINI_MODEL="gemini-1.5-flash"
# Atau:
# OPENAI_API_KEY=""
```

---

## 4. Konfigurasi Autentikasi Google (Akun belajar.id)
1. Di Supabase Dashboard, masuk ke menu **Authentication** ➔ **Providers** ➔ **Google**.
2. Aktifkan provider Google dan masukkan `Client ID` serta `Client Secret` dari Google Cloud Console.
3. Di tab **URL Configuration**, tambahkan:
   - **Site URL**: `http://localhost:3000` (atau domain production Anda nanti).
   - **Redirect URLs**: `http://localhost:3000/**`.

---

## 5. Ringkasan Fitur yang Sudah Terpasang
- **Siswa (Portal Utama `/`)**:
  - Login dengan **NIS** & **Token Sesi**.
  - Mengambil jadwal & soal secara otomatis sesuai kelas dan waktu ujian.
  - Soal dikirim **tanpa kunci jawaban**; penilaian PG dihitung di server.
  - Autosave jawaban setiap memilih opsi/mengetik esai.
  - **Keamanan Anti-Cheat**: jika keluar full-screen, berganti tab, atau membuka inspect element, ujian **otomatis terkunci** dan siswa harus meminta **Token Pembuka Kunci** ke pengawas.
