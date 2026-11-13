-- Perbaiki ambiguitas function overloading admin_create_user di PostgREST Supabase
-- Hapus versi lama yang hanya menerima 4 argumen (tanpa p_class_id)
drop function if exists public.admin_create_user(text, text, text, text);

-- Pastikan versi 5 argumen dengan default null tetap aktif dan memiliki izin eksekusi
grant execute on function public.admin_create_user(text, text, text, text, uuid) to authenticated;
grant execute on function public.admin_delete_user(uuid) to authenticated;
grant execute on function public.admin_update_user(uuid, text, text, uuid, text) to authenticated;

