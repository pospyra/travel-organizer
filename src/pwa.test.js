import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createShellFingerprint, createServiceWorkerSource, offlineShellPlugin } from '../vite.config.js';

test('shell fingerprint changes when index, public icons, or compiled code changes', () => {
  const files = [
    ['index.html', Buffer.from('<main>one</main>')],
    ['manifest.webmanifest', Buffer.from('{}')],
    ['icon.svg', Buffer.from('<svg/>')],
    ['icon-192.png', Buffer.from('icon-small')],
    ['icon-512.png', Buffer.from('icon-large')],
    ['assets/app.js', Buffer.from('const app = 1')],
    ['assets/app.css', Buffer.from('body { color: red }')],
  ];
  const fingerprint = createShellFingerprint(files);
  assert.equal(createShellFingerprint([...files].reverse()), fingerprint);
  for (const path of ['index.html', 'icon.svg', 'icon-192.png', 'icon-512.png', 'assets/app.js', 'assets/app.css']) {
    const changed = files.map(([file, contents]) => [file, file === path ? Buffer.concat([contents, Buffer.from(' changed')]) : contents]);
    assert.notEqual(createShellFingerprint(changed), fingerprint, `${path} must advance the shell version`);
  }
});

test('written worker precaches only shell assets and waits for all clients to close', async () => {
  const outputDir = await mkdtemp(join(tmpdir(), 'travel-shell-test-'));
  try {
    await mkdir(join(outputDir, 'assets'));
    const files = {
      'index.html': 'shell',
      'manifest.webmanifest': '{}',
      'icon.svg': '<svg/>',
      'icon-192.png': 'small',
      'icon-512.png': 'large',
      'assets/app.js': 'js',
      'assets/app.css': 'css',
      'assets/private.json': '{"secret":true}',
    };
    await Promise.all(Object.entries(files).map(([path, content]) => writeFile(join(outputDir, path), content)));

    await offlineShellPlugin().writeBundle({ dir: outputDir });
    const source = await readFile(join(outputDir, 'sw.js'), 'utf8');
    assert.match(source, /travel-shell-[a-f0-9]{20}/);
    assert.match(source, /\.\/assets\/app\.js/);
    assert.match(source, /\.\/assets\/app\.css/);
    assert.doesNotMatch(source, /private\.json|secret/);
    assert.doesNotMatch(source, /skipWaiting|clients\.claim/);
    assert.match(source, /key\.startsWith\('travel-shell-'\)/);
    assert.match(source, /cache\.match\(request,\{ignoreVary:true\}\)/);
    assert.match(source, /url\.origin!==self\.location\.origin/);
    assert.match(source, /if\(!SHELL_PATHS\.has\(url\.pathname\)\)return/);
    assert.doesNotMatch(source, /caches\.delete\([^)]*indexedDB/i);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

class FakeTarget {
  listeners = new Map();
  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) || [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }
  dispatch(type) {
    for (const listener of this.listeners.get(type) || []) listener({ target: this });
  }
}

function fakeDom() {
  const nodes = [];
  const page = new FakeTarget();
  page.visibilityState = 'visible';
  page.body = { append: (node) => nodes.push(node) };
  page.createElement = () => {
    const node = {
      attributes: {},
      classList: { toggle(name, enabled) { node.attributes[name] = enabled; } },
      setAttribute(name, value) { node.attributes[name] = value; },
      remove() { node.removed = true; },
    };
    nodes.push(node);
    return node;
  };
  return { page, nodes, browserWindow: new FakeTarget() };
}

async function loadClientModule() {
  const source = (await readFile(new URL('./pwa.js', import.meta.url), 'utf8')).replace("import './pwa.css';", '');
  return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
}

test('registration failure is announced and retries on reconnect; waiting update is announced without reload', async () => {
  const dom = fakeDom();
  globalThis.document = dom.page;
  globalThis.window = dom.browserWindow;
  const registration = new FakeTarget();
  registration.waiting = null;
  registration.updateCalls = 0;
  registration.update = async () => { registration.updateCalls += 1; };
  const installing = new FakeTarget();
  installing.state = 'installing';
  const serviceWorker = new FakeTarget();
  serviceWorker.controller = {};
  let reloads = 0;
  dom.browserWindow.location = { reload() { reloads += 1; } };
  let attempts = 0;
  serviceWorker.register = async (path) => {
    assert.equal(path, './sw.js');
    attempts += 1;
    if (attempts === 1) throw new Error('offline');
    return registration;
  };
  const { registerPwa } = await loadClientModule();

  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    assert.equal(await registerPwa(serviceWorker), null);
  } finally {
    console.error = originalConsoleError;
  }
  assert.match(dom.nodes.at(-1).textContent, /Не удалось включить офлайн-режим/);
  dom.browserWindow.dispatch('online');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(attempts, 2);
  assert.equal(registration.updateCalls, 1);

  registration.installing = installing;
  registration.dispatch('updatefound');
  installing.state = 'installed';
  installing.dispatch('statechange');
  assert.match(dom.nodes.at(-1).textContent, /Сохраните изменения и закройте все окна приложения/);
  assert.equal(reloads, 0);
});
