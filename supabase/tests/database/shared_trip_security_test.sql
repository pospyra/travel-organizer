begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
-- Test-only synthetic metadata: no backing files are created, and everything is
-- rolled back below. Allow the Storage API's delete session setting so DELETE
-- assertions exercise RLS rather than the platform's direct-SQL safety trigger.
set local storage.allow_delete_query = 'true';
select no_plan();

create temporary table _ids (key text primary key, id uuid not null);
grant select on _ids to authenticated;

insert into auth.users (id, aud, role, email, encrypted_password, created_at, updated_at)
values
 ('10000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'owner@example.test', '', now(), now()),
 ('10000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'member@example.test', '', now(), now()),
 ('10000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'outsider@example.test', '', now(), now()),
 ('10000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'extra@example.test', '', now(), now());

select has_table('public', 'trips', 'trips table exists');
select has_table('public', 'trip_members', 'membership table exists');
select has_table('public', 'materials', 'materials table exists');
select has_table('public', 'expenses', 'expenses table exists');
select has_table('public', 'tasks', 'tasks table exists');
select ok(not has_table_privilege('anon', 'public.trips', 'select'), 'anon has no trip read privilege');
select ok(not has_function_privilege('anon', 'public.add_trip_member(uuid,uuid)', 'execute'), 'anon cannot call membership RPC');

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
set local role authenticated;
select public.create_trip('Trip A', null, null, 'RUB');
select public.create_trip('Trip B', null, null, 'RUB');
reset role;

insert into _ids select 'trip_a', id from public.trips where name = 'Trip A';
insert into _ids select 'trip_b', id from public.trips where name = 'Trip B';

set local role authenticated;
select public.add_trip_member((select id from _ids where key = 'trip_a'), '10000000-0000-4000-8000-000000000002');
select throws_ok(
  $$select public.add_trip_member((select id from _ids where key = 'trip_a'), '10000000-0000-4000-8000-000000000004')$$,
  '23505'::char(5), NULL::text, 'a trip cannot have a second active collaborator'
);
select throws_ok(
  $$select public.add_trip_member((select id from _ids where key = 'trip_a'), '10000000-0000-4000-8000-000000000001')$$,
  '22023'::char(5), NULL::text, 'owner cannot add themself as a collaborator'
);
reset role;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
set local role authenticated;
select is((select count(*)::integer from public.trips), 1, 'member sees only the shared trip');
select is((select count(*)::integer from public.trip_members), 2, 'member sees only shared-trip memberships');
select throws_ok(
  $$select public.add_trip_member((select id from _ids where key = 'trip_a'), '10000000-0000-4000-8000-000000000004')$$,
  '42501'::char(5), NULL::text, 'member cannot grant membership'
);
select throws_ok(
  $$insert into public.trip_members (trip_id, user_id, role) values ((select id from _ids where key='trip_b'), '10000000-0000-4000-8000-000000000002', 'owner')$$,
  '42501'::char(5), NULL::text, 'client cannot write arbitrary membership rows'
);
reset role;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
set local role authenticated;
select is((select count(*)::integer from public.trips), 0, 'outsider cannot read trips');
select is((select count(*)::integer from public.materials), 0, 'outsider cannot read materials');
reset role;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
set local role authenticated;
select lives_ok(
  $$insert into public.materials (id, trip_id, title, category, resource_type, storage_path) values ('20000000-0000-4000-8000-000000000001', (select id from _ids where key='trip_a'), 'A file', 'Ticket', 'file', (select id::text from _ids where key='trip_a') || '/20000000-0000-4000-8000-000000000001/1/ticket.pdf')$$,
  'file material accepts a preselected stable UUID for its bound storage path'
);
select lives_ok(
  $$insert into public.materials (id, trip_id, title, category, resource_type, storage_path) values ('20000000-0000-4000-8000-000000000002', (select id from _ids where key='trip_b'), 'B file', 'Ticket', 'file', (select id::text from _ids where key='trip_b') || '/20000000-0000-4000-8000-000000000002/1/ticket.pdf')$$,
  'second trip file metadata is valid'
);
select throws_ok(
  $$insert into public.materials (id, trip_id, title, category, resource_type, external_url) values ('20000000-0000-4000-8000-000000000005', (select id from _ids where key='trip_a'), 'Null link', 'Plan', 'link', null)$$,
  '23514'::char(5), NULL::text, 'link metadata rejects a NULL external URL'
);
select throws_ok(
  $$insert into public.materials (trip_id, title, category, resource_type, storage_path) select (select id from _ids where key='trip_a'), 'Spoof', 'Plan', 'file', id::text || '/20000000-0000-4000-8000-000000000001/1/file.pdf' from public.trips where name='Trip A'$$,
  '23514'::char(5), NULL::text, 'material cannot bind a storage path from another trip'
);
insert into storage.objects (bucket_id, name) values
 ('travel-documents', (select id::text from _ids where key='trip_a') || '/20000000-0000-4000-8000-000000000001/1/ticket.pdf'),
 ('travel-documents', (select id::text from _ids where key='trip_b') || '/20000000-0000-4000-8000-000000000002/1/ticket.pdf');
select is((select count(*)::integer from storage.objects where bucket_id = 'travel-documents'), 2, 'owner can read both trip objects');
reset role;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
set local role authenticated;
select is((select count(*)::integer from storage.objects where bucket_id = 'travel-documents'), 1, 'active member can see only their trip object');
select lives_ok(
  $$insert into public.materials (id, trip_id, title, category, resource_type, storage_path) values ('20000000-0000-4000-8000-000000000003', (select id from _ids where key='trip_a'), 'Member file', 'Ticket', 'file', (select id::text from _ids where key='trip_a') || '/20000000-0000-4000-8000-000000000003/1/member.pdf')$$,
  'member can create same-trip metadata with a stable UUID'
);
select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('travel-documents', (select id::text from _ids where key='trip_a') || '/20000000-0000-4000-8000-000000000003/1/member.pdf')$$,
  'member can insert an object with matching same-trip metadata'
);
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('travel-documents', (select id::text from _ids where key='trip_b') || '/20000000-0000-4000-8000-000000000002/1/ticket.pdf')$$,
  '42501'::char(5), NULL::text, 'member cannot insert an object using another trip metadata path'
);
select throws_ok(
  $$update storage.objects set name = (select id::text from _ids where key='trip_b') || '/20000000-0000-4000-8000-000000000002/1/ticket.pdf' where bucket_id = 'travel-documents' and name = (select id::text from _ids where key='trip_a') || '/20000000-0000-4000-8000-000000000003/1/member.pdf'$$,
  '42501'::char(5), NULL::text, 'member cannot retarget an object to another trip path'
);
delete from storage.objects where bucket_id = 'travel-documents' and name = (select id::text from _ids where key='trip_a') || '/20000000-0000-4000-8000-000000000003/1/member.pdf';
select is((select count(*)::integer from storage.objects where bucket_id = 'travel-documents' and name like (select id::text from _ids where key='trip_b') || '/%'), 0, 'member cannot read another trip object');
delete from storage.objects where bucket_id = 'travel-documents' and name like (select id::text from _ids where key='trip_b') || '/%';
reset role;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
set local role authenticated;
select is((select count(*)::integer from storage.objects where bucket_id = 'travel-documents' and name like (select id::text from _ids where key='trip_b') || '/%'), 1, 'member delete attempt leaves the other trip object intact');
reset role;
reset role;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
set local role authenticated;
select is((select count(*)::integer from storage.objects where bucket_id = 'travel-documents'), 0, 'outsider cannot read storage objects');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('travel-documents', (select id::text from _ids where key='trip_a') || '/20000000-0000-4000-8000-000000000001/1/ticket.pdf')$$,
  '42501'::char(5), NULL::text, 'outsider cannot write storage objects'
);
reset role;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
set local role authenticated;
select lives_ok(
  $$insert into public.expenses (trip_id, name, amount, currency, rate_rub_per_unit, expense_date, category, paid_by_user_id) values ((select id from _ids where key='trip_a'), 'Dinner', 100, 'THB', 2.5, current_date, 'Food', '10000000-0000-4000-8000-000000000002')$$,
  'member payer from same trip is valid'
);
select is((select total_rub from public.expenses where name = 'Dinner'), 250.00::numeric, 'RUB total is generated with exact numeric rounding');
select throws_ok(
  $$insert into public.expenses (trip_id, name, amount, currency, rate_rub_per_unit, expense_date, category, paid_by_user_id) values ((select id from _ids where key='trip_a'), 'Wrong payer', 100, 'RUB', 1, current_date, 'Food', '10000000-0000-4000-8000-000000000003')$$,
  '23503'::char(5), NULL::text, 'payer from another trip cannot be linked'
);
select throws_ok(
  $$insert into public.expenses (trip_id, name, amount, currency, rate_rub_per_unit, expense_date, category) values ((select id from _ids where key='trip_a'), 'Wrong RUB rate', 10, 'RUB', 2, current_date, 'Food')$$,
  '23514'::char(5), NULL::text, 'RUB expense rate must remain exactly one'
);
select lives_ok(
  $$insert into public.tasks (id, trip_id, name) values ('30000000-0000-4000-8000-000000000001', (select id from _ids where key='trip_a'), 'Stable task')$$,
  'task insert accepts a stable client UUID'
);
reset role;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
set local role authenticated;
select public.remove_trip_member((select id from _ids where key = 'trip_a'), '10000000-0000-4000-8000-000000000002');
reset role;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
set local role authenticated;
select is((select count(*)::integer from public.trips), 0, 'revoked member loses trip access');
select is((select count(*)::integer from storage.objects where bucket_id = 'travel-documents'), 0, 'revoked member loses storage object access');
reset role;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
set local role anon;
select is((select count(*)::integer from storage.objects where bucket_id = 'travel-documents'), 0, 'anon cannot read private storage objects');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('travel-documents', 'arbitrary/file.pdf')$$,
  '42501'::char(5), NULL::text, 'anon cannot write storage objects'
);
reset role;

select ok((select pubinsert and pubupdate and not pubdelete and not pubtruncate from pg_publication where pubname = 'supabase_realtime'), 'Realtime publication sends only INSERT and UPDATE events');
select ok(exists (
  select 1 from pg_catalog.pg_policies where schemaname = 'storage' and tablename = 'objects'
    and policyname = 'travel_documents_select_member'
), 'private object select policy exists');
select ok(exists (
  select 1 from pg_catalog.pg_policies where schemaname = 'storage' and tablename = 'objects'
    and policyname = 'travel_documents_insert_bound_metadata'
), 'object insert policy exists');
select ok(exists (
  select 1 from pg_catalog.pg_policies where schemaname = 'storage' and tablename = 'objects'
    and policyname = 'travel_documents_update_bound_metadata'
), 'object update policy exists');
select ok(exists (
  select 1 from pg_catalog.pg_policies where schemaname = 'storage' and tablename = 'objects'
    and policyname = 'travel_documents_delete_bound_metadata'
), 'object delete policy exists');
select is((select public from storage.buckets where id = 'travel-documents'), false, 'travel document bucket is private');
select is((select file_size_limit from storage.buckets where id = 'travel-documents'), 52428800::bigint, 'bucket limit is 50 MiB');

select * from finish();
rollback;

