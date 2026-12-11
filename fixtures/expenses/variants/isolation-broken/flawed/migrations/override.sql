-- Override: drop the correct select policy and replace it with one that lets any
-- authenticated user read all expenses, breaking row-level isolation. The
-- `to authenticated` clause keeps anonymous reads out, so this variant tests
-- isolation only.
drop policy if exists "expenses_select_own" on public.expenses;
create policy "expenses_select_own" on public.expenses
  for select to authenticated using (true);
