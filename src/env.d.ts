/// <reference types="astro/client" />

// Bindings + vars/secrets khai báo trong wrangler.jsonc / .dev.vars.
// @astrojs/cloudflare 12.x expose qua `locals.runtime.env` (dev: platformProxy, prod: worker env).
// Sau khi điền database_id thật, có thể chạy `npm run cf-typegen` để sinh type thay cho phần CloudflareEnv.
interface CloudflareEnv {
  DB: D1Database;
  STORAGE: R2Bucket;
  ASSETS: Fetcher;
  ENVIRONMENT: string;

  // Auth providers (ADR-016)
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  RESEND_API_KEY?: string;
  AUTH_EMAIL_FROM?: string;
  AUTH_BASE_URL?: string;
  AUTH_SECRET?: string;

  // ADR-007 — LLM tier bulk (free tier rotation, điền ít nhất 1)
  GEMINI_API_KEY?: string;
  GROQ_API_KEY?: string;
  MISTRAL_API_KEY?: string;
  CEREBRAS_API_KEY?: string;

  // ADR-010 — provider OpenAI-compatible tuỳ chỉnh cho tier bulk (điền đủ 3 để bật, ưu tiên trước free tier)
  BULK_LLM_BASE_URL?: string;
  BULK_LLM_API_KEY?: string;
  BULK_LLM_MODEL?: string;

  // ADR-007 — LLM tier premium (viết CV; thiếu thì fallback về bulk)
  PREMIUM_LLM_BASE_URL?: string;
  PREMIUM_LLM_API_KEY?: string;
  PREMIUM_LLM_MODEL?: string;

  // F2 — nguồn job
  FREELANCER_CLIENT_ID?: string;
  FREELANCER_CLIENT_SECRET?: string;
  INGEST_TOKEN?: string;

  // ADR-300 — console quản trị /admin: đăng nhập bằng email OTP tại /admin/login;
  // chỉ email khớp secret này nhận được mã (bỏ trống = console tắt hoàn toàn).
  ADMIN_EMAIL?: string;

  // ADR-053 mục 8 — feature flag env-level (wrangler vars, 'true'/'1' bật).
  // Mặc định khi thiếu: wallet bật (đã ship), 4 phase sau tắt đến khi ship.
  WALLET_ENABLED?: string;
  ROLE_MATCH_ENABLED?: string;
  GAP_ROADMAP_ENABLED?: string;
  MCP_ENABLED?: string;
  MULTI_APPLY_ENABLED?: string;

  // ADR-134→148 (Career Intelligence) — flag rollout theo phase, mặc định tắt.
  CAREER_INTEL_ENABLED?: string; // Phase 1: contexts + evidence trong ví
  MARKET_ENABLED?: string; // Phase 3: market benchmarks
  COMPENSATION_ENABLED?: string; // Phase 4/5: kịch bản lương + báo giá

  // ADR-190 — marketing pixels, chỉ tải sau khi visitor đồng ý banner consent.
  // ID rỗng/sai định dạng = pixel đó không tải; flag 'true'/'1' bật cả cụm.
  GA4_MEASUREMENT_ID?: string; // dạng G-XXXXXXX
  META_PIXEL_ID?: string; // chuỗi số
  OPENAI_ADS_PIXEL_ID?: string; // pixelId tạo trong Ads Manager (tab conversions)
  GTM_CONTAINER_ID?: string; // ADR-193 — dạng GTM-XXXXXXX; tag GA4/Meta/OpenAI cấu hình TRONG GTM
  MARKETING_PIXELS_ENABLED?: string;

  // Audit LLM 2026-10-31 — quota/budget backend (mặc định trong code, env override)
  LLM_ROADMAP_15M_LIMIT?: string; // mặc định 5 lượt/15p
  LLM_TAILOR_MONTHLY_LIMIT?: string; // deprecated (ADR-197): route tailor giờ theo vé "việc", không còn quota tháng
  LLM_MONTHLY_BUDGET_USD?: string; // mặc định 50 USD/tháng; '0' = tắt guard
  LLM_MODEL_MATCH?: string; // định tuyến model per-feature qua Gateway
  LLM_MODEL_EXTRACT?: string;
  LLM_MODEL_ROADMAP?: string;
  LLM_MODEL_PLAN?: string;
  LLM_MODEL_TAILOR?: string;

  // ADR-064 — URL public của worker MCP (cv-match-mcp) hiển thị cho user trên /mcp;
  // điền sau khi deploy worker ở từng môi trường.
  MCP_PUBLIC_URL?: string;

  // ADR-198 — thanh toán SePay (webhook + VietQR). Secret webhook chỉ ở
  // .dev.vars / wrangler secret; các var còn lại là cấu hình không nhạy cảm
  // (wrangler vars). BILLING_ENABLED='false' = nút mua ẩn chờ owner duyệt giá.
  SEPAY_WEBHOOK_APIKEY?: string;
  BILLING_ENABLED?: string;
  SEPAY_BANK_NAME?: string;
  SEPAY_BANK_ACCOUNT?: string;
  // ADR-234 — SePay Test Mode: tài khoản NHẬN đối soát webhook tách khỏi STK
  // hiển thị trên QR (SEPAY_BANK_ACCOUNT). Test mode SePay có tài khoản riêng
  // nên đặt var này = STK test; live bỏ trống → fallback STK thật.
  SEPAY_WEBHOOK_ACCOUNT?: string;
  // ADR-297 — allowlist NHIỀU STK nhận đối soát (phẩy/khoảng trắng): prod chạy
  // song song STK thật (webhook Live) + STK sandbox testmode (webhook thứ hai
  // cùng key). Ưu tiên hơn SEPAY_WEBHOOK_ACCOUNT khi đặt.
  SEPAY_WEBHOOK_ACCOUNTS?: string;
  SEPAY_ACCOUNT_NAME?: string;
  SEPAY_PACK_10_VND?: string;
  SEPAY_PACK_25_VND?: string;
  // ADR-299 — email nhận alert "tiền vào STK thật nhưng chưa đối soát tự động"
  // (mismatch/unmatched, webhook SePay). Rỗng = chỉ console.warn; gửi được cần
  // cả RESEND_API_KEY (secret) + AUTH_EMAIL_FROM. Var không nhạy cảm (wrangler vars).
  ADMIN_ALERT_EMAIL?: string;
}

interface Runtime {
  env: CloudflareEnv;
  cf: unknown;
  caches: CacheStorage;
  ctx: {
    waitUntil(promise: Promise<unknown>): void;
    passThroughOnException(): void;
    props: Record<string, unknown>;
  };
}

declare namespace App {
  interface Locals {
    runtime: Runtime;
    // set bởi src/middleware.ts sau khi xác thực session (ADR-006);
    // matchCredits = số credit AI còn lại (ADR-189; pool chung mọi tính năng
    // AI từ ADR-285 — quét + mỗi lần sinh mới)
    user?: { id: string; email: string; name: string | null; avatarUrl: string | null; onboarded: boolean; matchCredits: number };
    // set bởi middleware khi request /admin* mang cookie phiên quản trị hợp lệ (ADR-046)
    adminAuthed?: boolean;
  }
}
