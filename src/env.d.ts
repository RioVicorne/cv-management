/// <reference types="astro/client" />

// Bindings khai báo trong wrangler.jsonc. Sau khi config có database_id thật,
// có thể chạy `npm run cf-typegen` để sinh type tự động thay cho file này.
interface CloudflareEnv {
  DB: D1Database;
  STORAGE: R2Bucket;
  ASSETS: Fetcher;
  ENVIRONMENT: string;
}

declare namespace App {
  interface Locals {
    env: CloudflareEnv;
    // set bởi middleware auth (Bước 2 — Google OAuth)
    user?: { id: string; email: string; name: string | null; avatarUrl: string | null };
  }
}
