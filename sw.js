/* Sanctuaire Test service worker.
   1. It caches nothing on purpose: every page comes from the network, so an update uploaded to GitHub always shows.
   2. It receives pushes. A push carries only a kind, a short id, the time it was sent and a language: never any text.
      The words shown come from this file. Chrome requires every push to show a notification, so one is always shown.
   3. It keeps a small log of the last pushes (when each arrived) so the Profile page can show timings. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* network only */ });

const TEXT = {
  test: { en: ['Sanctuaire Test', 'Test push'], fr: ['Sanctuaire Test', 'Notification de test'] },
};
const STAGING = /-staging\/$/.test(self.registration.scope);
const dbName = () => 'sanctuaire-push:' + self.registration.scope;       // the two apps share one web address: keep their logs apart

function logOpen() {
  return new Promise((ok, no) => {
    const r = indexedDB.open(dbName(), 1);
    r.onupgradeneeded = () => r.result.createObjectStore('log', { keyPath: 'at' });
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function logAdd(row) {
  try {
    const db = await logOpen();
    await new Promise((ok, no) => {
      const tx = db.transaction('log', 'readwrite'), st = tx.objectStore('log');
      st.put(row);
      const all = st.getAllKeys(); all.onsuccess = () => { const k = all.result.sort(); for (let i = 0; i < k.length - 30; i++) st.delete(k[i]); };
      tx.oncomplete = ok; tx.onerror = () => no(tx.error);
    });
    db.close();
  } catch (e) { /* the log is only a help; never let it block the notification */ }
}
const hms = (t) => new Date(t).toLocaleTimeString([], { hour12: false });

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = {}; }
  const lang = d.l === 'fr' ? 'fr' : 'en', arrived = Date.now();
  const kind = TEXT[d.k] ? d.k : 'test';
  const t = TEXT[kind][lang];
  let body = t[1];
  if (kind === 'test' && Number.isFinite(d.t)) {
    const secs = Math.max(0, Math.round((arrived - d.t) / 1000));
    body += lang === 'fr' ? ` · envoyée ${hms(d.t)} · reçue ${hms(arrived)} (${secs} s)` : ` · sent ${hms(d.t)} · arrived ${hms(arrived)} (${secs} s)`;
  }
  event.waitUntil((async () => {
    await logAdd({ at: arrived, id: String(d.id || ''), kind, sent: Number.isFinite(d.t) ? d.t : null });
    await self.registration.showNotification((STAGING ? '[STAGING] ' : '') + t[0], {
      body, tag: 'sanctuaire-' + kind, renotify: true,
      icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: '#/profile' },
    });
    for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) c.postMessage({ type: 'push-log' });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = self.registration.scope + ((event.notification.data && event.notification.data.url) || '');
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const mine = all.find((c) => c.url.startsWith(self.registration.scope));
    if (mine) { await mine.focus(); try { await mine.navigate(target); } catch (e) { /* navigation not allowed: the page stays where it is */ } return; }
    await self.clients.openWindow(target);
  })());
});
