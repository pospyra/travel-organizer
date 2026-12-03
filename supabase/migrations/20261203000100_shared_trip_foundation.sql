-- Supabase foundation for the current local model: trips, materials, expenses, tasks.
-- Invitations, offline sync, and app-side signed URL orchestration are intentionally deferred.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 160),
  starts_on date,
  ends_on date,
  base_currency text not null default 'RUB' check (base_currency ~ '^[A-Z]{3}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (starts_on is null or ends_on is null or starts_on <= ends_on)
);

create table public.trip_members (
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (trip_id, user_id)
);
create unique index trip_members_one_active_owner on public.trip_members (trip_id) where role = 'owner' and revoked_at is null;
create unique index trip_members_one_active_collaborator on public.trip_members (trip_id) where role = 'member' and revoked_at is null;

create table public.materials (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 240),
  category text not null check (length(btrim(category)) between 1 and 80),
  destination_name text,
  note text not null default '',
  resource_type text not null check (resource_type in ('file', 'link')),
  external_url text,
  storage_path text,
  version integer not null default 1 check (version > 0),
  created_by uuid not null references auth.users(id),
  updated_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (resource_type = 'file' and external_url is null and storage_path is not null
      and storage_path ~ ('^' || trip_id::text || '/' || id::text || '/' || version::text || '/[A-Za-z0-9][A-Za-z0-9._ -]{0,179}$'))
    or
    (resource_type = 'link' and storage_path is null and external_url is not null
      and external_url ~* '^https?://[^[:space:]/?#]+([/?#][^[:space:]]*)?$')
  ),
  unique (trip_id, id, version)
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  amount numeric(18,4) not null check (amount > 0 and amount <> 'NaN'::numeric),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  rate_rub_per_unit numeric(18,8) not null check (rate_rub_per_unit > 0 and rate_rub_per_unit <> 'NaN'::numeric),
  total_rub numeric(20,2) generated always as (round(amount * rate_rub_per_unit, 2)) stored,
  expense_date date not null,
  category text not null check (length(btrim(category)) between 1 and 80),
  destination_name text,
  paid_by_user_id uuid,
  comment text not null default '',
  created_by uuid not null references auth.users(id),
  updated_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (currency <> 'RUB' or rate_rub_per_unit = 1),
  foreign key (trip_id, paid_by_user_id) references public.trip_members(trip_id, user_id)
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 240),
  destination_name text,
  is_done boolean not null default false,
  created_by uuid not null references auth.users(id),
  updated_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function private.is_trip_member(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select auth.uid() is not null and exists (
    select 1 from public.trip_members tm
    where tm.trip_id = p_trip_id and tm.user_id = auth.uid() and tm.revoked_at is null
  );
$$;

create or replace function private.is_trip_owner(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select auth.uid() is not null and exists (
    select 1 from public.trips t where t.id = p_trip_id and t.owner_id = auth.uid()
  );
$$;
revoke all on function private.is_trip_member(uuid), private.is_trip_owner(uuid) from public, anon;
grant execute on function private.is_trip_member(uuid), private.is_trip_owner(uuid) to authenticated;

create or replace function public.create_trip(
  p_name text,
  p_starts_on date default null,
  p_ends_on date default null,
  p_base_currency text default 'RUB'
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_user_id uuid := auth.uid();
  v_trip_id uuid;
begin
  if v_user_id is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if p_name is null or length(btrim(p_name)) not between 1 and 160 then raise exception 'invalid trip name' using errcode = '22023'; end if;
  if p_starts_on is not null and p_ends_on is not null and p_starts_on > p_ends_on then raise exception 'invalid trip dates' using errcode = '22023'; end if;
  if p_base_currency is null or p_base_currency !~ '^[A-Z]{3}$' then raise exception 'invalid base currency' using errcode = '22023'; end if;
  insert into public.trips(owner_id, name, starts_on, ends_on, base_currency)
  values (v_user_id, btrim(p_name), p_starts_on, p_ends_on, p_base_currency)
  returning id into v_trip_id;
  insert into public.trip_members(trip_id, user_id, role) values (v_trip_id, v_user_id, 'owner');
  return v_trip_id;
end;
$$;

create or replace function public.add_trip_member(p_trip_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_owner_id uuid;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if p_user_id is null or p_user_id = auth.uid() then raise exception 'invalid member' using errcode = '22023'; end if;
  select owner_id into v_owner_id from public.trips where id = p_trip_id for update;
  if not found or v_owner_id <> auth.uid() then raise exception 'owner required' using errcode = '42501'; end if;
  insert into public.trip_members(trip_id, user_id, role, joined_at, revoked_at)
  values (p_trip_id, p_user_id, 'member', now(), null)
  on conflict (trip_id, user_id) do update set role = 'member', joined_at = now(), revoked_at = null;
exception when unique_violation then
  raise exception 'trip already has an active collaborator' using errcode = '23505';
end;
$$;

create or replace function public.remove_trip_member(p_trip_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_owner_id uuid;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  select owner_id into v_owner_id from public.trips where id = p_trip_id for update;
  if not found or v_owner_id <> auth.uid() then raise exception 'owner required' using errcode = '42501'; end if;
  if p_user_id = v_owner_id then raise exception 'cannot revoke owner' using errcode = '22023'; end if;
  update public.trip_members set revoked_at = now()
  where trip_id = p_trip_id and user_id = p_user_id and role = 'member' and revoked_at is null;
end;
$$;

create or replace function private.stamp_record()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.updated_by := auth.uid();
  else
    if new.id is distinct from old.id or new.trip_id is distinct from old.trip_id
      or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at then
      raise exception 'immutable record ownership fields' using errcode = '42501';
    end if;
    new.updated_by := auth.uid();
    new.updated_at := now();
  end if;
  return new;
end;
$$;
revoke all on function private.stamp_record() from public, anon, authenticated;
create trigger materials_stamp before insert or update on public.materials for each row execute function private.stamp_record();
create trigger expenses_stamp before insert or update on public.expenses for each row execute function private.stamp_record();
create trigger tasks_stamp before insert or update on public.tasks for each row execute function private.stamp_record();

create or replace function private.stamp_trip()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if new.id is distinct from old.id or new.owner_id is distinct from old.owner_id or new.created_at is distinct from old.created_at then
    raise exception 'immutable trip ownership fields' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.stamp_trip() from public, anon, authenticated;
create trigger trips_stamp before update on public.trips for each row execute function private.stamp_trip();

alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.materials enable row level security;
alter table public.expenses enable row level security;
alter table public.tasks enable row level security;

create policy trips_select_member on public.trips for select to authenticated using (private.is_trip_member(id));
create policy trips_update_owner on public.trips for update to authenticated using (private.is_trip_owner(id)) with check (private.is_trip_owner(id));
create policy members_select_member on public.trip_members for select to authenticated using (private.is_trip_member(trip_id));
create policy materials_select_member on public.materials for select to authenticated using (private.is_trip_member(trip_id));
create policy materials_insert_member on public.materials for insert to authenticated with check (private.is_trip_member(trip_id));
create policy materials_update_member on public.materials for update to authenticated using (private.is_trip_member(trip_id)) with check (private.is_trip_member(trip_id));
create policy materials_delete_member on public.materials for delete to authenticated using (private.is_trip_member(trip_id));
create policy expenses_select_member on public.expenses for select to authenticated using (private.is_trip_member(trip_id));
create policy expenses_insert_member on public.expenses for insert to authenticated with check (private.is_trip_member(trip_id));
create policy expenses_update_member on public.expenses for update to authenticated using (private.is_trip_member(trip_id)) with check (private.is_trip_member(trip_id));
create policy expenses_delete_member on public.expenses for delete to authenticated using (private.is_trip_member(trip_id));
create policy tasks_select_member on public.tasks for select to authenticated using (private.is_trip_member(trip_id));
create policy tasks_insert_member on public.tasks for insert to authenticated with check (private.is_trip_member(trip_id));
create policy tasks_update_member on public.tasks for update to authenticated using (private.is_trip_member(trip_id)) with check (private.is_trip_member(trip_id));
create policy tasks_delete_member on public.tasks for delete to authenticated using (private.is_trip_member(trip_id));

revoke all on public.trips, public.trip_members, public.materials, public.expenses, public.tasks from public, anon, authenticated;
grant select on public.trips, public.trip_members, public.materials, public.expenses, public.tasks to authenticated;
grant update (name, starts_on, ends_on, base_currency) on public.trips to authenticated;
grant insert (id, trip_id, title, category, destination_name, note, resource_type, external_url, storage_path, version) on public.materials to authenticated;
grant update (title, category, destination_name, note, resource_type, external_url, storage_path, version) on public.materials to authenticated;
grant delete on public.materials to authenticated;
grant insert (id, trip_id, name, amount, currency, rate_rub_per_unit, expense_date, category, destination_name, paid_by_user_id, comment) on public.expenses to authenticated;
grant update (name, amount, currency, rate_rub_per_unit, expense_date, category, destination_name, paid_by_user_id, comment) on public.expenses to authenticated;
grant delete on public.expenses to authenticated;
grant insert (id, trip_id, name, destination_name, is_done) on public.tasks to authenticated;
grant update (name, destination_name, is_done) on public.tasks to authenticated;
grant delete on public.tasks to authenticated;

revoke all on function public.create_trip(text, date, date, text), public.add_trip_member(uuid, uuid), public.remove_trip_member(uuid, uuid) from public, anon;
grant execute on function public.create_trip(text, date, date, text), public.add_trip_member(uuid, uuid), public.remove_trip_member(uuid, uuid) to authenticated;

-- The Storage API remains the only supported object write path; metadata is inserted first.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'travel-documents', 'travel-documents', false, 52428800,
  array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain', 'text/html', 'application/vnd.google-earth.kml+xml', 'application/vnd.google-earth.kmz']
)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy travel_documents_select_member on storage.objects for select to authenticated
using (
  bucket_id = 'travel-documents'
  and exists (
    select 1 from public.materials m
    where m.storage_path = name and private.is_trip_member(m.trip_id)
  )
);
create policy travel_documents_insert_bound_metadata on storage.objects for insert to authenticated
with check (
  bucket_id = 'travel-documents'
  and exists (
    select 1 from public.materials m
    where m.storage_path = name and private.is_trip_member(m.trip_id)
  )
);
create policy travel_documents_update_bound_metadata on storage.objects for update to authenticated
using (
  bucket_id = 'travel-documents'
  and exists (select 1 from public.materials m where m.storage_path = name and private.is_trip_member(m.trip_id))
)
with check (
  bucket_id = 'travel-documents'
  and exists (select 1 from public.materials m where m.storage_path = name and private.is_trip_member(m.trip_id))
);
create policy travel_documents_delete_bound_metadata on storage.objects for delete to authenticated
using (
  bucket_id = 'travel-documents'
  and exists (select 1 from public.materials m where m.storage_path = name and private.is_trip_member(m.trip_id))
);

-- Realtime only carries rows already protected by RLS. Membership rows are deliberately excluded.
do $$
declare
  v_table text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_table in array array['trips', 'materials', 'expenses', 'tasks'] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = v_table
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_table);
      end if;
    end loop;
    -- DELETE events bypass row filtering in Realtime; clients reconcile deletions with normal RLS-protected pulls.
    alter publication supabase_realtime set (publish = 'insert, update');
  end if;
end;
$$;
