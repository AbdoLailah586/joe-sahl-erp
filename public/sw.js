const CACHE_NAME = "joe-sahl-erp-v1";
const APP_ROUTES = [
  "/",
  "/pos",
  "/quotes",
  "/purchases",
  "/returns",
  "/items",
  "/pricing",
  "/stocktake",
  "/accounts",
  "/treasury",
  "/invoices",
  "/reports",
  "/sales-scan",
  "/missing-items",
  "/sync",
  "/settings",
  "/login",
  "/manifest.webmanifest",
  "/icon.svg",
];

async function warmAppRoutes() {
  const cache = await caches.open(CACHE_NAME);
  let count = 0;
  await Promise.allSettled(
    APP_ROUTES.map(async (route) => {
      try {
        const res = await fetch(route, { credentials: "same-origin", cache: "reload" });
        if (res && res.ok) {
          await cache.put(route, res.clone());
          count++;
        }
      } catch {
        // Skip single route failures during install/warm
      }
    })
  );
  return count;
}

self.addEventListener("install", (event) => {
  event.waitUntil(warmAppRoutes().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME && k.startsWith("joe-sahl-erp-")).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "WARM_ERP_ROUTES") {
    event.waitUntil(
      warmAppRoutes().then((count) => {
        if (event.source && typeof event.source.postMessage === "function") {
          event.source.postMessage({ type: "WARM_DONE", count });
        }
      })
    );
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept or fake API responses; let offline queue handle failed API mutations/queries
  if (url.pathname.startsWith("/api/")) return;

  // Immutable Next static chunks, fonts, and public icons -> Cache-First
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname === "/icon.svg" ||
    url.pathname === "/manifest.webmanifest"
  ) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        try {
          const netRes = await fetch(request);
          if (netRes && netRes.ok) {
            cache.put(request, netRes.clone());
          }
          return netRes;
        } catch (err) {
          if (hit) return hit;
          throw err;
        }
      })
    );
    return;
  }

  // Next.js RSC requests (`?_rsc=...`) -> Network-first with exact URL cache fallback
  const isRsc = url.searchParams.has("_rsc") || request.headers.get("rsc") === "1";
  if (isRsc) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        try {
          const netRes = await fetch(request);
          if (netRes && netRes.ok) {
            cache.put(request.url, netRes.clone());
          }
          return netRes;
        } catch {
          const hit = await cache.match(request.url);
          if (hit) return hit;
          throw new Error("Offline RSC miss");
        }
      })
    );
    return;
  }

  // Full HTML page navigations -> Network-First, falling back cleanly to cached shell/route
  if (request.mode === "navigate") {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        try {
          const netRes = await fetch(request);
          if (netRes && netRes.ok) {
            cache.put(url.pathname, netRes.clone());
          }
          return netRes;
        } catch {
          const exact = await cache.match(url.pathname);
          if (exact) return exact;
          const posFallback = await cache.match("/pos");
          if (posFallback) return posFallback;
          const rootFallback = await cache.match("/");
          if (rootFallback) return rootFallback;
          return new Response(
            '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><body style="font-family:sans-serif;padding:2rem;text-align:center"><h2>لا يوجد اتصال بالإنترنت</h2><p>افتح شاشة <a href="/pos">نقطة البيع</a> أو أعد الاتصال بالإنترنت.</p></body></html>',
            { headers: { "Content-Type": "text/html; charset=utf-8" } }
          );
        }
      })
    );
  }
});
