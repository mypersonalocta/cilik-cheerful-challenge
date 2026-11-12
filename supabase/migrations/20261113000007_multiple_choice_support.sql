-- Migrasi: Tambahkan dukungan tipe soal Multiple Choice / PG Kompleks (pilihan lebih dari satu)
-- Menambahkan kolom answers (int[]) untuk menyimpan beberapa kunci jawaban

alter table public.questions add column if not exists answers int[];

-- Perbarui check constraint pada tabel questions agar mengizinkan kind 'mc' (multiple choice / PG kompleks)
alter table public.questions drop constraint if exists questions_kind_fields;
alter table public.questions drop constraint if exists questions_kind_check;

alter table public.questions add constraint questions_kind_check check (
  kind in ('pg', 'esai', 'mc')
);

alter table public.questions add constraint questions_kind_fields check (
  (kind = 'esai' and options is null and answer is null and answers is null)
  or (kind = 'pg' and array_length(options, 1) between 2 and 6
      and answer >= 0 and answer < array_length(options, 1))
  or (kind = 'mc' and array_length(options, 1) between 2 and 6
      and answers is not null and array_length(answers, 1) >= 1)
);

