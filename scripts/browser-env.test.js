import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const viteCli = join(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js');
const viteConfig = join(projectRoot, 'vite.config.js');

test('real Vite build exposes only approved app env and keeps Vite builtins', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'travel-vite-env-'));
  try {
    await mkdir(join(cwd, 'src'));
    await mkdir(join(cwd, 'public'));
    await writeFile(join(cwd, 'index.html'), '<script type="module" src="./src/main.js"></script>');
    await writeFile(join(cwd, 'src/main.js'), `
      const allEnv = JSON.stringify(import.meta.env);
      const directValues = [import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY];
      const builtins = [import.meta.env.MODE, import.meta.env.PROD, import.meta.env.DEV, import.meta.env.BASE_URL];
      const platformValues = [import.meta.env.VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG, import.meta.env.VITE_VERCEL_FUTURE_METADATA_MARKER, import.meta.env.VITE_VERCEL_SECRET_MARKER];
      window.__envProbe = { allEnv, directValues, builtins, platformValues };
    `);
    await writeFile(join(cwd, 'public/manifest.webmanifest'), '{}');
    await writeFile(join(cwd, 'public/icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    await writeFile(join(cwd, 'public/icon-192.png'), 'synthetic');
    await writeFile(join(cwd, 'public/icon-512.png'), 'synthetic');
    await writeFile(join(cwd, '.env.production'), [
      'VITE_SUPABASE_URL_SECRET_MARKER=dotenv-adjacent-secret-marker',
      'VITE_DATABASE_PASSWORD=dotenv-unapproved-app-marker',
    ].join('\n'));

    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('VITE_')));
    Object.assign(env, {
      VITE_SUPABASE_URL: 'https://approved.example.invalid',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'approved-publishable-marker',
      VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG: '{"secret":"observability-config-marker"}',
      VITE_VERCEL_FUTURE_METADATA_MARKER: 'future-platform-metadata-marker',
      VITE_VERCEL_SECRET_MARKER: 'platform-secret-marker',
    });
    const result = spawnSync(process.execPath, [viteCli, 'build', '--config', viteConfig], {
      cwd,
      env,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);

    const assetNames = await readdir(join(cwd, 'dist', 'assets'));
    const chunks = await Promise.all(assetNames
      .filter((name) => /\.js$/i.test(name))
      .map((name) => readFile(join(cwd, 'dist', 'assets', name), 'utf8')));
    const bundle = chunks.join('\n');
    assert.ok(bundle.includes('https://approved.example.invalid'));
    assert.ok(bundle.includes('approved-publishable-marker'));
    assert.ok(bundle.includes('VITE_SUPABASE_URL'));
    assert.ok(bundle.includes('VITE_SUPABASE_PUBLISHABLE_KEY'));
    for (const marker of [
      'observability-config-marker',
      'future-platform-metadata-marker',
      'platform-secret-marker',
      'dotenv-adjacent-secret-marker',
      'dotenv-unapproved-app-marker',
      'VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG',
    ]) {
      assert.equal(bundle.includes(marker), false, `unexpected browser exposure: ${marker}`);
    }
    // Execute only this synthetic fixture bundle; don't couple assertions to a
    // particular minifier's spelling of booleans or object keys.
    const sandbox = {
      window: {},
      document: { createElement: () => ({ relList: { supports: () => true } }) },
    };
    runInNewContext(bundle, sandbox, { timeout: 1000 });
    const probe = sandbox.window.__envProbe;
    const allEnv = JSON.parse(probe.allEnv);
    assert.deepEqual(Array.from(probe.directValues), [
      'https://approved.example.invalid', 'approved-publishable-marker',
    ]);
    assert.deepEqual(Array.from(probe.builtins), ['production', true, false, './']);
    assert.deepEqual(Array.from(probe.platformValues), [undefined, undefined, undefined]);
    assert.equal(allEnv.MODE, 'production');
    assert.equal(allEnv.PROD, true);
    assert.equal(allEnv.DEV, false);
    assert.equal(allEnv.BASE_URL, './');
    assert.deepEqual(Object.keys(allEnv).filter((name) => name.startsWith('VITE_')).sort(), [
      'VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_URL',
    ]);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
