// The switch-off for everybody (docs/architecture.md, Offline): copy this file over sw.js of the site and deploy. Each browser takes it at its next
// visit, removes what was kept and lets go of the site; the load after that comes from the site. Projects are not touched.
// This file is the same in every app (npm run common).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  const ours = `app ${new URL(self.registration.scope).pathname} `;   // other apps share this address
  for (const n of await caches.keys()) if (n.startsWith(ours)) await caches.delete(n);
  await self.registration.unregister();
})()));
