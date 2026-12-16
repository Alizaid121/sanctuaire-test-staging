/* Sanctuaire Test service worker (v2.3.0).
   1. Caches nothing on purpose: pages always come from the network, so an update on GitHub shows at once.
   2. Receives pushes. A push carries only a kind, a short id, the send time, a language and (for the test) a counter:
      never any text of yours. The words shown come from this file.
   3. On every push it first tells the server "this phone got it" (push_ack). That is the proof of delivery the sender uses.
   4. If the app is open on screen it shows our own in-app banner (own look, own sound) instead of a system notification;
      if no open page confirms within 800 ms, or the app is not on screen, it shows the system notification.
   5. Every notification uses one tag, so a new one REPLACES the old one and only the latest stays. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* network only */ });

const TEXT = { test: { en: ['Sanctuaire Test', 'Test notification'], fr: ['Sanctuaire Test', 'Notification de test'] } };
const STAGING = /-staging\/$/.test(self.registration.scope);
const SCOPE = self.registration.scope;
const OPEN = 'sanctuaire-test4/';
const VIBRATE = [120, 70, 120, 70, 260];
const b64uToBytes = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); };

// ---- small storage shared with the pages (log of arrivals + the server address) ----
function idb() {
  return new Promise((ok, no) => {
    const r = indexedDB.open('sanctuaire-push:' + SCOPE, 2);
    r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('log')) d.createObjectStore('log', { keyPath: 'at' }); if (!d.objectStoreNames.contains('cfg')) d.createObjectStore('cfg'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function cfgGet() {
  try { const db = await idb(); const v = await new Promise((ok, no) => { const g = db.transaction('cfg').objectStore('cfg').get('main'); g.onsuccess = () => ok(g.result); g.onerror = () => no(g.error); }); db.close(); return v || null; } catch (e) { return null; }
}
async function logAdd(row) {
  try {
    const db = await idb();
    await new Promise((ok, no) => {
      const tx = db.transaction('log', 'readwrite'), st = tx.objectStore('log'); st.put(row);
      const all = st.getAllKeys(); all.onsuccess = () => { const k = all.result.sort(); for (let i = 0; i < k.length - 30; i++) st.delete(k[i]); };
      tx.oncomplete = ok; tx.onerror = () => no(tx.error);
    });
    db.close();
  } catch (e) { /* the log is only a help; it must never block a notification */ }
}
async function rpc(cfg, fn, args) {
  const r = await fetch(cfg.url + '/rest/v1/rpc/' + fn, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', apikey: cfg.key }, body: JSON.stringify(args) });
  return r.ok;
}
const hms = (t) => new Date(t).toLocaleTimeString([], { hour12: false });

// ask every visible page to show the in-app banner; true if one confirmed within 800 ms
async function showInApp(info) {
  const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const seen = all.filter((c) => c.visibilityState === 'visible');
  if (!seen.length) return false;
  const answers = seen.map((c) => new Promise((ok) => {
    const ch = new MessageChannel(); let done = false;
    const end = (v) => { if (!done) { done = true; ok(v); } };
    ch.port1.onmessage = (e) => end(!!(e.data && e.data.shown));
    setTimeout(() => end(false), 800);
    try { c.postMessage({ type: 'push-show', info }, [ch.port2]); } catch (e) { end(false); }
  }));
  return (await Promise.all(answers)).some(Boolean);
}

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = {}; }
  const arrived = Date.now(), lang = d.l === 'fr' ? 'fr' : 'en', kind = TEXT[d.k] ? d.k : 'test';
  const id = typeof d.id === 'string' ? d.id.slice(0, 32) : '';
  const t = TEXT[kind][lang];
  let body = t[1];
  if (Number.isFinite(d.n) && Number.isFinite(d.of) && d.of > 1) body += ` ${d.n}/${d.of}`;
  if (kind === 'test' && Number.isFinite(d.t)) {
    const secs = Math.max(0, Math.round((arrived - d.t) / 1000));
    body += lang === 'fr' ? ` · envoyée ${hms(d.t)} · reçue ${hms(arrived)} (${secs} s)` : ` · sent ${hms(d.t)} · arrived ${hms(arrived)} (${secs} s)`;
  }
  const title = (STAGING ? '[STAGING] ' : '') + t[0];
  event.waitUntil((async () => {
    // 1. proof of delivery (first, and never blocking the notification)
    const cfg = await cfgGet();
    const ack = cfg && id ? rpc(cfg, 'push_ack', { p_id: id }).catch(() => false) : Promise.resolve(false);
    // 2. our own banner when the app is on screen, else the system notification
    let inApp = false;
    try { inApp = await showInApp({ title, body, kind, id, lang, vibrate: VIBRATE }); } catch (e) { inApp = false; }
    if (!inApp) {
      await self.registration.showNotification(title, {
        body, tag: 'sanctuaire', renotify: true, silent: false, vibrate: VIBRATE,
        icon: 'icons/icon-192.png', badge: 'icons/notif-badge.png', image: 'assets/notif-banner.png',
        timestamp: Number.isFinite(d.t) ? d.t : arrived, data: { url: OPEN },
      });
    }
    await logAdd({ at: arrived, id, kind, sent: Number.isFinite(d.t) ? d.t : null, shown: inApp ? 'app' : 'system' });
    await ack;
    for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) c.postMessage({ type: 'push-log' });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = SCOPE + ((event.notification.data && event.notification.data.url) || OPEN);
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const mine = all.find((c) => c.url.startsWith(SCOPE));
    if (mine) { await mine.focus(); try { await mine.navigate(target); } catch (e) { /* the page stays where it is */ } return; }
    await self.clients.openWindow(target);
  })());
});

// A browser may replace a subscription. The old address is the proof of who we are: swap it on the server.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    const cfg = await cfgGet(); if (!cfg || !cfg.vapid) return;
    const sub = event.newSubscription || await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(cfg.vapid) });
    const j = sub.toJSON(), old = event.oldSubscription && event.oldSubscription.endpoint;
    if (old) await rpc(cfg, 'push_swap', { p_old: old, p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
  })());
});
