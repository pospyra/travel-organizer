import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const allowed = /^(?:index\.html|sw\.js|manifest\.webmanifest|icon\.svg|icon-(?:192|512)\.png|assets\/[\w.-]+\.(?:js|css))$/;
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
  if (name.startsWith('VITE_') && !['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY'].includes(name)) {
    throw new Error(`Unapproved browser environment variable: ${name}`);
  }
}
await check('dist');
console.log('Production file allowlist and known secret formats: OK (not a full secret audit).');
