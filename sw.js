/* Cwk Calendar Robotics Competitions — Service Worker — ทำงานออฟไลน์ + ตรวจกำหนดการและแจ้งเตือนในเบื้องหลัง */
importScripts('./js/core.js');

const VERSION = '2.3.0';
const SHELL_CACHE = `robocal-shell-${VERSION}`;
const DATA_CACHE = 'robocal-data';
const RUNTIME_CACHE = 'robocal-runtime';
const DOCS_CACHE = 'robocal-docs';
const DATA_PATH = './data/competitions.json';

const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/core.js',
  './js/app.js',
  './js/state.js',
  './js/ui.js',
  './js/icons.js',
  './js/charts.js',
  './js/notify.js',
  './js/firebase.js',
  './js/firebase-config.js',
  './js/views/dashboard.js',
  './js/views/calendar.js',
  './js/views/list.js',
  './js/views/detail.js',
  './js/views/alerts.js',
  './js/views/settings.js',
  './js/views/admin.js',
  './icons/favicon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/badge-96.png',
  './icons/apple-touch-icon.png',
  DATA_PATH,
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.addAll(SHELL.filter((u) => u !== DATA_PATH).map((u) => new Request(u, { cache: 'reload' })));
    try {
      const res = await fetch(DATA_PATH, { cache: 'reload' });
      if (res.ok) await (await caches.open(DATA_CACHE)).put(DATA_PATH, res);
    } catch (e) { /* ออฟไลน์ระหว่างติดตั้ง */ }
    // ครั้งแรกที่ติดตั้ง ให้ใช้งานทันที; ครั้งถัดไปรอผู้ใช้กด "อัปเดต"
    if (!self.registration.active) self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = [SHELL_CACHE, DATA_CACHE, RUNTIME_CACHE, DOCS_CACHE];
    for (const key of await caches.keys()) if (!keep.includes(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const msg = event.data || {};
  if (msg.type === 'skip-waiting') self.skipWaiting();
  if (msg.type === 'check') event.waitUntil(checkDeadlines());
});

/* ---------- กลยุทธ์แคช ---------- */
async function networkFirst(request, cacheName, cacheKey) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res.ok) await cache.put(cacheKey || request, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(cacheKey || request, { ignoreSearch: true });
    if (hit) {
      const headers = new Headers(hit.headers);
      headers.set('x-robocal-cache', 'hit');
      return new Response(await hit.blob(), { status: hit.status, statusText: hit.statusText, headers });
    }
    throw err;
  }
}

async function staleWhileRevalidate(event, request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request, { ignoreSearch: true });
  const update = fetch(request).then((res) => {
    if (res.ok || res.type === 'opaque') cache.put(request, res.clone());
    return res;
  }).catch(() => hit);
  if (hit) { event.waitUntil(update.then(() => {}, () => {})); return hit; }
  return update;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    // ข้อมูลและไฟล์ตั้งค่า Firebase: ใช้ฉบับล่าสุดจากเซิร์ฟเวอร์ก่อนเสมอ
    if (url.pathname.endsWith('.json') || url.pathname.endsWith('.ics') || url.pathname.endsWith('/firebase-config.js')) {
      const key = url.origin + url.pathname;
      event.respondWith(networkFirst(req, DATA_CACHE, key));
      return;
    }
    // เอกสาร PDF ในเว็บไซต์ (เช่น docs/…) — เปิดแล้วเก็บไว้ดูออฟไลน์ได้ (เช่น ที่สนามแข่งขันสัญญาณไม่ดี)
    if (url.pathname.toLowerCase().endsWith('.pdf')) {
      event.respondWith(networkFirst(req, DOCS_CACHE, url.origin + url.pathname));
      return;
    }
    if (req.mode === 'navigate') {
      event.respondWith(fetch(req).catch(async () => (await caches.match('./index.html')) || Response.error()));
      return;
    }
    if (url.pathname.endsWith('/sw.js')) return;
    event.respondWith(staleWhileRevalidate(event, req, SHELL_CACHE));
    return;
  }

  // ฟอนต์ และ Firebase SDK (เวอร์ชันคงที่ใน URL) — แคชไว้ใช้ออฟไลน์
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com'
    || (url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/'))) {
    event.respondWith(staleWhileRevalidate(event, req, RUNTIME_CACHE));
  }
  // Firestore / Auth / FCM และอื่น ๆ: ไม่แคช (SDK จัดการแคชข้อมูลเอง)
});

/* ---------- แจ้งเตือนในเบื้องหลัง ---------- */
async function loadCompetitions() {
  const C = self.RoboCore;
  let data = null;
  const fbConfig = await C.kv.get('fbConfig');
  try {
    if (fbConfig && fbConfig.projectId) {
      // โหมด Firebase: อ่าน Firestore ผ่าน REST (ไม่ต้องโหลด SDK ใน Service Worker)
      data = await C.fetchFirestore(fbConfig);
      C.kv.set('lastData', { ...data, _source: 'firebase' });
    } else {
      const res = await networkFirst(new Request(DATA_PATH, { cache: 'no-cache' }), DATA_CACHE, new URL(DATA_PATH, self.location).href);
      data = await res.json();
    }
  } catch (e) {
    data = await C.kv.get('lastData');
  }
  return data ? C.normalize(data).competitions : [];
}

async function checkDeadlines() {
  const list = await loadCompetitions();
  const C = self.RoboCore;
  await C.runNotificationCheck(list, (title, opts) => self.registration.showNotification(title, opts));
  if (self.navigator && 'setAppBadge' in self.navigator) {
    const n = C.computeAlerts(list, new Date(), { window: 7 })
      .filter((a) => ['critical', 'serious', 'warning', 'live'].includes(a.level)).length;
    try { await (n ? self.navigator.setAppBadge(n) : self.navigator.clearAppBadge()); } catch (e) { /* ignore */ }
  }
}

// Android/Chrome: ตรวจเป็นระยะแม้ไม่ได้เปิดแอป (เมื่อติดตั้งแอปแล้ว)
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'robocal-deadlines') event.waitUntil(checkDeadlines());
});

// แจ้งเตือนแบบ Push จาก Firebase Cloud Messaging (ส่งโดย functions/reminders.js)
// payload ของ FCM: { data: { title, body, url, tag }, notification?: {...}, from, fcmMessageId }
self.addEventListener('push', (event) => {
  let p = {};
  try { p = event.data ? event.data.json() : {}; } catch (e) { p = { data: { body: event.data && event.data.text() } }; }
  const d = Object.assign({}, p.notification, p.data);
  const title = d.title || p.title;
  event.waitUntil(title
    ? self.registration.showNotification(title, {
      body: d.body || '',
      tag: d.tag || undefined,
      icon: './icons/icon-192.png',
      badge: './icons/badge-96.png',
      data: { url: d.url || './#/alerts' },
    })
    : checkDeadlines());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || './#/alerts', self.registration.scope).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of all) {
      if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
        await client.focus();
        if ('navigate' in client) return client.navigate(target);
        return undefined;
      }
    }
    return self.clients.openWindow(target);
  })());
});
