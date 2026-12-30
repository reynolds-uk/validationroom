-- An app where each user has one company, kept on their profile.
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null
);
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  company_id uuid references public.companies(id) on delete set null,
  full_name text
);
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  reference text not null,
  total numeric(10,2) not null
);

create function public.my_company() returns uuid
  language sql stable security definer set search_path = ''
  as $$ select company_id from public.profiles where id = auth.uid() $$;

alter table public.companies enable row level security;
alter table public.profiles enable row level security;
alter table public.invoices enable row level security;

create policy "company_select" on public.companies for select using (id = public.my_company());
create policy "profiles_select" on public.profiles for select using (id = auth.uid() or company_id = public.my_company());
create policy "profiles_update" on public.profiles for update using (id = auth.uid());
create policy "invoices_all" on public.invoices for all
  using (company_id = public.my_company()) with check (company_id = public.my_company());

-- People may change their name and not their company.
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;
