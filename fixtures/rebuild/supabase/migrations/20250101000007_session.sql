-- A setting that mustn't leak into the next file.
set search_path = '';
create table public.after_reset (id int);
