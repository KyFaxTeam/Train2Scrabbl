// Notifications de Faizers, et rien d'autre : ce fichier ne garde aucune page en
// memoire, le site ouvert est donc toujours la derniere version en ligne.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { /* message illisible : texte par defaut */ }
  e.waitUntil(self.registration.showNotification(m.titre || 'Faizers', {
    body: m.texte || 'Du nouveau au club.',
    icon: 'icon-192.png',
    badge: 'badge-96.png',
    lang: 'fr',
    tag: m.sujet || 'faizers',
    data: { page: m.page || 'stats' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  // La page est toujours une page du site, quel que soit le message recu
  const demande = new URL(String((e.notification.data && e.notification.data.page) || '').replace(/^\/+/, ''), self.registration.scope);
  const cible = demande.href.startsWith(self.registration.scope) ? demande.href : self.registration.scope;
  e.waitUntil((async () => {
    const fenetres = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const ouverte = fenetres.find((f) => f.url.startsWith(self.registration.scope));
    if (ouverte) {
      await ouverte.focus();
      // Le site change de page lui-meme, sans se recharger
      ouverte.postMessage({ type: 'faizers-ouvrir', page: cible.slice(self.registration.scope.length) });
      return;
    }
    await self.clients.openWindow(cible);
  })());
});
