// World Claim : le jeu vient toujours du réseau (jamais d'ancienne version), avec une page propre si la connexion est coupée.
const OFF = `<!DOCTYPE html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>World Claim</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a222a;color:#f3e6d8;font:16px/1.5 system-ui,sans-serif;text-align:center}main{padding:24px;max-width:340px}h1{font-size:24px;margin:0 0 8px}p{color:#9cb4b8;margin:0 0 20px}button{font:700 16px system-ui;padding:14px 24px;border:0;border-radius:12px;background:#ff7a45;color:#1b0d05;cursor:pointer}</style><main><h1>Pas de connexion</h1><p>World Claim se joue en ligne. Vérifie ton réseau, puis réessaie.</p><button onclick="location.reload()">Réessayer</button></main><script>addEventListener('online',()=>location.reload())</script></html>`;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => new Response(OFF, { headers: { 'content-type': 'text/html; charset=utf-8' } })));
});

// Messages reçus quand le jeu n'est pas à l'écran
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch (x) {}
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(L => {
    if (L.some(c => c.focused && c.visibilityState === 'visible')) return;
    return self.registration.showNotification(d.title || 'World Claim', { body: d.body || 'Nouveau message', tag: d.tag || 'msg', renotify: true, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', data: { go: d.go || '' } });
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const go = (e.notification.data || {}).go || '';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(L => {
    const c = L[0]; if (c) { c.postMessage({ go }); return c.focus(); }
    return self.clients.openWindow('/#msg=' + encodeURIComponent(go));
  }));
});
