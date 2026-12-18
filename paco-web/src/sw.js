const CACHE='pawco-shell-v2';
const FONTS=['400','500','600','700'].map(weight=>'/fonts/bricolage-grotesque-'+weight+'.ttf');
const APP_SHELL=['/','/index.html','/app.js','/style.css','/dog.svg','/paco-mark.svg','/manifest.webmanifest','/register-sw.js','/icons/icon-192.png',...FONTS];
// Cada archivo se guarda por separado: si uno falla, la instalación no se cae entera.
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>Promise.all(APP_SHELL.map(url=>cache.add(url).catch(()=>{})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 // Nunca se guardan respuestas privadas: la API queda fuera de la caché.
 if(request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/'))return;
 event.respondWith(fetch(request).then(response=>{
  if(response.ok&&(request.mode==='navigate'||APP_SHELL.includes(url.pathname)))caches.open(CACHE).then(cache=>cache.put(request,response.clone()));
  return response;
 }).catch(async()=>await caches.match(request)||(request.mode==='navigate'?await caches.match('/'):Response.error())));
});
