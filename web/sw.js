/* Petvisa CRM v1.9: chỉ cache vỏ tĩnh (HTML/CSS/JS/icon/manifest).
   Không cache /api, trang tra cứu / khảo sát, hay phản hồi Access. */
const CACHE = "petvisa-crm-shell-v25-102";
const SHELL = [
  "/",
  "/index.html",
  "/styles.css",
  "/v16.css",
  "/v17.css",
  "/v17-ui.css",
  "/v17-chrome.css",
  "/v17-travel.css",
  "/v18-cases.css",
  "/v18-case-pets.css",
  "/v19-ops.css",
  "/v20.css",
  "/v21.css",
  "/v22.css",
  "/v23.css",
  "/v24.css",
  "/v25.css",
  "/v26.css",
  "/v27.css",
  "/v28-onedrive.css",
  "/home-boot.js",
  "/pet-line.js",
  "/config.js",
  "/app.js",
  "/v14.js",
  "/v15.js",
  "/v16.js",
  "/v17.js",
  "/v17-ui.js",
  "/v17-req.js",
  "/v17-upload.js",
  "/v17-chrome.js",
  "/v17-travel.js",
  "/v18-cases.js",
  "/v18-files.js",
  "/v18-signup.js",
  "/v18-archive.js",
  "/v18-pets.js",
  "/v18-customers.js",
  "/v18-icons.js",
  "/v18-airports.js",
  "/v18-mywork.js",
  "/v18-assign.js",
  "/v18-case-pets.js",
  "/v19-ops.js",
  "/v20-logic.js",
  "/v20.js",
  "/v21-doc-templates.js",
  "/v22-claim.js",
  "/v23.js",
  "/v24-activity.js",
  "/v25-stagebar.js",
  "/v26-onedrive.js",
  "/v27-dest.js",
  "/v29-hidden.js",
  "/v30-work.js",
  "/v30-work.css",
  "/v31-customer.css",
  "/v32-case.css",
  "/v32-case.js",
  "/v33-detail.css",
  "/v33-detail.js",
  "/v34-call.css",
  "/v34-call.js",
  "/v35-today.css",
  "/v36-dot2.css",
  "/v37-pets.css",
  "/v38-list.css",
  "/v35-today.js",
  "/v36-dot2.js",
  "/v37-pets.js",
  "/v39-quick.js",
  "/v40-chat.js",
  "/v40-chat.css",
  "/v41-share.js",
  "/v41-share.css",
  "/v42-mobile2.css",
  "/v42-mobile2.js",
  "/v43-custdetail.css",
  "/v43-custdetail.js",
  "/v44-dark.css",
  "/v44-dark-fix.css",
  "/v44-theme.js",
  "/v45-partners.css",
  "/v45-partners.js",
  "/v46-push.js",
  "/v47-viewer.css",
  "/v47-viewer.js",
  "/v48-polish.css",
  "/v48-polish.js",
  "/v49-casetabs.css",
  "/v49-casetabs.js",
  "/v50-nextstep.css",
  "/v50-nextstep.js",
  "/v51-staff-ux.css",
  "/v51-staff-ux-core.js",
  "/v51-staff-ux.js",
  "/v52-staff-ux.css",
  "/v52-staff-ux-core.js",
  "/v52-staff-ux.js",
  "/v53-files.css",
  "/v54-desk-lists.css",
  "/v53-files.js",
  "/sounds/buzz.mp3",
  "/brand/petvisa-logo-white.png",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-192-maskable.png",
  "/icons/icon-512-maskable.png",
  "/icons/apple-touch-icon.png",
  "/fonts/nunito-latin.woff2",
  "/fonts/nunito-latin-ext.woff2",
  "/fonts/nunito-vietnamese.woff2",
];

function isPrivatePath(pathname) {
  return (
    pathname.startsWith("/api/") ||
    pathname === "/api" ||
    pathname === "/health" ||
    pathname.startsWith("/tra-cuu") ||
    pathname.startsWith("/khao-sat")
  );
}

function shouldSkipCache(response) {
  if (!response || response.type === "opaqueredirect") return true;
  if (response.status !== 200) return true;
  if (response.redirected) return true;
  if (response.headers.get("www-authenticate")) return true;
  const loc = (response.headers.get("location") || "").toLowerCase();
  if (loc.includes("cloudflareaccess.com") || loc.includes("cdn-cgi/access")) return true;
  return false;
}

async function precacheShell() {
  const cache = await caches.open(CACHE);
  await Promise.all(
    SHELL.map(async (path) => {
      try {
        const res = await fetch(path, { credentials: "same-origin", redirect: "manual" });
        if (!shouldSkipCache(res) && (res.type === "basic" || res.type === "default" || res.type === "cors")) {
          await cache.put(path, res);
        }
      } catch {
        /* bỏ qua từng tệp nếu chưa tải được */
      }
    }),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(precacheShell().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE && k !== SHARE_CACHE).map((k) => caches.delete(k))),
    ).then(() => self.clients.claim()),
  );
});

/* v1.62: nhận ảnh / tệp "Chia sẻ" (Open with) từ điện thoại vào app đã cài. Cất tạm vào cache rồi mở màn xếp tệp. */
const SHARE_CACHE = "pv-share-inbox";
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "POST") return;
  let url;
  try { url = new URL(req.url); } catch { return; }
  if (url.origin !== self.location.origin || url.pathname !== "/share-target") return;
  event.respondWith((async () => {
    try {
      const fd = await req.formData();
      const files = fd.getAll("files").filter((f) => f && typeof f === "object" && f.size);
      const cache = await caches.open(SHARE_CACHE);
      const old = await cache.keys();
      await Promise.all(old.map((k) => cache.delete(k)));
      const id = Date.now();
      const keys = [];
      for (let i = 0; i < files.length && i < 20; i++) {
        const f = files[i];
        const key = `/share-inbox/${id}-${i}`;
        await cache.put(key, new Response(f, { headers: { "content-type": f.type || "application/octet-stream", "x-name": encodeURIComponent(f.name || `tep-${i + 1}`) } }));
        keys.push(key);
      }
      await cache.put("/share-inbox/meta", new Response(JSON.stringify({ id, keys, title: String(fd.get("title") || ""), text: String(fd.get("text") || ""), at: Date.now() }), { headers: { "content-type": "application/json" } }));
    } catch { /* lỗi đọc tệp: vẫn mở app */ }
    return Response.redirect("/#share", 303);
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (isPrivatePath(url.pathname)) return;

  if (req.mode === "navigate") {
    event.respondWith(networkFirstNavigate(req));
    return;
  }

  const path = url.pathname === "" ? "/" : url.pathname;
  if (!SHELL.includes(path)) return;

  event.respondWith(cacheFirstShell(req, path));
});

async function networkFirstNavigate(req) {
  try {
    const res = await fetch(req, { credentials: "same-origin" });
    return res;
  } catch {
    const cache = await caches.open(CACHE);
    return (await cache.match("/index.html")) || (await cache.match("/")) || Response.error();
  }
}

async function cacheFirstShell(req, path) {
  const cache = await caches.open(CACHE);
  const hit = (await cache.match(req)) || (await cache.match(path));
  const fetchAndStore = fetch(req, { credentials: "same-origin", redirect: "manual" }).then(async (res) => {
    if (!shouldSkipCache(res)) {
      try { await cache.put(path, res.clone()); } catch { /* bỏ qua */ }
    }
    if (res.type === "opaqueredirect" || res.status === 0) {
      return fetch(req, { credentials: "same-origin" });
    }
    return res;
  });
  // Có bản trong cache thì trả ngay, đồng thời làm mới nền (stale-while-revalidate).
  if (hit) {
    fetchAndStore.catch(() => {});
    return hit;
  }
  return fetchAndStore;
}


self.addEventListener("push", (event) => {
  let data = { title: "Petvisa CRM", body: "", url: "/#notifications" };
  try {
    if (event.data) data = Object.assign(data, event.data.json());
  } catch { /* payload không phải JSON */ }
  event.waitUntil(self.registration.showNotification(data.title || "Petvisa CRM", {
    body: data.body || "",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    data: { url: data.url || "/#notifications" },
    tag: data.tag || undefined,
    renotify: Boolean(data.tag),
    /* v1.60: Buzz rung mạnh và giữ thông báo tới khi bấm (Android) */
    vibrate: String(data.tag || "").startsWith("buzz-") ? [300, 120, 300, 120, 700] : undefined,
    requireInteraction: String(data.tag || "").startsWith("buzz-"),
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/#notifications";
  event.waitUntil((async () => {
    const all = await clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of all) {
      if (client.url && "focus" in client) {
        try { if (client.navigate) await client.navigate(url); } catch { /* */ }
        return client.focus();
      }
    }
    if (clients.openWindow) return clients.openWindow(url);
  })());
});
