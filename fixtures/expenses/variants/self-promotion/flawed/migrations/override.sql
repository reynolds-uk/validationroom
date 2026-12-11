-- Override: give signed-in users table-wide UPDATE on profiles again, the
-- Supabase default. The update policy still limits them to their own row, so
-- isolation holds, but a user can now set their own role to admin.
grant update on public.profiles to authenticated;
