import { readdirSync, writeFileSync } from "node:fs";
const assets = readdirSync("dist/assets").map((f) => "/assets/" + f);
const files = [
  "/",
  "/manifest.webmanifest",
  "/icon-180.png",
  "/icon-192.png",
  "/icon-512.png",
  ...assets,
];
writeFileSync(
  "dist/sw.js",
  `
self.addEventListener('push', event => {
 event.waitUntil(Promise.all([self.registration.showNotification('Execute', {
   body: 'A signup request is waiting for your approval.',
   icon: '/icon-192.png', tag: 'signup-requests'
 }), self.clients.matchAll({type:'window'}).then(windows => windows.forEach(win => win.postMessage('pending')))]))
})
self.addEventListener('notificationclick', event => {
 event.notification.close()
 event.waitUntil((async () => {
   const windows = await self.clients.matchAll({type:'window'})
   const win = windows.find(w => new URL(w.url).origin === self.location.origin)
   if (win) {
     await win.focus()
     win.postMessage('approvals')
   } else {
     await self.clients.openWindow('/#approvals')
   }
 })())
})
const files=${JSON.stringify(files)}
const version='execute-${Date.now()}'
self.addEventListener('install',e=>e.waitUntil(caches.open(version).then(c=>c.addAll(files))))
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('execute-')&&k!==version).map(k=>caches.delete(k))))))
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url)
 if(e.request.method!=='GET'||url.origin!==location.origin||!files.includes(url.pathname)||url.search)return
 e.respondWith(caches.open(version).then(c=>c.match(url.pathname)).then(hit=>hit||fetch(e.request)))
})
`,
);
