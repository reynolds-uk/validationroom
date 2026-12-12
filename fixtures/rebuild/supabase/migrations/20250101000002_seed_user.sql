-- A row for a user that only exists in the hosted project.
insert into public.notes (owner, body) values ('11111111-1111-1111-1111-111111111111', 'hello; world');
create index notes_owner_idx on public.notes (owner);
