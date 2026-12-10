// 离线缓存：App 自己的文件只用这个版本缓存里的（缓存里没有才去网上取），保证同一时间所有文件都是同一个版本。
// 新版本只通过「改了 VERSION 的新 sw.js」整批下载、整批换上；以前在后台一个个更新文件，可能新旧文件混在一起出错。
// 字体是外部文件，照旧：先用缓存，同时在后台更新。
const VERSION = '2.0.0-beta53'; // 和 js/base.js 的 APP_VERSION 保持一致；改了它，手机才会去下载新版
const CACHE = 'study-bank-' + VERSION;
const SHELL = [
  './',
  './index.html',
  './js/html.js',
  './js/base.js',
  './js/sync.js',
  './js/timer.js',
  './js/undo.js',
  './js/today.js',
  './js/special.js',
  './js/draw.js',
  './js/records.js',
  './js/settings.js',
  './js/modals.js',
  './js/attend.js',
  './js/attsync.js',
  './js/main.js',
  './logic.js',
  './attendance.js',
  './i18n.js',
  './i18n-en.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches
      .keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
// 点系统通知：回到已经开着的 App（没有就打开一个）
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const c of list) if ('focus' in c) return c.focus();
      return self.clients.openWindow('./');
    })
  );
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const isFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (url.origin !== location.origin && !isFont) return;
  e.respondWith(
    caches.open(CACHE).then(async cache => {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit && !isFont) return hit; // 自己的文件：缓存里有就直接用，不在后台偷偷换
      const net = fetch(req)
        .then(res => {
          if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
          return res;
        })
        .catch(() => null);
      if (hit) {
        e.waitUntil(net);
        return hit;
      }
      const res = await net;
      return res || (req.mode === 'navigate' ? cache.match('./index.html') : new Response('', { status: 504 }));
    })
  );
});
