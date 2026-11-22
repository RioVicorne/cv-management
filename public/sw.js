// Service worker CV-Match (ADR-320) —保守: KHÔNG cache HTML navigation & /api/*
// (app SSR có session cookie). Chỉ static hash + fonts + icons cache-first.
// Đổi file này hay manifest → PHẢI bump VERSION (cache đặt tên theo VERSION,
// activate dọn cache bản cũ).
const VERSION = 'cvm-v3';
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

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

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

  // HTML navigation: network-first, KHÔNG cache.put — trang SSR có auth.
  // Mất mạng → trả về trang offline đã precache.
  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
    event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL)));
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
