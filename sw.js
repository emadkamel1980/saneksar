/*
 * Keeps a copy of the program in the browser, so that it opens and works without the internet
 * after the first visit. tools/build_web.py writes sw.js from this file: the cache name changes
 * with every build, so a new version replaces the old copy.
 */
"use strict";

const CACHE = "synaxarium-4-e248820e5a";
const FILES = [
  "./",
  "css/app.css",
  "data/buildinfo.js",
  "data/synaxarium.js",
  "favicon.ico",
  "fonts/amiri-bold.woff2",
  "fonts/amiri-regular.woff2",
  "fonts/notonaskh-bold.woff2",
  "fonts/notonaskh-regular.woff2",
  "fonts/scheherazade-bold.woff2",
  "fonts/scheherazade-regular.woff2",
  "img/about.jpg",
  "img/app-store-icon.webp",
  "img/app-store.svg",
  "img/facebook.svg",
  "img/icon-180.png",
  "img/icon-192.png",
  "img/icon-32.png",
  "img/icon-512.png",
  "img/icon-maskable-512.png",
  "img/icon.svg",
  "img/logo.png",
  "img/splash.jpg",
  "index.html",
  "js/app.js",
  "js/fonts.js",
  "js/search.js",
  "js/synaxarium.js",
  "js/text.js",
  "js/theme.js",
  "manifest.webmanifest"
];

self.addEventListener("install", event => {
  // "reload": every file comes from the site itself, never an older copy kept in the browser's own cache
  // (which a server without cache headers allows), so the new copy is really the new version.
  const fresh = FILES.map(f => new Request(f, { cache: "reload" }));
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(fresh)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith("synaxarium-") && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()));
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  // The reading pages (read/, made for search engines) always come from the site, so they are never out of date.
  if (url.pathname.includes("/read/")) return;
  event.respondWith(
    caches.open(CACHE).then(cache =>
      cache.match(request, { ignoreSearch: true }).then(hit => {
        if (hit) return hit;
        return fetch(request).then(response => {
          if (response.ok && response.type === "basic") cache.put(request, response.clone());
          return response;
        }).catch(() => (request.mode === "navigate" ? cache.match("./") : Response.error()));
      })));
});
