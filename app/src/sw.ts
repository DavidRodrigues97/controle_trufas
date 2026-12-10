/// <reference lib="webworker" />
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: { url: string; revision: string | null }[] };

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')));

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// Recebe arquivos compartilhados (Web Share Target) e guarda para a tela de comprovante
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.pathname === '/compartilhar') {
    event.respondWith((async () => {
      const dados = await event.request.formData();
      const cache = await caches.open('compartilhados');
      let i = 0;
      for (const f of dados.getAll('arquivos')) {
        if (f instanceof File) {
          await cache.put(`/compartilhado/${Date.now()}-${i++}`, new Response(f, {
            headers: { 'content-type': f.type, 'x-nome': encodeURIComponent(f.name) },
          }));
        }
      }
      return Response.redirect('/comprovante?compartilhado=1', 303);
    })());
  }
});
