-- Migrasi: Dukungan penilaian parsial (proporsional) untuk soal Multiple Choice (PG Kompleks)
-- Mengubah mc_correct pada exam_sessions menjadi numeric agar dapat menyimpan pecahan (misal 2/3 = 0.67)

alter table public.exam_sessions alter column mc_correct type numeric(6,2);

