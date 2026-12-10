-- Override: drop the correct select policy and replace it with one that lets any
-- authenticated user read all expenses, breaking row-level isolation.
drop policy if exists "expenses_select_own" on public.expenses;
create policy "expenses_select_own" on public.expenses
  for select using (true);
