const CACHE = 'cmr-v138';
const SHELL = ['./', 'index.html', 'pasta.html', 'css/style.css', 'js/app.js', 'js/rotinas.js', 'js/tempo.js', 'js/servicos.js', 'js/navio.js', 'js/manuais.js', 'js/tripcerts.js', 'js/capa.js', 'js/pasta.js', 'js/assinaturas.js', 'js/encerrar.js', 'js/scanner.js', 'js/pdfleve.js', 'js/listas.js', 'js/bandeiras.js', 'js/noticias.js', 'js/contrato.js', 'js/salvatagem.js', 'js/cir.js', 'js/passagem.js', 'js/fluig.js', 'js/enfermaria.js', 'js/recebimentos.js', 'js/distancia.js', 'js/arrastar.js', 'js/inatividade.js', 'js/controlecert.js', 'js/mensais.js', 'js/ultimas.js', 'js/nr12.js', 'js/cozinha.js', 'js/bbs.js', 'js/config.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/logo_chief_mate.png', 'icons/logo_controle.png', 'manifest-bordo.webmanifest', 'icons/bordo-192.png'];

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // rede primeiro (pega atualizações), cache se estiver offline
  // no-cache: sempre confere com o servidor se o arquivo mudou (o iPhone segurava a versão antiga por até 10 min)
  e.respondWith(fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(r => { const c = r.clone(); caches.open(CACHE).then(cc => cc.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch { d = { title: 'Chief Mate Routine', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Chief Mate Routine', { body: d.body || '', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: d.url || './' }, tag: d.tag || undefined, renotify: !!d.tag, requireInteraction: !!d.fixo }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window' }).then(ws => { for (const w of ws) { if ('focus' in w) return w.focus(); } return clients.openWindow(e.notification.data.url || './'); }));
});
