// Runtime types đến từ @cloudflare/workers-types (global), nhưng test helper cần
// node:sqlite (D1 stub chạy SQL thật) và node:fs (đọc migrations) — @types/node
// là devDependency (chỉ dùng lúc dev/test, không đụng runtime Workers).
// Shorthand dưới đây chỉ là fallback khi @types/node không có mặt.
declare module 'node:sqlite';
declare module 'node:fs';
