-- Override: add a policy that lets the anon role read all profiles.
create policy "profiles_anon_read" on public.profiles
  for select to anon using (true);
