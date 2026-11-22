// Service worker CV-Match (ADR-320) —保守: KHÔNG cache HTML navigation & /api/*
// (app SSR có session cookie). Chỉ static hash + fonts + icons cache-first.
// NGOẠI LỆ có kiểm soát (ADR-336): micro-cache HTML PREFETCH của nav layout —
// TTL 45s, chỉ nhận request gắn header x-cvm-prefetch, chỉ phục vụ navigation
// tươi trong TTL (+ revalidate nền), xóa ngay khi logout — HTML session cũ
// không bao giờ bị phục vụ cho session kế tiếp.
// Đổi file này hay manifest → PHẢI bump VERSION (cache đặt tên theo VERSION,
// activate dọn cache bản cũ — kể cả micro-cache prefetch của VERSION cũ).
const VERSION = 'cvm-v5';
// Workers static assets html_handling: /offline.html redirect 307 → /offline
// (clean URL serve trực tiếp 200) — precache bằng /offline để khỏi đi qua redirect.
// Tương tự /boot.html serve tại /boot (ADR-329).
const OFFLINE_URL = '/offline';
const BOOT_URL = '/boot';
const CACHEABLE_PREFIXES = ['/_astro/', '/fonts/', '/icons/'];
const CACHEABLE_EXACT = new Set([
  '/favicon.svg',
  '/logo.svg',
  '/logo-mark.svg',
  '/manifest.webmanifest',
]);
// Micro-cache prefetch (ADR-336) — tên ghép VERSION để activate tự dọn bản cũ.
const PREFETCH_CACHE = VERSION + '-prefetch-html';
const PREFETCH_TTL_MS = 45_000;
const PREFETCH_HEADER = 'x-cvm-prefetch';
const LOGOUT_PATH = '/api/auth/logout';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      // Boot page precache (ADR-329): cold launch offline cũng mở được splash
      // (điều hướng sang app sẽ rơi offline fallback như thường).
      .then((cache) => Promise.all([cache.add(OFFLINE_URL), cache.add(BOOT_URL)]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** Lưu một HTML response vào micro-cache prefetch, đóng dấu thời điểm fetch
 *  (header nội bộ x-cvm-prefetch-ms) để navigation biết entry còn tươi không.
 *  Chỉ lưu 200 KHÔNG redirect — response.redirected nghĩa là request rơi vào
 *  302 login (hết session) chứ không phải HTML của chính trang đó. */
async function storePrefetch(cache, req, res) {
  if (!res.ok || res.redirected) return;
  const body = await res.clone().arrayBuffer();
  const headers = new Headers(res.headers);
  headers.set('x-cvm-prefetch-ms', String(Date.now()));
  await cache.put(req, new Response(body, { status: 200, headers }));
}

/** Revalidate nền sau khi phục vụ bản tươi: fetch lại + đè entry cho lần
 *  navigation sau luôn có bản mới nhất (stale window ≤ TTL). */
function revalidatePrefetch(cache, req) {
  return fetch(new Request(req.url, { headers: { [PREFETCH_HEADER]: '1' }, credentials: 'same-origin' }))
    .then((res) => storePrefetch(cache, req, res))
    .catch(() => {});
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Logout (ADR-336): xóa micro-cache prefetch ngay khi logout thành công —
  // HTML đã prefetch gắn session cũ không thể phục vụ cho session kế tiếp.
  if (req.method === 'POST' && url.pathname === LOGOUT_PATH) {
    event.respondWith(
      fetch(req).then((res) => {
        if (res.ok) event.waitUntil(caches.delete(PREFETCH_CACHE));
        return res;
      }),
    );
    return;
  }

  if (req.method !== 'GET') return;
  if (url.pathname.startsWith('/api/')) return;

  // Prefetch request từ nav layout (ADR-336): fetch về + lưu micro-cache
  // (response vẫn trả về caller — nav layout bỏ qua body). Nhánh này phải nằm
  // TRƯỚC nhánh HTML navigation: fetch() mặc định accept */* nên sẽ rơi xuống
  // nhánh static passthrough mà không được lưu.
  if (req.headers.get(PREFETCH_HEADER) === '1') {
    event.respondWith(
      fetch(req).then((res) => {
        event.waitUntil(caches.open(PREFETCH_CACHE).then((cache) => storePrefetch(cache, req, res)));
        return res;
      }),
    );
    return;
  }

  // /boot (ADR-329): HTML tĩnh KHÔNG session — cache-first cho navigation để
  // cold launch vẽ splash NGAY từ Cache Storage, không đợi mạng (precache ở
  // install; nội dung thay đổi đi kèm VERSION bump như offline fallback).
  if (
    (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) &&
    (url.pathname === BOOT_URL || url.pathname === BOOT_URL + '.html')
  ) {
    event.respondWith(caches.match(BOOT_URL).then((hit) => hit || fetch(req)));
    return;
  }

  // HTML navigation: micro-cache prefetch tươi (ADR-336) → phục vụ tức thì +
  // revalidate nền; không có/cũ → network-first KHÔNG cache.put như ADR-320
  // (trang SSR có auth; mất mạng → offline fallback đã precache).
  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
    event.respondWith(
      caches.open(PREFETCH_CACHE).then((cache) =>
        cache
          .match(req, { ignoreVary: true })
          .then((hit) => {
            const fetchedAt = Number(hit && hit.headers.get('x-cvm-prefetch-ms'));
            if (hit && fetchedAt && Date.now() - fetchedAt < PREFETCH_TTL_MS) {
              event.waitUntil(revalidatePrefetch(cache, req));
              return hit;
            }
            if (hit) cache.delete(req);
            return fetch(req).catch(() => caches.match(OFFLINE_URL));
          }),
      ),
    );
    return;
  }

  // Static hash/immutable: cache-first, ghi lazily khi fetch lần đầu.
  const cacheable =
    CACHEABLE_PREFIXES.some((p) => url.pathname.startsWith(p)) ||
    CACHEABLE_EXACT.has(url.pathname);
  if (!cacheable) return;
  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(VERSION).then((cache) => cache.put(req, clone));
          }
          return res;
        }),
    ),
  );
});
