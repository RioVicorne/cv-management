# CV-Match

CV-Match là web app hỗ trợ người tìm việc: đăng nhập bằng Google, GitHub hoặc email → upload CV (PDF/DOCX/txt) → hệ thống thu thập job freelance từ các nguồn public (Freelancer.com API, vLance crawler, RemoteOK/Remotive API, import JSON/CSV thủ công) → LLM đối chiếu CV với từng vị trí (điểm 0–100, kỹ năng khớp/thiếu, lý do) → sinh lộ trình học cho kỹ năng còn thiếu → viết lại CV tối ưu theo từng vị trí và xuất PDF. Chạy hoàn toàn trên Cloudflare Workers, không có server riêng.

## Kiến trúc

| Thành phần | Công nghệ |
|---|---|
| Framework | Astro 5 SSR, adapter `@astrojs/cloudflare` (Cloudflare Workers, `nodejs_compat`) |
| Database | Cloudflare D1 (SQLite) — binding `DB` |
| Object storage | Cloudflare R2 — binding `STORAGE` (file CV gốc + file xuất ra) |
| Styling / UI | Tailwind CSS 4 + React islands |
| LLM | 2 tier (ADR-007): `bulk` = free tier rotation Gemini → Groq → Mistral/Cerebras (OpenAI-compatible); `premium` (viết CV) = `PREMIUM_LLM_*`, thiếu key thì fallback về bulk. Structured output ép bằng zod |
| Auth | Google/GitHub OAuth + email/password đã xác minh; session trong D1, cookie httpOnly (ADR-016) |
| IaC | `wrangler.jsonc` (app chính) + `wrangler.ingest.jsonc` (cron worker, mỗi 6h) — mỗi file có env `staging` + `production` |
| CI/CD | GitHub Actions: `.github/workflows/ci.yml`, `.github/workflows/deploy.yml` |

## Quickstart (dev)

```bash
npm install
cp .dev.vars.example .dev.vars   # điền secrets local (OAuth, Resend, LLM keys, INGEST_TOKEN...)
npm run migrate:local            # apply D1 migrations vào database local
npm run dev                      # http://localhost:4321
```

Hướng dẫn cấu hình OAuth, email xác minh, Freelancer.com API và LLM keys xem `docs/runbook.md`.

## Deploy

```bash
# Staging
npm run migrate:staging:remote   # apply migrations vào D1 staging (remote)
npm run deploy:staging           # build + wrangler deploy --env staging

# Production
npm run migrate:production:remote
npm run deploy:production
```

Pipeline tự động: push nhánh `main` → deploy staging; production deploy qua `workflow_dispatch` với duyệt tay (GitHub environment `production`). Thiết lập lần đầu (tạo D1/R2, secrets, OAuth redirect URIs): xem `docs/runbook.md`.

## Cấu trúc repo

```
docs/                  plan, fdd, user-stories, decisions (ADR), runbook
migrations/            D1 SQL migrations (đánh số, append-only)
src/pages/             Astro pages + API routes (src/pages/api/)
src/components/        Astro components + React islands
src/lib/               db, llm/ (provider adapter + zod schemas), parsers/ (pdf, docx), auth/
src/ingest/            adapters/ (freelancer, vlance, remoteok, remotive, manual), sync dùng chung
workers/               ingest cron worker entry
wrangler.jsonc         IaC app chính (env.staging, env.production)
wrangler.ingest.jsonc  IaC cron ingest worker (cron 6h)
.github/workflows/     CI (ci.yml) + deploy (deploy.yml)
```

## Tài liệu

- [`docs/plan.md`](docs/plan.md) — kế hoạch tổng thể (đã duyệt)
- [`docs/fdd.md`](docs/fdd.md) — Functional Decomposition Diagram
- [`docs/user-stories.md`](docs/user-stories.md) — user stories + acceptance criteria
- [`docs/decisions.md`](docs/decisions.md) — decision log (ADR)
- [`docs/runbook.md`](docs/runbook.md) — vận hành: tạo tài nguyên Cloudflare, secrets, deploy, cron sync
- [`AGENTS.md`](AGENTS.md) — quy tắc làm việc cho AI agent (tiếng Anh)
