import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { createCloud } from '../src/cloud.js';

function statusFromLocalCli() {
  const cli = fileURLToPath(new URL('../node_modules/supabase/dist/supabase.js', import.meta.url));
  const runCli = args => execFileSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  });

  let help;
  try {
    help = runCli(['status', '--help']);
  } catch {
    throw new Error('Cannot inspect pinned local Supabase CLI status help.');
  }
  if (!/--output,?\s+-o\s+choice[\s\S]*?choices:[^\n]*\bjson\b/i.test(help)) {
    throw new Error('Pinned Supabase CLI does not document JSON status output.');
  }

  let output;
  try {
    output = runCli(['status', '--output', 'json']);
  } catch {
    throw new Error('Pinned Supabase CLI could not read local status. Start the disposable database first.');
  }

  const start = output.indexOf('{');
  const end = output.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('Local Supabase CLI did not return status JSON.');
  try {
    return JSON.parse(output.slice(start, end + 1));
  } catch {
    throw new Error('Local Supabase CLI returned invalid status JSON.');
  }
}

function field(status, names, description) {
  for (const name of names) {
    const value = status[name] ?? status[name.toLowerCase()];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  throw new Error(`Local Supabase status is missing ${description}.`);
}

function assertLoopback(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Local Supabase API URL is invalid.');
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (parsed.protocol !== 'http:' || !['localhost', '127.0.0.1', '::1'].includes(hostname)) {
    throw new Error('Refusing integration fixtures outside an HTTP loopback Supabase instance.');
  }
}

function createApiClient(url, key, session) {
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    ...(session ? { accessToken: async () => session.access_token } : {}),
  });
}

async function safe(promise, label) {
  try {
    const result = await promise;
    if (result && typeof result === 'object' && 'data' in result && 'error' in result) {
      if (result.error) throw result.error;
      return result.data;
    }
    return result;
  } catch (error) {
    const code = typeof error?.code === 'string' ? ` (${error.code})` : '';
    throw new Error(`${label} failed${code}.`);
  }
}

function isForbidden(error) {
  const status = Number(error?.status ?? error?.statusCode ?? error?.context?.status);
  const code = String(error?.code ?? '');
  const message = String(error?.message ?? '');
  return status === 401 || status === 403 || status === 404 || code === '42501' ||
    /row-level security|permission denied|not authorized|object not found|bucket not found/i.test(message);
}

async function expectDenied(promise, label) {
  try {
    const result = await promise;
    if (result?.error) {
      if (isForbidden(result.error)) return;
      throw new Error(`${label} returned an unexpected API error.`);
    }
    const data = result && typeof result === 'object' && 'data' in result ? result.data : result;
    if (Array.isArray(data) && data.length === 0) return;
  } catch (error) {
    if (isForbidden(error)) return;
    throw new Error(`${label} could not be verified.`);
  }
  throw new Error(`${label} unexpectedly succeeded.`);
}

function syntheticFile(name, bytes) {
  return new File([bytes], name, { type: 'text/plain' });
}

async function main() {
  const status = statusFromLocalCli();
  const url = field(status, ['API_URL', 'api_url'], 'API_URL');
  const anonKey = field(status, ['ANON_KEY', 'anon_key', 'PUBLISHABLE_KEY', 'publishable_key'], 'anon key');
  const serviceKey = field(status, ['SERVICE_ROLE_KEY', 'service_role_key', 'SECRET_KEY', 'secret_key'], 'admin key');
  assertLoopback(url);

  const cloud = createCloud(url, anonKey);
  const admin = createApiClient(url, serviceKey);
  const records = [];
  const suffix = randomUUID();
  const users = ['a', 'b', 'c'].map(letter => ({
    email: `shared-api-${letter}-${suffix}@example.test`,
    password: randomBytes(32).toString('base64url'),
  }));

  try {
    for (const credentials of users) {
      const created = await safe(admin.auth.admin.createUser({
        ...credentials,
        email_confirm: true,
      }), 'Synthetic Auth user setup');
      assert.ok(created?.user?.id, 'admin API returns a synthetic user id');
      records.push(created.user.id);
    }

    const sessions = [];
    for (const credentials of users) {
      const signedIn = await safe(cloud.auth.signInWithPassword(credentials), 'Synthetic Auth sign-in');
      assert.ok(signedIn?.session?.access_token, 'anon-key Auth sign-in returns a session');
      sessions.push(signedIn.session);
    }
    const [sessionA, sessionB, sessionC] = sessions;
    const a = cloud.forSession(sessionA);
    const b = cloud.forSession(sessionB);
    const c = cloud.forSession(sessionC);
    const apiA = createApiClient(url, anonKey, sessionA);
    const apiB = createApiClient(url, anonKey, sessionB);
    const apiC = createApiClient(url, anonKey, sessionC);
    const anon = createApiClient(url, anonKey);

    const tripId = await safe(a.createTrip(`Disposable shared API ${suffix}`), 'Owner trip creation');
    await safe(a.addMember(tripId, sessionB.user.id), 'Owner membership grant');
    await expectDenied(b.addMember(tripId, sessionC.user.id), 'Member membership escalation');
    await expectDenied(apiB.from('trip_members').insert({
      trip_id: tripId,
      user_id: sessionC.user.id,
      role: 'owner',
    }), 'Direct membership escalation');

    const pendingId = randomUUID();
    const pendingPath = `${tripId}/${pendingId}/1/original.txt`;
    await safe(apiA.from('materials').insert({
      id: pendingId,
      trip_id: tripId,
      title: 'Synthetic pending fixture',
      category: 'Integration test',
      resource_type: 'file',
      storage_path: pendingPath,
      original_name: 'pending.txt',
    }), 'Pending metadata setup');
    assert.equal((await safe(a.listDocuments(tripId), 'Pending document listing')).some(row => row.id === pendingId), false,
      'unbacked file metadata remains hidden');

    const bytesA = new TextEncoder().encode(`synthetic A ${suffix}`);
    const materialA = {
      id: randomUUID(), name: 'Synthetic A', category: 'Integration test', city: '', note: '',
      file: syntheticFile('synthetic-a.txt', bytesA),
    };
    const uploadedA = await safe(a.uploadDocument(tripId, materialA), 'A document upload');
    const retryA = await safe(a.uploadDocument(tripId, materialA), 'A document retry');
    assert.equal(retryA.id, uploadedA.id, 'retry keeps the stable document identity');
    assert.equal(retryA.alreadyUploaded, true, 'retry is deduplicated');
    const docsA = await safe(a.listDocuments(tripId), 'Ready document listing');
    assert.ok(docsA.some(row => row.id === uploadedA.id), 'uploaded object appears in ready documents');
    assert.equal(docsA.some(row => row.id === pendingId), false, 'pending object stays hidden');
    const rowA = docsA.find(row => row.id === uploadedA.id);
    const downloadedByB = await safe(b.downloadDocument(rowA), 'B document download');
    assert.deepEqual(new Uint8Array(await downloadedByB.arrayBuffer()), bytesA, 'B receives A actual bytes');

    const bytesB = new TextEncoder().encode(`synthetic B ${suffix}`);
    const materialB = {
      id: randomUUID(), name: 'Synthetic B', category: 'Integration test', city: '', note: '',
      file: syntheticFile('synthetic-b.txt', bytesB),
    };
    const uploadedB = await safe(b.uploadDocument(tripId, materialB), 'B document upload');
    const rowB = (await safe(a.listDocuments(tripId), 'A reverse document listing')).find(row => row.id === uploadedB.id);
    assert.ok(rowB, 'A sees B ready upload');
    const downloadedByA = await safe(a.downloadDocument(rowB), 'A reverse document download');
    assert.deepEqual(new Uint8Array(await downloadedByA.arrayBuffer()), bytesB, 'A receives B actual bytes');

    await safe(cloud.auth.signOut({ scope: 'local' }), 'Synthetic sign-out');
    assert.equal((await safe(cloud.auth.getSession(), 'Session after sign-out')).session, null);
    const signedInAgain = await safe(cloud.auth.signInWithPassword(users[1]), 'B sign-in again');
    assert.ok((await safe(cloud.forSession(signedInAgain.session).listDocuments(tripId),
      'Shared documents after sign-in')).some(row => row.id === uploadedA.id));

    const directPath = rowA.storage_path;
    const originalDirect = await safe(apiB.storage.from('travel-documents').download(directPath), 'Authenticated direct Storage read');
    assert.deepEqual(new Uint8Array(await originalDirect.arrayBuffer()), bytesA, 'direct Storage read returns original bytes');
    const changedBytes = new TextEncoder().encode(`changed ${suffix}`);
    await safe(apiA.storage.from('travel-documents').update(directPath, changedBytes, { contentType: 'text/plain' }), 'Authenticated direct Storage change');
    const changedDirect = await safe(apiB.storage.from('travel-documents').download(directPath), 'Changed direct Storage read');
    assert.deepEqual(new Uint8Array(await changedDirect.arrayBuffer()), changedBytes, 'direct Storage change persists');

    await safe(apiA.storage.from('travel-documents').upload(pendingPath, new TextEncoder().encode(`direct write ${suffix}`), {
      contentType: 'text/plain', upsert: false,
    }), 'Authenticated direct Storage write');
    assert.ok((await safe(a.listDocuments(tripId), 'Direct-write readiness listing')).some(row => row.id === pendingId),
      'direct Storage write makes its reserved metadata ready');
    const privatePositiveControl = await safe(apiB.storage.from('travel-documents').download(pendingPath), 'Authenticated private Storage positive control');
    assert.deepEqual(new Uint8Array(await privatePositiveControl.arrayBuffer()), new TextEncoder().encode(`direct write ${suffix}`),
      'authenticated private read succeeds for the object used in the public-read check');

    const publicUrl = `${url}/storage/v1/object/public/travel-documents/${pendingPath.split('/').map(encodeURIComponent).join('/')}`;
    const publicRead = await fetch(publicUrl, { redirect: 'manual' });
    assert.ok(publicRead.status >= 400 && publicRead.status < 500, 'private object public route returns an HTTP 4xx denial');

    await safe(apiA.storage.from('travel-documents').remove([directPath]), 'Authenticated direct Storage delete');
    assert.equal((await safe(a.listDocuments(tripId), 'Post-delete readiness listing')).some(row => row.id === uploadedA.id), false,
      'deleted object is no longer ready');

    await expectDenied(c.listTrips(), 'Outsider trip read');
    await expectDenied(apiC.from('materials').select('id').eq('trip_id', tripId), 'Outsider direct REST read');
    await expectDenied(apiC.from('materials').insert({
      trip_id: tripId, title: 'Outsider document', category: 'Integration test',
      resource_type: 'link', external_url: 'https://example.test/outsider',
    }), 'Outsider direct document insert');
    await expectDenied(apiC.from('tasks').insert({ trip_id: tripId, name: `Outsider ${suffix}` }), 'Outsider direct REST write');
    await expectDenied(apiC.from('materials').update({ title: 'Outsider modification' }).eq('id', uploadedB.id).select('id'), 'Outsider REST update');
    await expectDenied(apiC.from('materials').delete().eq('id', uploadedB.id).select('id'), 'Outsider REST delete');
    await expectDenied(apiC.storage.from('travel-documents').download(pendingPath), 'Outsider direct Storage read');
    await expectDenied(apiC.storage.from('travel-documents').update(rowB.storage_path, new Uint8Array([1]), {
      contentType: 'text/plain',
    }), 'Outsider direct Storage change');
    await expectDenied(apiC.storage.from('travel-documents').remove([rowB.storage_path]), 'Outsider direct Storage delete');
    const deniedId = randomUUID();
    const deniedPath = `${tripId}/${deniedId}/1/original.txt`;
    await safe(apiA.from('materials').insert({
      id: deniedId, trip_id: tripId, title: 'Synthetic denied-write fixture', category: 'Integration test',
      resource_type: 'file', storage_path: deniedPath, original_name: 'denied.txt',
    }), 'Denied-write metadata setup');
    await expectDenied(apiC.storage.from('travel-documents').upload(deniedPath, new Uint8Array([1]), {
      contentType: 'text/plain', upsert: false,
    }), 'Outsider direct Storage write');
    const unchanged = (await safe(a.listDocuments(tripId), 'Post-outsider mutation listing')).find(row => row.id === uploadedB.id);
    assert.ok(unchanged, 'outsider REST and Storage writes leave the shared row present');
    const unchangedBytes = await safe(a.downloadDocument(unchanged), 'Post-outsider mutation byte check');
    assert.deepEqual(new Uint8Array(await unchangedBytes.arrayBuffer()), bytesB, 'outsider Storage mutation leaves file bytes unchanged');
    assert.equal(unchanged.title, 'Synthetic B', 'outsider REST mutation leaves metadata unchanged');
    await expectDenied(anon.from('trips').select('id'), 'Anonymous trip read');
    await expectDenied(anon.from('trips').insert({ name: 'Anonymous synthetic trip' }), 'Anonymous REST write');
    await expectDenied(anon.storage.from('travel-documents').download(pendingPath), 'Anonymous Storage read');
    await expectDenied(anon.storage.from('travel-documents').upload(deniedPath, new Uint8Array([1]), {
      contentType: 'text/plain', upsert: false,
    }), 'Anonymous Storage write');

    await safe(a.removeMember(tripId, sessionB.user.id), 'Owner membership revocation');
    assert.equal((await safe(b.listTrips(), 'Revoked member trip listing')).some(trip => trip.id === tripId), false,
      'revoked member loses REST trip visibility');
    await expectDenied(b.downloadDocument(rowB), 'Revoked member document download');
    await expectDenied(apiB.from('materials').select('id').eq('trip_id', tripId), 'Revoked member direct REST read');
    await expectDenied(apiB.from('tasks').insert({ trip_id: tripId, name: `Revoked ${suffix}` }), 'Revoked member direct REST write');
    await expectDenied(apiB.storage.from('travel-documents').download(rowB.storage_path), 'Revoked member direct Storage read');

    console.log('Disposable local Supabase shared API integration checks passed.');
  } finally {
    for (const id of records.reverse()) {
      try {
        await admin.auth.admin.deleteUser(id);
      } catch {
        // Cleanup is best-effort; never print fixture credentials or tokens.
      }
    }
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Disposable local Supabase integration check failed.');
  process.exitCode = 1;
});
