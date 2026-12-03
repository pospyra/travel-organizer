import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const command = fileURLToPath(new URL('./check-dist.mjs', import.meta.url));
async function fixture(run) {
  const cwd = await mkdtemp(join(tmpdir(), 'travel-dist-guard-'));
  try {
    await mkdir(join(cwd, 'dist'));
    await writeFile(join(cwd, 'dist/index.html'), '<main>Test shell</main>');
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('VITE_')));
    const check = (extraEnv = {}) => spawnSync(process.execPath, [command], { cwd, env: { ...env, ...extraEnv }, encoding: 'utf8' });
    await run({ cwd, check });
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

test('production guard accepts Vercel public metadata injected during a real CLI invocation', async () => {
  await fixture(async ({ check }) => {
    const result = check({
      VITE_VERCEL_GIT_REPO_ID: '117716146',
      VITE_VERCEL_GIT_REPO_SLUG: 'travel-organizer',
      VITE_VERCEL_GIT_REPO_OWNER: 'example',
      VITE_VERCEL_GIT_PROVIDER: 'github',
      VITE_VERCEL_GIT_COMMIT_SHA: 'a'.repeat(40),
      VITE_VERCEL_GIT_COMMIT_REF: 'main',
      VITE_VERCEL_GIT_COMMIT_MESSAGE: 'Test deployment',
      VITE_VERCEL_GIT_COMMIT_AUTHOR_LOGIN: 'example',
      VITE_VERCEL_GIT_COMMIT_AUTHOR_NAME: 'Example',
      VITE_VERCEL_GIT_PREVIOUS_SHA: 'b'.repeat(40),
      VITE_VERCEL_GIT_PULL_REQUEST_ID: '',
      VITE_VERCEL_ENV: 'production',
      VITE_VERCEL_TARGET_ENV: 'production',
      VITE_VERCEL_URL: 'deployment.example.invalid',
      VITE_VERCEL_BRANCH_URL: 'branch.example.invalid',
      VITE_VERCEL_PROJECT_PRODUCTION_URL: 'app.example.invalid',
      VITE_VERCEL_DEPLOYMENT_ID: 'dpl_test',
      VITE_VERCEL_PROJECT_ID: 'prj_test',
      VITE_SUPABASE_URL: 'https://example.invalid',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'test-public-key',
    });
    assert.equal(result.status, 0, result.stderr);
  });
});

test('production guard still rejects privileged and unknown browser environment names', async () => {
  await fixture(async ({ check }) => {
    for (const name of ['VITE_SERVICE_ROLE_KEY', 'VITE_DATABASE_PASSWORD', 'VITE_VERCEL_SECRET', 'VITE_UNAPPROVED']) {
      const result = check({ [name]: 'test-value' });
      assert.notEqual(result.status, 0, name);
      assert.match(result.stderr, new RegExp(`Unapproved browser environment variable: ${name}`));
    }
  });
});

test('public metadata exception does not bypass production file and embedded-secret checks', async () => {
  await fixture(async ({ cwd, check }) => {
    await writeFile(join(cwd, 'dist/index.html'), 'sb_secret_synthetic_test');
    assert.match(check({ VITE_VERCEL_GIT_REPO_ID: '123' }).stderr, /Secret key detected/);
    const header = Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url');
    await writeFile(join(cwd, 'dist/index.html'), `${header}.${payload}.testsignature`);
    assert.match(check({ VITE_VERCEL_GIT_REPO_ID: '123' }).stderr, /Privileged JWT detected/);
    await writeFile(join(cwd, 'dist/index.html'), '<main>Test shell</main>');
    await writeFile(join(cwd, 'dist/ticket.pdf'), 'test-only');
    assert.match(check().stderr, /Unexpected production file: ticket.pdf/);
  });
});
