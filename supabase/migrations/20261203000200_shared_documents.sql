alter table public.materials
  add column original_name text check (length(original_name) between 1 and 255);
grant insert (original_name) on public.materials to authenticated;

-- The row reserves the upload path before Storage can accept the file.
-- Present it in the shared list only after Storage has recorded the object.
create function public.list_shared_documents(p_trip_id uuid)
returns setof public.materials
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select m.*
  from public.materials m
  where m.trip_id = p_trip_id
    and private.is_trip_member(p_trip_id)
    and (
      m.resource_type = 'link'
      or exists (
        select 1 from storage.objects o
        where o.bucket_id = 'travel-documents' and o.name = m.storage_path
      )
    );
$$;

revoke all on function public.list_shared_documents(uuid) from public, anon;
grant execute on function public.list_shared_documents(uuid) to authenticated;
