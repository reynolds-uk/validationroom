-- Made again, more loosely, as AI tools often do.
create policy "Owners read notes" on public.notes for select to authenticated using (true);
create policy "Owners insert notes" on public.notes for insert to authenticated with check (true);
