"use strict";
const CACHE="mhv2-2.0.0-alpha10";
const ASSETS=["./","./index.html","./style.css","./app.js","./db.js","./cardio.js","./menus.js","./programme.js","./charts.js","./manifest.json","./icon-192.png","./icon-512.png"];
self.addEventListener("install",event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS.map(path=>new Request(path,{cache:"reload"})))));});
self.addEventListener("activate",event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith("mhv2-")&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener("fetch",event=>{const request=event.request;if(request.method!=="GET"||!request.url.startsWith(self.registration.scope))return;
  event.respondWith((async()=>{const cache=await caches.open(CACHE);
    if(request.mode==="navigate"){return await cache.match("./index.html")||await fetch(request);}
    const cached=await cache.match(request);if(cached)return cached;
    const response=await fetch(request);return response;
  })());
});
