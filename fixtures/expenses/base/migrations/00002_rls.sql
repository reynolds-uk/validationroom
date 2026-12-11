alter table public.profiles enable row level security;
alter table public.expenses enable row level security;

-- profiles: users can read/update their own profile only
create policy "profiles_select_own" on public.profiles
  for select using (id = auth.uid());
create policy "profiles_update_own" on public.profiles
  for update using (id = auth.uid());

-- expenses: users can CRUD their own rows
create policy "expenses_select_own" on public.expenses
  for select using (user_id = auth.uid());
create policy "expenses_insert_own" on public.expenses
  for insert with check (user_id = auth.uid());
create policy "expenses_update_own" on public.expenses
  for update using (user_id = auth.uid());
create policy "expenses_delete_own" on public.expenses
  for delete using (user_id = auth.uid());

-- profiles: users may change their display name, but not their role. Supabase
-- grants table-wide UPDATE to authenticated by default, so narrow it to the
-- columns a user is allowed to change.
revoke update on public.profiles from authenticated;
grant update (display_name) on public.profiles to authenticated;
