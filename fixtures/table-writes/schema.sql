-- One small table for each way a database can be left open to changes, and the
-- closed version of each. A and B are made-up user ids.
-- A is 00000000-0000-4000-8000-00000000000a.

-- Anyone may read it, and nothing stops them changing it: row level security is off.
create table public.vw_products (id uuid primary key default gen_random_uuid(), name text not null, price numeric(10, 2) not null, updated_at timestamptz default now());
insert into public.vw_products (id, name, price) values ('10000000-0000-4000-8000-000000000001', 'A test product', 9.99);
grant all on public.vw_products to anon, authenticated;

-- The same shop with reading open and writing closed.
create table public.vw_products_closed (like public.vw_products including all);
insert into public.vw_products_closed select * from public.vw_products;
alter table public.vw_products_closed enable row level security;
create policy "anyone reads" on public.vw_products_closed for select using (true);
grant all on public.vw_products_closed to anon, authenticated;

-- Each user's own, done right.
create table public.vw_notes (id uuid primary key default gen_random_uuid(), user_id uuid not null, body text);
insert into public.vw_notes values ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-00000000000a', 'A''s note');
alter table public.vw_notes enable row level security;
create policy "own" on public.vw_notes for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant all on public.vw_notes to anon, authenticated;

-- Anyone signed in can read, and the update rule only asks whose the row is afterwards. So they can take it.
create table public.vw_takeover (id uuid primary key default gen_random_uuid(), user_id uuid not null, body text);
insert into public.vw_takeover values ('10000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-00000000000a', 'A''s post');
alter table public.vw_takeover enable row level security;
create policy "read" on public.vw_takeover for select to authenticated using (true);
create policy "update" on public.vw_takeover for update to authenticated using (true) with check (auth.uid() = user_id);
grant all on public.vw_takeover to anon, authenticated;

-- A contact form: a stranger may add to it and nothing else.
create table public.vw_messages (id bigint generated always as identity primary key, email text not null unique, body text);
insert into public.vw_messages (email, body) values ('a@example.test', 'hello');
alter table public.vw_messages enable row level security;
create policy "anyone writes to us" on public.vw_messages for insert with check (true);
grant all on public.vw_messages to anon, authenticated;

-- A stranger may add a row with no name on it, as a guest's order has.
create table public.vw_orders (id uuid primary key default gen_random_uuid(), user_id uuid, total integer not null check (total > 0));
insert into public.vw_orders values ('10000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-00000000000a', 5);
alter table public.vw_orders enable row level security;
create policy "guests and owners" on public.vw_orders for insert with check (user_id is not distinct from auth.uid());
grant all on public.vw_orders to anon, authenticated;

-- A trigger puts the sender's name on every row, so nobody can add one in another's.
create table public.vw_stamped (id uuid primary key default gen_random_uuid(), user_id uuid not null, body text);
insert into public.vw_stamped values ('10000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-00000000000a', 'x');
create function public.vw_stamp() returns trigger language plpgsql as $$ begin new.user_id := auth.uid(); return new; end $$;
create trigger vw_stamp before insert on public.vw_stamped for each row execute function public.vw_stamp();
alter table public.vw_stamped enable row level security;
create policy "signed in" on public.vw_stamped for insert to authenticated with check (true);
grant all on public.vw_stamped to anon, authenticated;

-- Open to deleting, and held back only by a row in another table.
create table public.vw_parents (id uuid primary key, name text);
create table public.vw_children (id uuid primary key, parent uuid not null references public.vw_parents (id));
insert into public.vw_parents values ('10000000-0000-4000-8000-000000000006', 'parent');
insert into public.vw_children values ('10000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000006');
alter table public.vw_parents enable row level security;
create policy "all" on public.vw_parents for all to authenticated using (true) with check (true);
grant all on public.vw_parents to anon, authenticated;

-- Row level security is off, and the roles were never given the right to write.
create table public.vw_no_grant (id uuid primary key, name text);
insert into public.vw_no_grant values ('10000000-0000-4000-8000-000000000008', 'x');
revoke all on public.vw_no_grant from anon, authenticated;
grant select on public.vw_no_grant to anon, authenticated;

-- A trigger stops every change for reasons of its own. That isn't an answer about who may.
create table public.vw_trigger (id uuid primary key, name text);
insert into public.vw_trigger values ('10000000-0000-4000-8000-000000000009', 'x');
create function public.vw_stop() returns trigger language plpgsql as $$ begin raise exception 'closed for the weekend'; end $$;
create trigger vw_stop before insert or update or delete on public.vw_trigger for each row execute function public.vw_stop();
grant all on public.vw_trigger to anon, authenticated;

-- Only one column may be changed, by anybody, and the types are awkward ones.
create table public."vw Odd" (id uuid primary key, tags text[] default '{}', data jsonb, "Likes" integer default 0, total integer generated always as (1) stored);
insert into public."vw Odd" (id, tags, data) values ('10000000-0000-4000-8000-00000000000b', '{a,"b c"}', '{"k": [1]}');
revoke all on public."vw Odd" from anon, authenticated;
grant select, update ("Likes") on public."vw Odd" to anon, authenticated;
