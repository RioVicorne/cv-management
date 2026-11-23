# AGENTS.md — Instructions for AI agents working on CV-Match

> **Language rule:** `AGENTS.md` (this file) is in English for reliable agent parsing. All product docs (`docs/*.md`) are written in Vietnamese. Code comments follow the surrounding code's language (mostly English).

## Project overview

CV-Match is a web app that helps job seekers: log in (Google, GitHub or email with verified address) → upload a CV → the system ingests freelance job postings from public sources → an LLM matches the CV against jobs (score 0–100 + matched/missing skills + reasons) → generates a learning roadmap for skill gaps → produces a tailored CV per position, exported as PDF.

- **Full plan (approved):** `docs/plan.md`
- **Functional Decomposition Diagram:** `docs/fdd.md`
- **User stories & acceptance criteria:** `docs/user-stories.md`
- **Decision log (ADR):** `docs/decisions.md`

## Tech stack (fixed by ADR-003/004)

| Concern | Choice |
|---|---|
| Framework | Astro 5 SSR, adapter `@astrojs/cloudflare` (Cloudflare Workers, `nodejs_compat`) |
| Database | Cloudflare D1 (SQLite) — binding `DB` |
| Object storage | Cloudflare R2 — binding `STORAGE` (CV files, exports) |
| Styling | Tailwind CSS; React islands for interactive parts |
| LLM | Hybrid tiers in `src/lib/llm/` (ADR-007): `bulk` tasks (extract/match/roadmap) → free-tier rotation Gemini → Groq → Mistral/Cerebras (OpenAI-compatible endpoints); `premium` task (CV tailoring) → paid provider via `PREMIUM_LLM_*` secrets, falls back to `bulk`. Structured outputs via zod |
| Auth | Google + GitHub OAuth and email/password (mandatory email verification), hand-rolled in `src/lib/auth/` (ADR-006/008, ADR-016/017/030); sessions in D1, httpOnly cookie |
| IaC | `wrangler.jsonc` (main app) + `wrangler.ingest.jsonc` (cron worker) + `wrangler.mcp.jsonc` (MCP worker `cv-match-mcp`, ADR-064), each with `env.staging` + `env.production` |

## Commands

```bash
npm run dev                # Astro dev server (local)
npm run build              # production build
npm run preview            # preview built app
npm run cf-typegen         # regenerate env types from wrangler config
npx wrangler dev           # run on local workerd with bindings
npx wrangler dev --env staging
npx wrangler deploy --env staging
npx wrangler deploy --env production
npx wrangler d1 migrations apply cvmatch-staging --env staging --local   # local dev
npx wrangler d1 migrations apply cvmatch-staging --env staging --remote # staging DB
npx wrangler deploy --config wrangler.mcp.jsonc --env staging  # MCP worker (ADR-064)
npx vitest                 # unit tests
```

Secrets are **never** committed. For local dev put them in `.dev.vars` (gitignored; see `.dev.vars.example`). For deployed envs use `npx wrangler secret put NAME --env staging|production`.

## Repository layout

```
docs/            plan.md, fdd.md, user-stories.md, decisions.md, architecture-review-*.md
migrations/      D1 SQL migrations (numbered, append-only)
src/
  pages/         Astro pages + API routes (src/pages/api/ — errors via lib/api.ts)
  components/    Astro components + React islands
  lib/           api.ts (error envelope + Origin check, ADR-037),
                 json.ts (parse *_json columns), labels.ts (SOURCE_LABELS),
                 profiles.ts / wallet.ts (wallet_items + projection, ADR-041) / matches.ts / roadmaps.ts / tailored.ts (D1 service layer), wallet-ui.ts (section meta),
                 auth/ (hand-rolled auth; codec.ts = shared crypto helpers),
                 llm/ (provider rotation + fabrication.ts anti-hallucination checks; LlmEnv = env subset workers reuse),
                 matching/ (prefilter + TTL constants), parsers/ (pdf, docx),
                 billing/ (packs.ts gói việc + orders.ts đơn/đối soát SePay — ADR-197/198),
                 credits.ts (match_credits ADR-189 + follow-up vé "việc" ADR-197),
                 mcp/ (MCP server: tokens.ts PAT + server.ts JSON-RPC + tools.ts — ADR-064),
                 schemas/ (zod — single source for LLM output AND D1 reads)
  ingest/        adapters/ (freelancer, vlance, remoteok, remotive, manual),
                 normalize.ts, sync.ts (shared by API endpoint + cron worker)
workers/         worker entries: ingest.ts (cron trigger), mcp.ts (MCP server — ADR-064)
wrangler.jsonc          main app IaC (env.staging, env.production)
wrangler.ingest.jsonc   ingest cron worker IaC (env.staging, env.production)
wrangler.mcp.jsonc      MCP worker IaC `cv-match-mcp` — 7 tools (5 đọc + run_match ADR-064, thêm get_wallet + add_wallet_item ADR-099), PAT mcp_tokens
```

Notes:
- There is NO `src/lib/db.ts` — D1 queries live in the service modules listed above plus ingest adapters.
- `src/lib/utils.ts` is the standard shadcn/ui `cn` re-export — keep it.
- Unused GET endpoints kept as future API surface (no client calls them today): `GET /api/jobs`, `GET /api/cv` (list), `GET /api/cv/active`, `GET /api/cv/[id]`. `POST /api/cv` (upload) is kept per ADR-028 even without UI.
- Naming trap: `/api/cv/*` maps to the `profiles` table; page `/cv/[id]` is the tailored-CV preview; `/wallet` is the document wallet (wallet_items + write-through projection, ADR-041) — `/profile` redirects there; `/profiles` is the legacy CV list. Onboarding is wallet-first at `/wallet` (no more wizard/`/onboarding`, ADR-041).
- Passkey gotcha (ADR-059): `@simplewebauthn/server` v14 `verifyRegistrationResponse` defaults `requireUserVerification: true` — Chrome on Linux creates software passkeys with UV=false, so registration 400s on every Linux machine. We pass `requireUserVerification: false` (matches our `userVerification: 'preferred'` policy; UP stays required). `verifyAuthenticationResponse` does NOT enforce UV unless `advancedFIDOConfig.userVerification: 'required'` — leave it that way.

## Hard constraints

1. **Workers runtime compatibility** — code runs on Cloudflare Workers, not Node: no `fs`, no child processes, no Puppeteer/Playwright on the server. Use fetch-based APIs and edge-compatible libs (unpdf, mammoth). Also note: this adapter version exposes bindings as `locals.runtime.env` (NOT `locals.env`) — always access them through `getEnv(locals)` from `src/lib/env.ts`.
2. **No fabricated CV content** — the tailoring LLM may only rephrase/emphasize facts present in the extracted profile (ADR-005). Missing skills go to the gap section, never silently added.
3. **Cost control for LLM** — SQL prefilter before any LLM matching call; cap jobs per run; cache/reuse matches when profile & job unchanged.
4. **Secrets** — never in code, config files, or git. Names of expected secrets are documented in `.dev.vars.example`.
5. **D1 row size** — keep job descriptions truncated; oversized raw text goes to R2.
6. **Two environments** — every deploy/migration/secret command MUST specify `--env staging` or `--env production`.
7. **Sessions are NOT Astro sessions** — auth sessions live in the D1 `sessions` table (ADR-006). Never use `Astro.session` / session APIs; the `@astrojs/cloudflare` adapter prints a harmless "Enabling sessions with Cloudflare KV" notice at build time because there is no disable switch — the `SESSION` KV binding intentionally does not exist and is never called.
8. **Imports use the `@/` alias** — configured as `paths: {"@/*": ["src/*"]}` in tsconfig. Always `import { x } from '@/lib/...'`, never multi-level relatives (`../../lib/...`): this codebase hit wrong relative-depth import bugs 3× in one day before adopting the alias.
9. **Astro + React UI components (No `asChild` in `.astro` files)** — Radix `Slot.Root` (`asChild`) breaks when crossing the Astro-React boundary because Astro injects synthetic slot wrappers (`astro-slot`), causing Radix to drop all merged styles and render raw, unstyled HTML tags. For links, use `<Button href="...">` directly (supported natively in `src/components/ui/button.tsx`). When passing styles to React components from `.astro` files, always use `className`; `class` is for native HTML elements and has been silently dropped at this boundary. Shared React UI components should follow the normal React `className` API and must not add a separate `class` prop alias.
10. **API conventions (ADR-037)** — every JSON API error goes through `apiError`/`apiUnauthorized` from `@/lib/api` (`{ error: <machine code>, message?: <Vietnamese prose> }`; 401 is always `{ error: 'unauthorized' }`); every session-authenticated mutating route (POST/PATCH/DELETE) calls `assertSameOrigin` (exception: token-authed ops routes like `/api/jobs/sync`). Never store raw session ids in D1 — they are stored SHA-256 hashed; any code comparing a cookie value against `sessions.id` must hash it first via `src/lib/auth/session.ts` / `codec.ts` (ADR-036).
11. **LLM output integrity (ADR-005 enforced in code)** — task modules in `src/lib/llm/` pass a `validate` hook to `chatJson` (see `fabrication.ts`); claimed skills must reconcile with the profile and `resourceHint` must never contain a URL. New LLM task = new validate hook, not just prompt text.
12. **Mobile: NO card wrappers around forms/components** — chủ project ghét form bị nhốt trong Card (`border` + `rounded` + `bg-card` shell) trên mobile. Ở mobile view (< `sm`/`md`), form và component phải nằm flush trên canvas: full-width, không viền bao, không bo góc khung ngoài, phân tách bằng spacing/`border-b` hairline. Card/panel (viền + nền khác) chỉ dùng cho desktop rộng (`md:` trở lên) hoặc cho các panel dữ liệu (stat, table, chart) — không dùng để "đóng khung" form/input. Khi viết UI mới: kiểm tra breakpoint mobile trước, dùng `border-0 md:border` / `rounded-none md:rounded-lg` (hoặc bỏ shell hẳn) thay vì bọc Card quanh form.
12b. **Layout DÙNG RỘNG viewport — KHÔNG cột hẹp căn giữa trên desktop + content căn trái** (owner nhắc 2 lần 09-11-2026, tham chiếu openrouter.ai/pricing): trang marketing/public KHÔNG dùng `max-w-3xl mx-auto` tạo cột 768px giữa màn rộng với hai bên trống — dùng `max-w-6xl`/`max-w-7xl` (~86-90% viewport), dồn info DÀY THEO CHIỀU NGANG: bảng so sánh dạng band (label trái + cột gói, tham chiếu /pricing), grid 2-4 cột (feature/FAQ), thay vì stack dọc thưa. Mobile giữ stack + card data-panel bình thường (HC#12). Riêng PHẦN CHỮ: vẫn căn trái editorial — không `text-center` + emoji khổng lồ cho prose/panel trạng thái (success/error/empty); `items-center`/`justify-center` chỉ cho cơ chế flex, nội dung nút, icon badge, artifact vuông (QR).
13. **`.astro` templates render THUẦN — precompute mọi logic ở frontmatter** (ADR-072, sau 2 lần dính): expression phức tạp trong template `.astro` (nested ternary + hàm gọi như `Math.round` trong `class:list`, template literal `` `…${x}…` `` lồng trong expression, fragment `<>`) làm astro-compiler sinh TSX hỏng → esbuild/dev 500 "Expected ) but found }" ở vị trí SAI (stale qua nhiều edit), còn `tsc --noEmit` KHÔNG bắt (không check `.astro`) và lỗi compile khi build khác lỗi runtime của constraint cũ. Nguyên tắc: mọi phép tính/ghép chuỗi/class điều kiện tính sẵn trong frontmatter rồi map thuần trong template; nhiều phần tử con dùng `<Fragment>` (KHÔNG dùng `<>`); mỗi trang/branches render `.astro` mới phải runtime smoke (curl từng nhánh) — undefined identifier & syntax vẫn qua được tsc + build.
14. **PRODUCTION là deploy-gated bởi owner (2026-11-01, chốt lại 2026-11-07)** — `viecnhanhai.com` (+ `www`) là **PRODUCT THƯƠNG MẠI ĐANG PHỤC VỤ NGƯỜI DÙNG THẬT**. Agent KHÔNG BAO GIỜ được tự ý deploy lên production; mặc định mọi lệnh deploy/migrate/secret PHẢI nhắm `--env staging` (`staging.viecnhanhai.com`, MCP: `mcp-staging.viecnhanhai.com`). Production (`viecnhanhai.com`, MCP: `mcp.viecnhanhai.com`) CHỈ được chạy khi user yêu cầu rõ ràng trong hội thoại ("deploy production", "lên production"...). Bao gồm: `npx wrangler deploy --env production` (mọi config: `wrangler.jsonc`, `wrangler.ingest.jsonc`, `wrangler.mcp.jsonc`), `wrangler d1 migrations apply cvmatch-production ... --remote` và mọi lệnh `--remote` đụng DB/bucket production (`d1 execute`, `r2 object put/delete`), `wrangler secret put ... --env production`, `wrangler rollback` trên production, và `gh workflow run Deploy` (job `deploy-production` trong `.github/workflows/deploy.yml`). CI: push lên main tự deploy STAGING (theo thiết kế, không cần hỏi) — production chỉ chạy qua `workflow_dispatch` + GitHub environment `production` required reviewers (agent không tự trigger). Task cần đụng production (vd. bug chỉ gặp ở prod, verify data prod) → đọc/GET thoải mái, nhưng ghi/deploy phải hỏi user trước. Ghi chú: rule này chặn agent; rào kỹ thuật duy nhất đối với CI là environment protection — đừng tự gỡ required reviewers.
15. **MỘT package manager cho repo: npm; KHÔNG chạy pnpm/bun/yarn install (ADR-192)** — repo chuẩn là `package-lock.json` (đã commit). Ngày 07-11 một session chạy `pnpm install` đã: xóa `node_modules/.vite/deps` + thiếu file miniflare (`dev-registry.worker.js`) → Astro panic ENOENT → dev server rơi trạng thái nửa vời → mọi island lazy (popup Kết nối AI) 504 "Outdated Optimize Dep" vô hạn. Muốn cài/thêm package: `npm install`. Dev server tự nhiên 504 deps: nghi ngờ ĐẦU TIÊN = astro dev thứ hai còn chạy (check `ss -tlnp` + `ps -eo pid,cmd | grep "astro dev"` — port không listen ≠ tree chết, phải kill process GROUP) hoặc node_modules vừa bị PM khác cài đè → fix: dọn server thừa + `npm install` + `rm -rf node_modules/.vite/deps` + restart. Cặp kèm: MỌI bare import client-side mới (component/island, lazy hay eager) PHẢI thêm vào `vite.optimizeDeps.include` trong `astro.config.mjs` cùng commit — thiếu 1 dep là Vite discover trễ → chunk React nạp qua 2 URL (có/không `?v=`) → 2 bản React → island crash `reading 'useState'` (đã dính ở board). Rà soát list bằng grep CẢ nháy đơn lẫn nháy kép (component shadcn dùng `"`): `grep -rhoE "from ['\"][^'\"./][^'\"]*['\"]" src/components src/lib` (ADR-192).
16. **File làm việc tạm của agent KHÔNG đặt trong `/tmp`** — máy khởi động lại là mất sạch (23-11-2026: hai session cùng mất script đo, worktree tách và harness giữa chừng). Worktree tách → `~/.cache/cvm-worktrees/<tên>`; script đo/chụp, fragment, log → `~/audits/cv-match/<việc>-<ngày>/work/`. Script dựng môi trường phải chạy lại được từ HEAD (một lệnh dựng lại được toàn bộ).

## Git rules

- One logical step/feature = one commit. Commit before moving to the next step.
- Commit message prefix: `docs:` / `feat:` / `fix:` / `chore:` / `test:` (+ scope, e.g. `feat(matching): ...`).
- Never commit `.dev.vars`, `.env*`, `.wrangler/`, `node_modules/` (see `.gitignore`).
- **ADR/US numbering on parallel branches:** đã 2 lần nhánh song song đụng số (ADR-059/060 hero↔passkey, ADR-061 Stitch↔MCP). Khi viết ADR/US mới trên nhánh không phải main, ĐỪNG lấy "số kế tiếp" từ nhánh đó — fetch main và đọc số cao nhất hiện có của `docs/decisions.md` / `docs/user-stories.md` trước khi mở số; khi merge nhánh có ADR/US mới, kiểm tra trùng số rồi renumber + sửa tham chiếu chéo (fdd mapping, code comments) TRƯỚC khi merge.
- **ADR numbering trên CÙNG working tree — check-tail + append KHÔNG atomic** (dính 2 lần 22-11: ADR-330 và ADR-338 bị lấy ngay giữa lúc đọc tail rồi append): `grep tail` rồi `printf >> file` là 2 thao tác rời — session khác chen giữa là trùng số. Làm NGUYÊN TỬ bằng python 1 lần: đọc file → assert số kế tiếp chưa tồn tại (`assert f'## ADR-{n}\\n' not in s`) → append → ghi file 1 lần; ngay sau append re-check `grep -c`. Nếu vẫn trùng (bị cuộm vào commit session khác thì khỏi đụng; entry của MÌNH chưa commit thì renumber ngay bằng commit docs nhỏ, ghi chú nguyên nhân).
- **Session song song trên CÙNG working tree — chống cuộm commit** (đã dính 3+ lần: 51878f6/7cab9a4 bị cuộm ADR-258; 22-11-2026 docs ADR-324/F312/US-58 kẹt trong 3c6dcae của session khác): khi repo có session khác đang mở cùng cây, (1) KHÔNG BAO GIỜ `git add -A` / `git add .` — chỉ add đúng file mình sửa; (2) commit bằng pathspec `git commit -m "..." -- <file...>` để bỏ qua staged entries của session khác (chống race); (3) file untracked phải `git add <file>` trước rồi mới đưa vào pathspec; (4) trước khi commit `git log --oneline -3` + `git diff -- <file mình>` xem session kia vừa commit/sửa gì — nếu docs của mình đã bị cuộm vào commit kia thì ghi chú trong commit message phần code của mình (mẫu: xem c315510), KHÔNG rebase/rewrite commit của session khác.

## Ads decisions log (mandatory, owner rule 2026-11-07)

- EVERY advertising decision MUST be appended to `docs/ads-decisions.md` (Vietnamese, append-only, `AD-NNN` numbering) **at the moment it is made** — never retroactively at the end. Scope: ad/analytics accounts & business portfolios, pixel/tag IDs, console settings (data retention, Google Signals, advanced matching, data sharing), conversion events, campaigns, budgets, targeting, creatives, and performance reviews.
- Reversing a decision = new entry marked `thay thế AD-nnn`; never edit old entries. Decisions that change code still need an ADR in `docs/decisions.md` (link both ways).
- Agents never type the owner's passwords/2FA for ad consoles — the owner logs in, the agent drives (AD-007).
- **Versioned goals before campaigns (owner rule 2026-11-07, AD-015):** NO campaign / ad set / ad may be created or changed until an `approved` goal version exists in `docs/ads-goals.md`. Every ad-parameter change (budget, bid, audience, creative, placement, landing) is a planned iteration `G<n>.I<m>` — hypothesis, ONE parameter group, metric, pre-set keep/kill/scale thresholds, evaluation window — written BEFORE launch and concluded after. Redefining success = new goal version (`G<n+1>`), never edit old versions. Unknown inputs are written `MISSING`, never estimated.

## Task backlog (mandatory, owner rule 2026-11-21)

- EVERY task that emerges while working — new feature, bug fix, pending owner decision, follow-up, audit finding worth fixing — MUST be recorded as a card in the GitHub Projects backlog **at the moment it is identified** (same discipline as the Ads decisions log). No task may live only in conversation or memory.
- Backlog: user project #3 **"CV-Match"** — https://github.com/users/RioVicorne/projects/3 (projectV2 ID `PVT_kwHOBsAQ584BslJx`). The `gh` token needs the `project` scope: `gh auth refresh -h github.com -s read:project,project` (device flow; `-h github.com` is required when non-interactive).
- Create cards via GraphQL mutation `addProjectV2DraftIssue` (NOT `addProjectV2DraftItem` — it doesn't exist), then set `Status: Backlog` + `Priority` (P0/P1/P2) with `updateProjectV2ItemFieldValue`. A draft issue lives only in the project; convert to a real repo issue ("Convert to issue") when work actually starts.
- Card title prefixes: `[Decide]` (owner yes/no decision) / `[Do]` (implementation) / `[Deploy]` / `[Verify]`. Body: context, what exactly is pending, source pointer (`docs/decisions.md`, audit report path, memory).
- While working a task, move its card `Backlog → In progress → Done` in the same session — never leave stale columns.
- The board is the owner's: adding cards is always allowed; deleting or editing owner-created cards requires asking first.

## Self-evolve protocol (mandatory)

This repo is maintained by AI agents that must **keep their own knowledge current**:

1. **Before starting any task**
   - Read `docs/fdd.md`, `docs/decisions.md`, and check the session todo list.
   - If your planned change contradicts any ADR → stop and write a new ADR first (see 2).
2. **When a decision changes or a new decision emerges while working**
   - Append a new ADR entry to `docs/decisions.md` **at the moment of the decision** (never retroactively at the end).
   - ADRs are append-only: to reverse ADR-nnn, write a new ADR marked `supersedes ADR-nnn`.
   - Update `docs/fdd.md` (decomposition) and `docs/user-stories.md` in the **same commit** as the code change.
3. **After finishing work**
   - Verify docs still match reality (commands, paths, schemas). Fix drift in the same commit.
   - If you hit the same problem/gotcha twice, distill it into a rule in this file (add to Hard constraints or a new section) so future agents don't repeat it.
   - If a library/version assumption proved wrong, record the finding in the relevant ADR's consequences or in this file.
4. **When unsure**
   - Prefer what the ADRs and this file say. If neither answers it, decide, then record the decision per rule 2.

## Definition of done (per feature)

- [ ] Code implemented, `npm run build` and `npx vitest` pass.
- [ ] Docs updated (FDD leaf nodes, user stories, ADR if decisions changed).
- [ ] Every follow-up/pending task spawned by this feature is a backlog card (see "Task backlog" section).
- [ ] Committed as its own commit with a conventional message.

<!-- vn-law-check:start -->
## Audit pháp lý website theo luật Việt Nam (vn-law-check)

Khi được yêu cầu audit/rà soát pháp lý website theo luật Việt Nam, đọc và làm theo `.vn-law-check/AGENTS.md`. Mọi đường dẫn trong file đó tính từ thư mục `.vn-law-check/`.
<!-- vn-law-check:end -->
