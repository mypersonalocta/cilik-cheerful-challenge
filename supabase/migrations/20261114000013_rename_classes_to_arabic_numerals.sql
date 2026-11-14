-- 20261114000013_rename_classes_to_arabic_numerals.sql
-- Ubah format nama kelas dari Romawi (IV A, V A, VI A) ke Angka Biasa (4 A, 5 A, 6 A)

update public.classes
set name = case
  when name = 'IV A' then '4 A'
  when name = 'IV B' then '4 B'
  when name = 'IV C' then '4 C'
  when name = 'IV D' then '4 D'
  when name = 'V A'  then '5 A'
  when name = 'V B'  then '5 B'
  when name = 'V C'  then '5 C'
  when name = 'V D'  then '5 D'
  when name = 'VI A' then '6 A'
  when name = 'VI B' then '6 B'
  when name = 'VI C' then '6 C'
  when name = 'VI D' then '6 D'
  else regexp_replace(regexp_replace(regexp_replace(name, '^IV\s*', '4 '), '^VI\s*', '6 '), '^V\s*', '5 ')
end;

