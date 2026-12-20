/* SCA · service worker de la caseta (D-048).
 * - Recursos estáticos de Next (/_next/static, inmutables): primero caché.
 * - Pantallas de caseta: primero red; sin red, la última versión guardada.
 * - API y peticiones que no son GET: siempre a la red (la cola offline vive en IndexedDB).
 */
const VERSION = "v10";
const STATIC = `sca-static-${VERSION}`;
const PAGES = `sca-pages-${VERSION}`;
const PRECACHE = ["/offline.html", "/icons/icon-192.png", "/icons/icon.svg", "/brand/isotipo-blanco.svg", "/brand/ui/sca-blanco.svg"];
const WARM = ["/caseta", "/caseta/entrada", "/caseta/entrada/empleado", "/caseta/entrada/externo", "/caseta/salida", "/caseta/dentro", "/caseta/pendientes"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("sca-") && k !== STATIC && k !== PAGES).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const isPage = (url) => url.pathname === "/caseta" || url.pathname.startsWith("/caseta/");

/** Guarda la página solo si es contenido real (no la redirección al login). */
async function savePage(request, response) {
  if (!response.ok || response.redirected || response.type !== "basic") return;
  if (!(response.headers.get("content-type") || "").includes("text/html")) return;
  const cache = await caches.open(PAGES);
  await cache.put(request, response);
}

async function cacheStaticFromHtml(html) {
  const urls = [...new Set([...html.matchAll(/\/_next\/static\/[^"'\s<>\\]+/g)].map((m) => m[0]))];
  const cache = await caches.open(STATIC);
  await Promise.all(
    urls.map(async (u) => {
      if (await cache.match(u)) return;
      try {
        const r = await fetch(u);
        if (r.ok) await cache.put(u, r);
      } catch {
        /* sin red */
      }
    }),
  );
}

async function warm() {
  for (const path of WARM) {
    try {
      const r = await fetch(path, { credentials: "same-origin" });
      if (!r.ok || r.redirected) continue;
      const html = await r.clone().text();
      await savePage(new Request(path), r);
      await cacheStaticFromHtml(html);
    } catch {
      return; // sin red
    }
  }
}

self.addEventListener("message", (event) => {
  if (event.data?.type === "warm") event.waitUntil(warm());
  if (event.data?.type === "clear-pages") event.waitUntil(caches.delete(PAGES));
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname.startsWith("/brand/")) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((r) => {
            if (r.ok) {
              const copy = r.clone();
              caches.open(STATIC).then((c) => c.put(req, copy));
            }
            return r;
          }),
      ),
    );
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((r) => {
          if (isPage(url)) {
            const forCache = r.clone();
            const forScan = r.clone();
            savePage(req, forCache).catch(() => undefined);
            if (r.ok && !r.redirected) forScan.text().then(cacheStaticFromHtml).catch(() => undefined);
          }
          return r;
        })
        .catch(async () => {
          const cache = await caches.open(PAGES);
          return (
            (await cache.match(req)) ||
            (await cache.match(req, { ignoreSearch: true })) ||
            (await caches.match("/offline.html")) ||
            Response.error()
          );
        }),
    );
  }
});
