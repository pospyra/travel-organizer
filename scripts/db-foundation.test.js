import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// Real PostgreSQL engine, mocked Supabase service schemas. This does NOT exercise
// Auth HTTP, Storage bytes/signed URLs, Realtime delivery, or the Docker pgTAP suite.
test('migration enforces membership, ownership, same-trip links and private Storage in PostgreSQL', async () => {
  const db = await PGlite.create();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to anon, authenticated;
      grant execute on function auth.uid() to anon, authenticated;
      create schema storage;
      create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, unique(bucket_id,name));
      alter table storage.objects enable row level security;
      grant usage on schema storage to anon, authenticated;
      grant select, insert, update, delete on storage.objects to anon, authenticated;
      create publication supabase_realtime;
    `);
    const migration = await readFile(new URL('../supabase/migrations/20261203000100_shared_trip_foundation.sql', import.meta.url), 'utf8');
    await db.exec(migration);
    const documentsMigration = await readFile(new URL('../supabase/migrations/20261203000200_shared_documents.sql', import.meta.url), 'utf8');
    await db.exec(documentsMigration);
    const owner = '10000000-0000-4000-8000-000000000001';
    const member = '10000000-0000-4000-8000-000000000002';
    const outsider = '10000000-0000-4000-8000-000000000003';
    const extra = '10000000-0000-4000-8000-000000000004';
    await db.query('insert into auth.users(id) values ($1),($2),($3),($4)', [owner, member, outsider, extra]);
    async function as(role, user = '') {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
      await db.exec(`set role ${role}`);
    }
    async function count(table) { return (await db.query(`select count(*)::int as n from ${table}`)).rows[0].n; }
    async function denied(sql, values = [], code = '42501') {
      await assert.rejects(db.query(sql, values), (error) => error.code === code, `${code}: ${sql}`);
    }

    await as('authenticated', owner);
    const trip = (await db.query("select public.create_trip('A') as id")).rows[0].id;
    const otherTrip = (await db.query("select public.create_trip('B') as id")).rows[0].id;
    await db.query('select public.add_trip_member($1,$2)', [trip, member]);
    await denied('select public.add_trip_member($1,$2)', [trip, extra], '23505');
    await denied('select public.remove_trip_member($1,$2)', [trip, owner], '22023');
    const material = '20000000-0000-4000-8000-000000000001';
    const storagePath = `${trip}/${material}/1/test.pdf`;
    await db.query("insert into public.materials(id,trip_id,title,category,resource_type,storage_path) values ($1,$2,'PDF','Documents','file',$3)", [material, trip, storagePath]);
    assert.equal((await db.query('select count(*)::int as n from public.list_shared_documents($1)', [trip])).rows[0].n, 0,
      'file metadata without a Storage object stays pending');
    await db.query("insert into storage.objects(bucket_id,name) values ('travel-documents',$1)", [storagePath]);
    assert.equal((await db.query('select count(*)::int as n from public.list_shared_documents($1)', [trip])).rows[0].n, 1,
      'file appears in shared documents after Storage object is ready');
    assert.equal(await count('storage.objects'), 1);
    const expense = '30000000-0000-4000-8000-000000000001';
    await db.query("insert into public.expenses(id,trip_id,name,amount,currency,rate_rub_per_unit,expense_date,category,paid_by_user_id) values ($1,$2,'Dinner',100,'THB',2.5,current_date,'Food',$3)", [expense, trip, member]);
    assert.equal(String((await db.query('select total_rub from public.expenses')).rows[0].total_rub), '250.00');
    await denied("insert into public.expenses(trip_id,name,amount,currency,rate_rub_per_unit,expense_date,category,paid_by_user_id) values ($1,'Wrong payer',10,'RUB',1,current_date,'Food',$2)", [trip, outsider], '23503');
    await denied("insert into public.materials(trip_id,title,category,resource_type) values ($1,'Missing URL','Plan','link')", [trip], '23514');
    await denied("insert into public.materials(trip_id,title,category,resource_type,external_url) values ($1,'Missing host','Plan','link','https://')", [trip], '23514');
    await denied("insert into public.expenses(trip_id,name,amount,currency,rate_rub_per_unit,expense_date,category) values ($1,'Invalid number','NaN','THB',1,current_date,'Food')", [trip], '23514');
    await denied("insert into public.materials(id,trip_id,title,category,resource_type,storage_path) values (gen_random_uuid(),$1,'Bad path','Plan','file',$2)", [otherTrip, storagePath], '23514');

    await as('authenticated', member);
    assert.equal(await count('public.trips'), 1);
    assert.equal(await count('public.materials'), 1);
    assert.equal(await count('public.expenses'), 1);
    assert.equal(await count('storage.objects'), 1);
    assert.equal((await db.query('select count(*)::int as n from public.list_shared_documents($1)', [trip])).rows[0].n, 1,
      'active member can read ready shared documents');
    assert.equal((await db.query('select created_by from public.materials')).rows[0].created_by, owner);
    await db.query("update public.materials set title='Updated by member' where id=$1", [material]);
    assert.equal((await db.query('select updated_by from public.materials')).rows[0].updated_by, member);
    await denied('update public.materials set created_by=$1 where id=$2', [member, material]);
    await denied('select public.add_trip_member($1,$2)', [trip, outsider]);
    await denied("insert into public.trip_members(trip_id,user_id,role) values ($1,$2,'owner')", [otherTrip, member]);
    await denied("insert into public.tasks(trip_id,name) values ($1,'Wrong trip')", [otherTrip]);
    await denied("insert into storage.objects(bucket_id,name) values ('travel-documents',$1)", [`${otherTrip}/${material}/1/spoof.pdf`]);

    await as('authenticated', outsider);
    for (const table of ['public.trips', 'public.trip_members', 'public.materials', 'public.expenses', 'public.tasks', 'storage.objects']) assert.equal(await count(table), 0, table);
    assert.equal((await db.query('select count(*)::int as n from public.list_shared_documents($1)', [trip])).rows[0].n, 0,
      'outsider cannot list shared documents');
    await denied("insert into public.tasks(trip_id,name) values ($1,'Not mine')", [trip]);
    await denied("insert into storage.objects(bucket_id,name) values ('travel-documents',$1)", [storagePath + '.another']);
    assert.equal((await db.query('delete from public.materials where id=$1 returning id', [material])).rows.length, 0);
    assert.equal((await db.query('delete from storage.objects where name=$1 returning id', [storagePath])).rows.length, 0);

    await as('anon');
    await denied('select * from public.trips');
    await denied("select public.create_trip('Anonymous')");
    await denied('select * from public.list_shared_documents($1)', [trip]);
    assert.equal(await count('storage.objects'), 0);
    await denied("insert into storage.objects(bucket_id,name) values ('travel-documents',$1)", [storagePath + '.anon']);

    await as('authenticated', owner);
    await db.query('select public.remove_trip_member($1,$2)', [trip, member]);
    await as('authenticated', member);
    assert.equal(await count('public.trips'), 0);
    assert.equal(await count('storage.objects'), 0);
    assert.equal((await db.query('select count(*)::int as n from public.list_shared_documents($1)', [trip])).rows[0].n, 0,
      'revoked member cannot list shared documents');
    await denied("insert into public.tasks(trip_id,name) values ($1,'Revoked')", [trip]);
    await as('authenticated', owner);
    assert.equal(await count('public.materials'), 1);
    assert.equal(await count('storage.objects'), 1);
  } finally {
    await db.close();
  }
});
