-- Support tickets: each user has their own, and staff with the admin role see all of them.
create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null
);
alter table public.tickets enable row level security;
create policy "tickets_select" on public.tickets for select using (user_id = auth.uid());
create policy "tickets_insert" on public.tickets for insert with check (user_id = auth.uid());
create policy "tickets_admin" on public.tickets for select
  using ((auth.jwt() -> 'app_metadata' ->> 'app_role') = 'admin');
