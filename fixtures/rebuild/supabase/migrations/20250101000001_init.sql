-- A clean start: two tables, a policy and a function whose body has semicolons.
create table public.profiles (id uuid primary key, name text);
create table public.notes (
  id uuid primary key default gen_random_uuid(),
  owner uuid references public.profiles (id),
  body text
);
alter table public.notes enable row level security;
create policy "Owners read notes" on public.notes
  for select to authenticated
  using (owner = '00000000-0000-0000-0000-000000000000'::uuid);
create function public.touch() returns trigger language plpgsql as $$
begin
  new.body = coalesce(new.body, '');
  return new;
end;
$$;
