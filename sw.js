// Offline support. Each release gets its own cache; a new release waits until the
// user taps "Reload" in the app (or all app windows were closed), then replaces the old one.
const CACHE = 'zeitkonto-v5';            // raise together with APP_VERSION in app.js
const DATA = 'zeitkonto-data';          // reminder plan shared with the app – never deleted on update
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'fonts/nunito.woff2'];

self.addEventListener('install', e => {
  // cache: 'reload' bypasses the browser's HTTP cache so we really get the new files
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== DATA).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async cache => {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try { const res = await fetch(req); if (res.ok) cache.put(req, res.clone()); return res; }
    catch { return (await cache.match('index.html')) || Response.error(); }
  }));
});

/* ---------- reminders ----------
   The app writes its reminder plan to the DATA cache ({ on, times, days:{'YYYY-MM-DD':true} }).
   When Chrome wakes us up in the background (periodic sync, installed app only, timing up to the browser),
   we show the latest due reminder of today that hasn't been shown yet. */
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
async function readData(name){ try { const r = await (await caches.open(DATA)).match(name); return r ? await r.json() : null; } catch { return null; } }
async function writeData(name, obj){ const c = await caches.open(DATA); await c.put(name, new Response(JSON.stringify(obj), { headers:{ 'Content-Type':'application/json' } })); }
async function remindIfDue(){
  const plan = await readData('reminders.json'); if (!plan || !plan.on) return;
  const now = new Date(), t = ymd(now), hm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  if (!plan.days || !plan.days[t]) return;
  const due = (plan.times || []).filter(x => x <= hm).sort().pop(); if (!due) return;
  const [h, m] = due.split(':').map(Number);
  if (now - new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m) > 3 * 3600e3) return;   // too late to be useful
  const key = `${t} ${due}`, last = await readData('reminders-last.json');
  if (last && last.key >= key) return;
  await writeData('reminders-last.json', { key });
  await self.registration.showNotification('Zeitkonto', { body: 'Time to log your working hours ⏱', tag: 'zk-reminder',
    renotify: true, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: './' } });
}
self.addEventListener('periodicsync', e => { if (e.tag === 'zk-reminder') e.waitUntil(remindIfDue()); });
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});
