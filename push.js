/* Sanctuaire Test: push notifications, page side. window.SPush.
   The browser asks for permission only from a button press (Chrome's rule). Nothing here sends a push by itself:
   the sender is a Supabase Edge Function that checks the person's session first. */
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

  function status() {
    if (!supported()) return Promise.resolve({ supported: false });
    if (!C.vapidPublicKey) return Promise.resolve({ supported: true, configured: false, permission: Notification.permission, installed: installed() });
    return reg().then(function (r) { return r.pushManager.getSubscription(); }).then(function (sub) {
      return { supported: true, configured: true, permission: Notification.permission, subscribed: !!sub, installed: installed() };
    });
  }
  // Turn on: must be called from a button press.
  function enable(token) {
    if (!supported() || !C.vapidPublicKey) return Promise.reject(new Error('unsupported'));
    return Notification.requestPermission().then(function (p) {
      if (p !== 'granted') { var e = new Error('permission'); e.permission = p; throw e; }
      return reg();
    }).then(function (r) {
      return r.pushManager.getSubscription().then(function (sub) { return sub || r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(C.vapidPublicKey) }); });
    }).then(function (sub) {
      var k = keys(sub);
      return rpc('push_save', { p_token: token, p_endpoint: k.endpoint, p_p256dh: k.p256dh, p_auth: k.auth }).then(function (res) { if (!res || !res.ok) throw new Error(res && res.error || 'save'); return res; });
    });
  }
  // Called whenever the Profile page opens: keeps the saved subscription current (a browser may replace it).
  function resync(token) {
    if (!supported() || !C.vapidPublicKey || Notification.permission !== 'granted') return Promise.resolve(null);
    return reg().then(function (r) { return r.pushManager.getSubscription(); }).then(function (sub) {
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
  // target: 'self' = the devices of the signed-in person, 'other' = the other person's devices
  function send(token, target) {
    return fetch(PUSH_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: C.supabaseKey }, body: JSON.stringify({ token: token, kind: 'test', target: target }) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'HTTP ' + r.status }; }).then(function (j) { j.http = r.status; return j; }); });
  }
  // The last pushes this phone received, written by the service worker at the moment each arrived.
  function log() {
    return reg().then(function (r) {
      return new Promise(function (ok) {
        var q = indexedDB.open('sanctuaire-push:' + r.scope, 1);
        q.onupgradeneeded = function () { q.result.createObjectStore('log', { keyPath: 'at' }); };
        q.onerror = function () { ok([]); };
        q.onsuccess = function () {
          var db = q.result, g = db.transaction('log').objectStore('log').getAll();
          g.onsuccess = function () { db.close(); ok(g.result.sort(function (a, b) { return b.at - a.at; }).slice(0, 8)); };
          g.onerror = function () { db.close(); ok([]); };
        };
      });
    }).catch(function () { return []; });
  }
  window.SPush = { supported: supported, installed: installed, status: status, enable: enable, resync: resync, disable: disable, send: send, log: log };
})();
