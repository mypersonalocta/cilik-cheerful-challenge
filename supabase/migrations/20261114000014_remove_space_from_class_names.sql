-- 20261114000014_remove_space_from_class_names.sql
-- Ubah format nama kelas agar langsung tanpa spasi: contoh "4C" bukan "4 C"

update public.classes
set name = grade || section;

