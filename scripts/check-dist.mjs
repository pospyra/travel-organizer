import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const allowed = /^(?:index\.html|sw\.js|manifest\.webmanifest|icon\.svg|icon-(?:192|512)\.png|assets\/[\w.-]+\.(?:js|css))$/;
// Vercel injects documented public framework metadata into Vite builds.
// Keep explicit names: a blanket VITE_VERCEL_* exception could admit secrets.
// https://vercel.com/docs/environment-variables/framework-environment-variables
const allowedBrowserEnv = new Set([
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_PUBLISHABLE_KEY',
  'VITE_VERCEL_ENV',
  'VITE_VERCEL_TARGET_ENV',
  'VITE_VERCEL_URL',
  'VITE_VERCEL_BRANCH_URL',
  'VITE_VERCEL_PROJECT_PRODUCTION_URL',
  'VITE_VERCEL_DEPLOYMENT_ID',
  'VITE_VERCEL_PROJECT_ID',
  'VITE_VERCEL_GIT_PROVIDER',
  'VITE_VERCEL_GIT_REPO_SLUG',
  'VITE_VERCEL_GIT_REPO_OWNER',
  'VITE_VERCEL_GIT_REPO_ID',
  'VITE_VERCEL_GIT_COMMIT_REF',
  'VITE_VERCEL_GIT_COMMIT_SHA',
  'VITE_VERCEL_GIT_COMMIT_MESSAGE',
  'VITE_VERCEL_GIT_COMMIT_AUTHOR_LOGIN',
  'VITE_VERCEL_GIT_COMMIT_AUTHOR_NAME',
  'VITE_VERCEL_GIT_PREVIOUS_SHA',
  'VITE_VERCEL_GIT_PULL_REQUEST_ID',
]);
async function check(dir, relative = '') {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const name = relative + entry.name;
    if (entry.isDirectory() && name === 'assets') await check(join(dir, entry.name), name + '/');
    else {
      if (!entry.isFile() || !allowed.test(name)) throw new Error(`Unexpected production file: ${name}`);
      if (!name.endsWith('.png')) {
        const contents = await readFile(join(dir, entry.name), 'utf8');
        if (/sb_secret_[A-Za-z0-9_-]+/.test(contents)) throw new Error(`Secret key detected in ${name}`);
        for (const match of contents.matchAll(/eyJ[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+/g)) {
          let payload;
          try { payload = JSON.parse(Buffer.from(match[1], 'base64url').toString()); } catch { continue; }
          if (payload.role === 'service_role') throw new Error(`Privileged JWT detected in ${name}`);
        }
      }
    }
  }
}
for (const name of Object.keys(process.env)) {
  if (name.startsWith('VITE_') && !allowedBrowserEnv.has(name)) {
    throw new Error(`Unapproved browser environment variable: ${name}`);
  }
}
await check('dist');
console.log('Production file allowlist and known secret formats: OK (not a full secret audit).');
