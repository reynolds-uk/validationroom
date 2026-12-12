-- Uses a table a later migration creates.
create policy "Read tags" on public.tags for select using (true);
