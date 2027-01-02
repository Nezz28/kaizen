/* Kaizen hors ligne : toute l'appli est gardée sur le téléphone. Une nouvelle version attend le feu vert de l'utilisateur. */
const PREFIXE='kaizen-web-', CACHE=PREFIXE+'2.2.0-a18bbd110e', FICHIERS=["./", "app.js", "art.webp", "calcul.js", "fusion.js", "icone-180.png", "icone-192.png", "icone-512.png", "iphone.css", "manifest.webmanifest", "version.js"];
addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FICHIERS.map(f=>new Request(f,{cache:'reload'}))))));
addEventListener('activate',e=>e.waitUntil(caches.keys().then(L=>Promise.all(L.filter(k=>k.startsWith(PREFIXE)&&k!=CACHE).map(k=>caches.delete(k)))).then(()=>clients.claim())));
addEventListener('message',e=>{if(e.data=='maj')skipWaiting()});
addEventListener('fetch',e=>{
  const r=e.request;if(r.method!='GET'||new URL(r.url).origin!=location.origin)return;
  e.respondWith(caches.open(CACHE).then(c=>c.match(r.mode=='navigate'?'./':r,{ignoreSearch:true})).then(x=>x||fetch(r)));
});
