-- =====================================================================
-- SKRIP MIGRASI: DUKUNGAN GAMBAR PADA SOAL DAN OPSI JAWABAN
-- Jalankan skrip ini di Supabase SQL Editor
-- =====================================================================

-- 1. Tambahkan kolom image_url dan option_images ke tabel questions
alter table public.questions add column if not exists image_url text;
alter table public.questions add column if not exists option_images text[];

-- 2. Muat ulang schema cache PostgREST agar kolom langsung aktif tanpa jeda
notify pgrst, 'reload schema';

-- 3. (Opsional) Buat storage bucket 'exam-images' jika belum ada
insert into storage.buckets (id, name, public)
values ('exam-images', 'exam-images', true)
on conflict (id) do nothing;

-- 4. Kebijakan akses publik untuk bucket exam-images
drop policy if exists "Publik dapat melihat gambar soal" on storage.objects;
create policy "Publik dapat melihat gambar soal"
on storage.objects for select
to public
using (bucket_id = 'exam-images');

drop policy if exists "Authenticated dapat mengunggah gambar soal" on storage.objects;
create policy "Authenticated dapat mengunggah gambar soal"
on storage.objects for insert
to authenticated
with check (bucket_id = 'exam-images');

drop policy if exists "Authenticated dapat memperbarui gambar soal" on storage.objects;
create policy "Authenticated dapat memperbarui gambar soal"
on storage.objects for update
to authenticated
using (bucket_id = 'exam-images');

drop policy if exists "Authenticated dapat menghapus gambar soal" on storage.objects;
create policy "Authenticated dapat menghapus gambar soal"
on storage.objects for delete
to authenticated
using (bucket_id = 'exam-images');
