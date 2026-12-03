import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';

const PUBLIC_SHELL_FILES = [
  'index.html',
  'manifest.webmanifest',
  'icon.svg',
  'icon-192.png',
  'icon-512.png',
];

export function createShellFingerprint(files) {
  const hash = createHash('sha256');
  for (const [path, contents] of [...files].sort(([left], [right]) => left.localeCompare(right))) {
    hash.update(path);
    hash.update('\0');
    hash.update(contents);
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 20);
}

export function createServiceWorkerSource(cacheName, shellFiles) {
  const paths = shellFiles.map((file) => `./${file}`);
  return `const CACHE=${JSON.stringify(cacheName)};
const FILES=${JSON.stringify(paths)};
const SHELL_PATHS=new Set(FILES.map(file=>new URL(file,self.registration.scope).pathname));
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('travel-shell-')&&key!==CACHE).map(key=>caches.delete(key))))));
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin)return;
  if(request.mode==='navigate'){
    if(url.pathname!==new URL('./',self.registration.scope).pathname&&url.pathname!==new URL('./index.html',self.registration.scope).pathname)return;
    event.respondWith(caches.open(CACHE).then(cache=>cache.match('./index.html',{ignoreVary:true})).then(response=>response||fetch(request)));
    return;
  }
  if(!SHELL_PATHS.has(url.pathname))return;
  event.respondWith(caches.open(CACHE).then(cache=>cache.match(request,{ignoreVary:true})).then(response=>response||fetch(request)));
});
`;
}

export function offlineShellPlugin() {
  return {
    name: 'offline-shell',
    async writeBundle(outputOptions) {
      const outputDir = resolve(outputOptions.dir || 'dist');
      const shellPaths = [...PUBLIC_SHELL_FILES];
      const assetDir = join(outputDir, 'assets');
      // Only built JavaScript and CSS are application shell code. This intentionally
      // excludes arbitrary public files and any runtime or user data.
      const { readdir } = await import('node:fs/promises');
      let assets = [];
      try {
        assets = (await readdir(assetDir, { withFileTypes: true }))
          .filter((entry) => entry.isFile() && /\.(?:m?js|css)$/i.test(entry.name))
          .map((entry) => `assets/${entry.name}`);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      shellPaths.push(...assets.sort());

      const fingerprintFiles = await Promise.all(shellPaths.map(async (path) => {
        const contents = await readFile(join(outputDir, path));
        return [path, contents];
      }));
      const cacheName = `travel-shell-${createShellFingerprint(fingerprintFiles)}`;
      const source = createServiceWorkerSource(cacheName, shellPaths);
      await mkdir(outputDir, { recursive: true });
      await writeFile(join(outputDir, 'sw.js'), source, 'utf8');
    },
  };
}

export default defineConfig(({ mode }) => {
  // Platform and user-defined VITE_* variables must not be copied wholesale into
  // the browser bundle. Only the two public Supabase client settings are exposed.
  const appEnv = loadEnv(mode, process.cwd(), [
    'VITE_SUPABASE_URL',
    'VITE_SUPABASE_PUBLISHABLE_KEY',
  ]);

  return {
    base: './',
    envPrefix: [],
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(appEnv.VITE_SUPABASE_URL ?? ''),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(appEnv.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''),
    },
    plugins: [offlineShellPlugin()],
  };
});
