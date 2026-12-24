import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const directory = path.resolve('dist');
const files = (
  await readdir(directory, { recursive: true, withFileTypes: true })
)
  .filter(
    (entry) =>
      entry.isFile() && !entry.name.endsWith('.map') && entry.name !== 'sw.js',
  )
  .map(
    (entry) =>
      '/' +
      path
        .relative(directory, path.join(entry.parentPath, entry.name))
        .split(path.sep)
        .join('/'),
  );
const index = path.join(directory, 'index.html');
// Shown when the app does not start, for example during an update of the website. The app
// replaces it. Three seconds keep it out of a usual start.
const notStarted = `<style>@keyframes late{to{visibility:visible}}</style><div style="visibility:hidden;animation:late 0s 3s forwards;margin:auto;padding:24px;font:16px/1.6 sans-serif;color:#66736C"><p>MedKit is still loading. If this stays, <a href="/">open it again</a>.</p><p lang="zh-CN">MedKit 还在加载。如果一直停在这里，请<a href="/">重新打开</a>。</p></div>`;
const html = (await readFile(index, 'utf8'))
  .replace(/<title>.*?<\/title>/, '<title>MedKit</title>')
  // Lets the app paint behind the notch and the home indicator. Shell adds the insets.
  .replace('shrink-to-fit=no', 'viewport-fit=cover')
  .replace('<div id="root"></div>', `<div id="root">${notStarted}</div>`)
  .replace(
    '</head>',
    '<meta name="theme-color" content="#315D4A"><meta name="description" content="Your medicine cabinet, actual doses, and health history. Local first."><link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icon.svg"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><meta name="apple-mobile-web-app-title" content="MedKit"></head>',
  );
await writeFile(index, html);
const hash = createHash('sha256');
for (const file of files)
  hash.update(await readFile(path.join(directory, file)));
const cache = `medkit-shell-${hash.digest('hex').slice(0, 12)}`;
await writeFile(
  path.join(directory, 'sw.js'),
  `
const CACHE = ${JSON.stringify(cache)};
const FILES = ${JSON.stringify(files)};
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('medkit-shell-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));
// The newest page, or the saved one when the network fails or takes too long.
async function page(request) {
  const saved = await caches.match('/index.html');
  const latest = fetch(request).then(response => response.status < 500 ? response : saved ?? response);
  if (!saved) return latest;
  const slow = new Promise(resolve => setTimeout(resolve, 4000, saved));
  return Promise.race([latest, slow]).catch(() => saved);
}
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (['/api/', '/connect/', '/mcp', '/authorize', '/token', '/revoke', '/.well-known/'].some(prefix => url.pathname.startsWith(prefix))) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(page(event.request));
  } else if (FILES.includes(url.pathname)) {
    event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request)));
  }
});
`,
);
console.log(
  `Offline shell: ${files.length} public assets. No health records are cached by the service worker.`,
);
