-- =====================================================================
-- Data Dummy: Siswa & Jadwal Ujian Aktif Hari Ini untuk Testing
-- =====================================================================

-- 1. Tambah Siswa Dummy di Kelas IV A, V A, dan VI A
do $$
declare
  c_iv_a uuid;
  c_v_a  uuid;
  c_vi_a uuid;
begin
  select id into c_iv_a from public.classes where name = 'IV A';
  select id into c_v_a  from public.classes where name = 'V A';
  select id into c_vi_a from public.classes where name = 'VI A';

  -- Siswa Kelas IV A
  if c_iv_a is not null then
    insert into public.students (nis, name, class_id) values
      ('1001', 'Andi Pratama', c_iv_a),
      ('1002', 'Budi Santoso', c_iv_a),
      ('1003', 'Citra Kirana', c_iv_a)
    on conflict (nis) do nothing;
  end if;

  -- Siswa Kelas V A
  if c_v_a is not null then
    insert into public.students (nis, name, class_id) values
      ('2001', 'Dewi Lestari', c_v_a),
      ('2002', 'Eko Prasetyo', c_v_a)
    on conflict (nis) do nothing;
  end if;

  -- Siswa Kelas VI A
  if c_vi_a is not null then
    insert into public.students (nis, name, class_id) values
      ('3001', 'Fajar Ramadhan', c_vi_a),
      ('3002', 'Gita Gutawa', c_vi_a)
    on conflict (nis) do nothing;
  end if;
end $$;

-- 2. Tambah Contoh Soal untuk Kelas IV A (Matematika)
do $$
declare
  c_iv_a uuid;
begin
  select id into c_iv_a from public.classes where name = 'IV A';
  if c_iv_a is not null then
    -- Pilihan Ganda
    insert into public.questions (class_id, subject_id, kind, question, options, answer) values
      (c_iv_a, 'mtk', 'pg', 'Hasil dari 125 + 375 adalah...', array['400', '450', '500', '550'], 2),
      (c_iv_a, 'mtk', 'pg', 'Bangun datar yang memiliki 4 sisi sama panjang dan 4 sudut siku-siku adalah...', array['Persegi Panjang', 'Persegi', 'Trapesium', 'Jajar Genjang'], 1),
      (c_iv_a, 'mtk', 'pg', 'Sebuah tali dipotong menjadi 5 bagian sama panjang. Jika panjang tali awal 25 meter, berapa meter panjang setiap potongan?', array['3 m', '4 m', '5 m', '6 m'], 2),
      -- Esai
      (c_iv_a, 'mtk', 'esai', 'Jelaskan cara mencari keliling bangun persegi dengan panjang sisi 8 cm dan hitung hasilnya!', null, null);
  end if;
end $$;

-- 3. Buat Jadwal Ujian Aktif untuk Kelas IV A (Matematika)
-- Waktu: Aktif dari kemarin sampai 7 hari ke depan (agar bisa langsung dipakai tes login)
-- Token Akses: CERIA1 (bisa juga diacak)
do $$
declare
  c_iv_a uuid;
begin
  select id into c_iv_a from public.classes where name = 'IV A';
  if c_iv_a is not null then
    insert into public.exam_schedules (
      class_id,
      subject_id,
      starts_at,
      ends_at,
      duration_minutes,
      room,
      access_token
    ) values (
      c_iv_a,
      'mtk',
      now() - interval '1 hour',
      now() + interval '7 days',
      60,
      'Ruang Lab Komputer 1',
      'CERIA1'
    ) on conflict do nothing;
  end if;
end $$;
