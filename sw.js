/* La versión la pone `npm run actualizar` a partir del contenido. Al cambiar, cada aparato lo descarga todo junto y se actualiza solo. */
const V='mcf-d407b04d';
const CORE=['./','./config.js','./asistente.js','./manifest.webmanifest','./icon-192.png','./icon-512.png','./icon-180.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(CORE.map(u=>new Request(u,{cache:'reload'})))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;
  const u=new URL(r.url),mio=u.origin===location.origin,letra=/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  if((!mio&&!letra)||(mio&&u.pathname.includes('/api/')))return;
  const k=mio&&r.mode==='navigate'?'./':r;
  e.respondWith(caches.open(V).then(c=>c.match(k).then(m=>m||fetch(r).then(res=>{if(letra&&(res.ok||res.type==='opaque'))c.put(r,res.clone());return res}))));
});
