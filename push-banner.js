/* Sanctuaire Test: in-app notification banner (v2.3.0). Loaded on every page by hub-bar.js.
   When a push arrives while the app is on screen, the service worker hands it to this file instead of showing a system
   notification. Here we control the look (own banner), the sound (own chime) and the vibration.
   One banner at a time: a new one replaces the old one. */
(function () {
  if (window.SPushBanner || !('serviceWorker' in navigator)) return;
  var CSS =
    '.spb{position:fixed;left:12px;right:12px;top:calc(env(safe-area-inset-top,0px) + 8px);z-index:2000;max-width:520px;margin:0 auto;display:flex;align-items:center;gap:12px;' +
    'padding:12px 14px;border-radius:18px;background:linear-gradient(135deg,#0F1A3A,#26362D);color:#FFFBF3;border:1px solid #B8862F;box-shadow:0 10px 30px rgba(15,26,58,.45);' +
    'font:400 15px/1.35 Inter,system-ui,sans-serif;transform:translateY(-140%);opacity:0;transition:transform .35s cubic-bezier(.2,.9,.3,1),opacity .25s;cursor:pointer}' +
    '.spb.in{transform:none;opacity:1}.spb svg{flex:none;width:34px;height:34px}.spb b{display:block;font:600 16px/1.25 Fraunces,Georgia,serif;color:#F3D58A}' +
    '.spb span{display:block;overflow-wrap:anywhere}.spb button{flex:none;min-width:44px;min-height:44px;border:0;background:none;color:#FFFBF3;font-size:22px;cursor:pointer;opacity:.8}' +
    '@media (prefers-reduced-motion:reduce){.spb{transition:opacity .2s;transform:none}}';
  var STAR = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 3l4.6 15.4L44 24l-15.4 5.6L24 45l-4.6-15.4L4 24l15.4-5.6z" fill="#F3D58A"/><path d="M7 41h9l4-7 5 10 4-8 3 5h9" fill="none" stroke="#B8862F" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var BASE = document.currentScript && document.currentScript.src ? new URL('./', document.currentScript.src).href : location.origin + '/';
  var el = null, timer = null, ctx = null, last = { sound: 'none', vibrate: 'none', at: 0 };

  function chime() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return 'unsupported';
      ctx = ctx || new AC();
      if (ctx.state === 'suspended') ctx.resume();
      if (ctx.state !== 'running') return 'blocked';
      var t0 = ctx.currentTime + 0.02, master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
      [[523.25, 0], [659.25, 0.18], [783.99, 0.36]].forEach(function (n) {
        var o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = n[0];
        g.gain.setValueAtTime(0.0001, t0 + n[1]); g.gain.exponentialRampToValueAtTime(0.45, t0 + n[1] + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + n[1] + 0.9);
        o.connect(g); g.connect(master); o.start(t0 + n[1]); o.stop(t0 + n[1] + 0.95);
      });
      return 'played';
    } catch (e) { return 'error'; }
  }
  function buzz(p) { try { return navigator.vibrate ? (navigator.vibrate(p) ? 'done' : 'blocked') : 'unsupported'; } catch (e) { return 'error'; } }
  function hide() { if (!el) return; var e = el; el = null; clearTimeout(timer); e.classList.remove('in'); setTimeout(function () { e.remove(); }, 400); }
  function show(info) {
    if (!document.getElementById('spb-css')) { var s = document.createElement('style'); s.id = 'spb-css'; s.textContent = CSS; document.head.appendChild(s); }
    if (el) { el.remove(); clearTimeout(timer); }                       // a new banner replaces the old one
    el = document.createElement('div'); el.className = 'spb'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
    el.innerHTML = STAR + '<div style="flex:1;min-width:0"><b></b><span></span></div><button type="button" aria-label="Close">×</button>';
    el.querySelector('b').textContent = info.title || 'Sanctuaire Test'; el.querySelector('span').textContent = info.body || '';
    el.querySelector('button').onclick = function (ev) { ev.stopPropagation(); hide(); };
    el.onclick = function () { hide(); location.href = BASE + 'sanctuaire-test4/'; };
    document.body.appendChild(el);
    requestAnimationFrame(function () { requestAnimationFrame(function () { if (el) el.classList.add('in'); }); });
    timer = setTimeout(hide, 7000);
    last = { sound: chime(), vibrate: buzz(info.vibrate || [120, 70, 120]), at: Date.now() };
    return last;
  }
  navigator.serviceWorker.addEventListener('message', function (e) {
    var d = e.data || {};
    if (d.type === 'push-show' && document.visibilityState === 'visible') {
      var r = show(d.info || {}); if (e.ports && e.ports[0]) e.ports[0].postMessage({ shown: true, sound: r.sound, vibrate: r.vibrate });
    } else if (d.type === 'push-show' && e.ports && e.ports[0]) e.ports[0].postMessage({ shown: false });
  });
  // sound can only start after the person has touched the page once: prepare it on the first touch
  ['pointerdown', 'keydown'].forEach(function (n) { addEventListener(n, function prime() { try { var AC = window.AudioContext || window.webkitAudioContext; if (AC) { ctx = ctx || new AC(); if (ctx.state === 'suspended') ctx.resume(); } } catch (x) { /* ignore */ } removeEventListener(n, prime, true); }, true); });
  window.SPushBanner = { show: show, hide: hide, last: function () { return last; }, soundReady: function () { return !!ctx && ctx.state === 'running'; } };
})();
