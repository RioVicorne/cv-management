// Repo không cài @types/node (types runtime đến từ @cloudflare/workers-types),
// nhưng test helper cần node:sqlite (D1 stub chạy SQL thật) và node:fs (đọc
// migrations). Khai báo shorthand để import được mà không thêm dependency —
// mọi export của hai module này được coi là any, chỉ dùng trong src/testing.
declare module 'node:sqlite';
declare module 'node:fs';
