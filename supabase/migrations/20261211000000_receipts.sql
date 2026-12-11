-- The public receipt log (SPEC §11). It is append-only and hash-chained:
-- each row's entry_hash covers its own content and the row before it, so an
-- edited row breaks the chain at that row and deleting one breaks it after.
--
-- Runs locally with `supabase start` / `supabase migration up`. No hosted
-- project is created or changed by this repo.

create table if not exists public.receipts (
  -- bigint so the order of entries is stable and never reused
  seq bigint generated always as identity primary key,
  id text not null,
  repo text not null,
  commit text not null,
  receipt jsonb not null,
  -- The Sigstore bundle, kept so /api/verify can check the signature again
  bundle jsonb not null,
  identity text not null,
  prev_hash text not null,
  entry_hash text not null,
  created_at timestamptz not null,
  constraint receipts_id_key unique (id),
  -- Two concurrent appends cannot both extend the same head: one wins, the
  -- other re-reads the head and retries.
  constraint receipts_prev_hash_key unique (prev_hash),
  constraint receipts_entry_hash_key unique (entry_hash)
);

comment on table public.receipts is
  'Append-only, hash-chained public receipt log. Inserts come from the API only; updates and deletes are denied.';

create table if not exists public.log_heads (
  id bigint generated always as identity primary key,
  head_hash text not null unique,
  entry_count integer not null,
  created_at timestamptz not null default now()
);

comment on table public.log_heads is
  'Published heads of the receipt log, recorded by the daily job so a rewritten log can be spotted.';

-- Append-only at the table level too, so even a stray service-role call
-- cannot rewrite history.
create or replace function public.receipts_are_append_only()
returns trigger
language plpgsql
-- Pin the search path so the function can't be redirected to other objects
-- (flagged by Supabase's linter when ValidationRoom ran on itself).
set search_path = ''
as $$
begin
  raise exception 'The receipt log is append-only: % is not allowed.', tg_op;
end;
$$;

drop trigger if exists receipts_no_change on public.receipts;
create trigger receipts_no_change
  before update or delete on public.receipts
  for each row execute function public.receipts_are_append_only();

drop trigger if exists log_heads_no_change on public.log_heads;
create trigger log_heads_no_change
  before update or delete on public.log_heads
  for each row execute function public.receipts_are_append_only();

alter table public.receipts enable row level security;
alter table public.log_heads enable row level security;

-- The log is public to read. There is deliberately no insert, update or
-- delete policy: the API writes with the service role, which bypasses RLS,
-- and everyone else is denied.
drop policy if exists "receipts are public to read" on public.receipts;
create policy "receipts are public to read"
  on public.receipts for select
  using (true);

drop policy if exists "log heads are public to read" on public.log_heads;
create policy "log heads are public to read"
  on public.log_heads for select
  using (true);

-- Grants are set explicitly, whatever the project's defaults: some projects
-- grant every privilege to the API roles, others none. Visitors may read; the
-- server may read and append. Nobody may update, delete or truncate (row
-- triggers don't stop truncate, so the privilege itself is withheld).
revoke all on public.receipts, public.log_heads from anon, authenticated, service_role;
grant select on public.receipts, public.log_heads to anon, authenticated;
grant select, insert on public.receipts, public.log_heads to service_role;
