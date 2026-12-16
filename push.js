/* Sanctuaire Test: push notifications, page side (v2.3.0). window.SPush.
   Permission is asked only from a button press (Chrome's rule). Nothing here sends a push by itself: the sender is a Supabase
   Edge Function that checks the person's session first and then sends, checks that the phone confirmed, and retries. */
(function () {
  var C = window.SANCTUAIRE || {};
  var PUSH_URL = C.pushUrl || ((C.supabaseUrl || '') + '/functions/v1/push');
  function b64uToBytes(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); }
  function supported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
  function installed() { return window.matchMedia && matchMedia('(display-mode: standalone)').matches; }
  function reg() { return navigator.serviceWorker.ready; }
  function rpc(fn, args) {
    return fetch(C.supabaseUrl + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: C.supabaseKey }, body: JSON.stringify(args) })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }
  function keys(sub) { var j = sub.toJSON(); return { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }; }
  function idb(scope) {
    return new Promise(function (ok, no) {
      var q = indexedDB.open('sanctuaire-push:' + scope, 2);
      q.onupgradeneeded = function () { var d = q.result; if (!d.objectStoreNames.contains('log')) d.createObjectStore('log', { keyPath: 'at' }); if (!d.objectStoreNames.contains('cfg')) d.createObjectStore('cfg'); };
      q.onsuccess = function () { ok(q.result); }; q.onerror = function () { no(q.error); };
    });
  }
  // The service worker cannot read config.js, so the page leaves it the server address (public values only).
  function saveCfg(r) {
    return idb(r.scope).then(function (db) {
      return new Promise(function (ok) { var tx = db.transaction('cfg', 'readwrite'); tx.objectStore('cfg').put({ url: C.supabaseUrl, key: C.supabaseKey, vapid: C.vapidPublicKey }, 'main'); tx.oncomplete = function () { db.close(); ok(); }; tx.onerror = function () { db.close(); ok(); }; });
    }).catch(function () { /* the service worker then simply cannot acknowledge; the push still shows */ });
  }

  function status() {
    if (!supported()) return Promise.resolve({ supported: false });
    if (!C.vapidPublicKey) return Promise.resolve({ supported: true, configured: false, permission: Notification.permission, installed: installed() });
    return reg().then(function (r) { return r.pushManager.getSubscription(); }).then(function (sub) {
      return { supported: true, configured: true, permission: Notification.permission, subscribed: !!sub, installed: installed() };
    });
  }
  function enable(token) {
    if (!supported() || !C.vapidPublicKey) return Promise.reject(new Error('unsupported'));
    return Notification.requestPermission().then(function (p) {
      if (p !== 'granted') { var e = new Error('permission'); e.permission = p; throw e; }
      return reg();
    }).then(function (r) {
      return saveCfg(r).then(function () { return r.pushManager.getSubscription(); }).then(function (sub) { return sub || r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(C.vapidPublicKey) }); });
    }).then(function (sub) {
      var k = keys(sub);
      return rpc('push_save', { p_token: token, p_endpoint: k.endpoint, p_p256dh: k.p256dh, p_auth: k.auth }).then(function (res) { if (!res || !res.ok) throw new Error(res && res.error || 'save'); return res; });
    });
  }
  // Whenever a page that cares opens: keep the saved subscription (and the worker's server address) current.
  function resync(token) {
    if (!supported() || !C.vapidPublicKey || Notification.permission !== 'granted') return Promise.resolve(null);
    return reg().then(function (r) { return saveCfg(r).then(function () { return r.pushManager.getSubscription(); }); }).then(function (sub) {
      if (!sub) return null; var k = keys(sub);
      return rpc('push_save', { p_token: token, p_endpoint: k.endpoint, p_p256dh: k.p256dh, p_auth: k.auth });
    }).catch(function () { return null; });
  }
  function disable(token) {
    return reg().then(function (r) { return r.pushManager.getSubscription(); }).then(function (sub) {
      if (!sub) return { ok: true }; var ep = sub.endpoint;
      return sub.unsubscribe().then(function () { return rpc('push_remove', { p_token: token, p_endpoint: ep }); });
    });
  }
  // target: 'self' = the signed-in person's devices, 'other' = the other person's. opts: { n, total, delay (seconds, 0-60) }
  function send(token, target, opts) {
    opts = opts || {};
    var body = { token: token, kind: 'test', target: target, n: opts.n || null, total: opts.total || null, delay: opts.delay || 0 };
    return fetch(PUSH_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: C.supabaseKey }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'HTTP ' + r.status }; }).then(function (j) { j.http = r.status; return j; }); });
  }
  function result(token, id) { return rpc('push_result', { p_token: token, p_id: id }); }
  function recent(token) { return rpc('push_recent', { p_token: token }); }
  // The last pushes this phone received, written by the service worker at the moment each arrived.
  function log() {
    return reg().then(function (r) {
      return idb(r.scope).then(function (db) {
        return new Promise(function (ok) {
          var g = db.transaction('log').objectStore('log').getAll();
          g.onsuccess = function () { db.close(); ok(g.result.sort(function (a, b) { return b.at - a.at; }).slice(0, 8)); };
          g.onerror = function () { db.close(); ok([]); };
        });
      });
    }).catch(function () { return []; });
  }
  window.SPush = { supported: supported, installed: installed, status: status, enable: enable, resync: resync, disable: disable, send: send, result: result, recent: recent, log: log };
})();
