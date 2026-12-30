-- An app where people belong to organisations through a table of members.
-- The members table is keyed by organisation and user, as many are.
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  phone text not null constraint valid_phone check (phone ~ '^\+[0-9]{8,15}$')
);
create table public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  invited_by uuid references auth.users(id) on delete set null,
  role text not null default 'member' check (role in ('member', 'owner')),
  status text not null default 'invited' check (status in ('invited', 'active')),
  primary key (organization_id, user_id)
);
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  name text not null,
  unique (organization_id, id)
);
-- Tied to its project by a key over two columns, so it can't sit in one organisation and its project in another.
create table public.comments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null,
  body text not null,
  foreign key (organization_id, project_id) references public.projects(organization_id, id) on delete cascade
);
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  title text not null
);

create function public.is_org_member(org uuid) returns boolean
  language sql stable security definer set search_path = ''
  as $$
    select exists (
      select 1 from public.organization_members m
      where m.organization_id = org and m.user_id = auth.uid() and m.status = 'active'
    )
  $$;

alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.projects enable row level security;
alter table public.tasks enable row level security;
alter table public.comments enable row level security;

create policy "org_select" on public.organizations for select using (public.is_org_member(id));
create policy "org_update" on public.organizations for update using (public.is_org_member(id));
create policy "members_select" on public.organization_members for select using (public.is_org_member(organization_id));
create policy "members_insert" on public.organization_members for insert with check (public.is_org_member(organization_id));
create policy "members_delete" on public.organization_members for delete using (public.is_org_member(organization_id));
create policy "projects_all" on public.projects for all
  using (public.is_org_member(organization_id)) with check (public.is_org_member(organization_id));
create policy "comments_all" on public.comments for all
  using (public.is_org_member(organization_id)) with check (public.is_org_member(organization_id));
create policy "tasks_all" on public.tasks for all
  using (exists (select 1 from public.projects p where p.id = project_id and public.is_org_member(p.organization_id)));
