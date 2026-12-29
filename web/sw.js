// The site build prepends a content version and an explicit file list.
// Each scope owns its own caches, including when two installations share a host.
const prefix = 'openslopes-' + self.registration.scope + '-';
const current = prefix + version;
self.addEventListener('install', event => {
  event.waitUntil(caches.open(current).then(cache => cache.addAll(files)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key!==current) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  if (event.request.method!=='GET' || !event.request.url.startsWith(self.registration.scope)) return;
  // Public reports must never come from the offline application cache.
  if (new URL(event.request.url).pathname.startsWith('/mountain/')) return;
  event.respondWith((async()=>{
    const cache=await caches.open(current);
    const cached=await cache.match(event.request,{ignoreSearch:true});
    return cached || fetch(event.request);
  })());
});
