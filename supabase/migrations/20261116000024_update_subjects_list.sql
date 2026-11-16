-- 20261116000024_update_subjects_list.sql
-- Memperbarui dan menyelaraskan daftar mata pelajaran (subjects) sesuai urutan:
-- 1. Fiqih
-- 2. Aqidah Akhlak
-- 3. PJOK
-- 4. Bahasa Inggris
-- 5. SKI
-- 6. Bahasa Arab
-- 7. PAI
-- 8. BTQ
-- 9. Pendidikan Pancasila
-- 10. Bahasa Indonesia
-- 11. Matematika
-- 12. Bahasa Jawa
-- 13. IPAS
-- 14. Seni Budaya

-- 1. Insert mata pelajaran baru yang belum ada
insert into public.subjects (id, name, sort_order) values
  ('fiqih', 'Fiqih', 1),
  ('akhlak', 'Aqidah Akhlak', 2),
  ('pjok', 'PJOK', 3),
  ('binggris', 'Bahasa Inggris', 4),
  ('ski', 'SKI', 5),
  ('barab', 'Bahasa Arab', 6),
  ('pai', 'PAI', 7),
  ('btq', 'BTQ', 8),
  ('pancasila', 'Pendidikan Pancasila', 9),
  ('bindo', 'Bahasa Indonesia', 10),
  ('mtk', 'Matematika', 11),
  ('bjawa', 'Bahasa Jawa', 12),
  ('ipas', 'IPAS', 13),
  ('seni', 'Seni Budaya', 14)
on conflict (id) do update set
  name = excluded.name,
  sort_order = excluded.sort_order;

-- 2. Migrasikan data lama ppkn ke pancasila jika ada referensi di questions / exam_schedules
update public.questions set subject_id = 'pancasila' where subject_id = 'ppkn';
update public.exam_schedules set subject_id = 'pancasila' where subject_id = 'ppkn';
delete from public.subjects where id = 'ppkn';

-- 3. Pastikan urutan dan nama bersih
update public.subjects set name = 'Fiqih', sort_order = 1 where id = 'fiqih';
update public.subjects set name = 'Aqidah Akhlak', sort_order = 2 where id = 'akhlak';
update public.subjects set name = 'PJOK', sort_order = 3 where id = 'pjok';
update public.subjects set name = 'Bahasa Inggris', sort_order = 4 where id = 'binggris';
update public.subjects set name = 'SKI', sort_order = 5 where id = 'ski';
update public.subjects set name = 'Bahasa Arab', sort_order = 6 where id = 'barab';
update public.subjects set name = 'PAI', sort_order = 7 where id = 'pai';
update public.subjects set name = 'BTQ', sort_order = 8 where id = 'btq';
update public.subjects set name = 'Pendidikan Pancasila', sort_order = 9 where id = 'pancasila';
update public.subjects set name = 'Bahasa Indonesia', sort_order = 10 where id = 'bindo';
update public.subjects set name = 'Matematika', sort_order = 11 where id = 'mtk';
update public.subjects set name = 'Bahasa Jawa', sort_order = 12 where id = 'bjawa';
update public.subjects set name = 'IPAS', sort_order = 13 where id = 'ipas';
update public.subjects set name = 'Seni Budaya', sort_order = 14 where id = 'seni';

