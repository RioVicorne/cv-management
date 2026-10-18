# CV-Match — Architecture Review (2026-10-18)

> Đánh giá kiến trúc toàn codebase tại commit `aeb470b` (main). Chỉ đọc, không sửa code.
> Phạm vi: toàn bộ `src/`, `workers/`, `migrations/`, `wrangler*.jsonc` (~13.3k LOC, 137 file), đối chiếu với `docs/decisions.md` (35 ADR) và `docs/fdd.md`.

---

## 1. Kết luận tổng quan

**Kiến trúc tốt và có kỷ luật.** Tách lớp rõ ràng, ADR discipline thực chất, test chạy SQL thật thay vì mock, cost-control cho LLM đặt đúng tầng. Các vấn đề tồn tại không phải lỗi thiết kế mà là nợ kỹ thuật tích lũy ở tầng route (fat controllers, helper bị nhân bản) cộng với 2–3 điểm bảo mật nên sửa sớm.

| Trục | Đánh giá |
|---|---|
| Tuân thủ ADR | Tốt — code tham chiếu số ADR inline, chuỗi supersession rõ |
| Tách lớp (pages → API → lib → D1/R2) | Tốt ở tầng lib; yếu ở tầng route (DB orchestration nằm trong routes) |
| Bảo mật auth | Cao, còn 2 điểm bất nhất (session id raw, lỗi config lộ trong 500) |
| Cost control LLM | Đúng thiết kế ADR-002/007: prefilter → cap → truncate → cache → rotate |
| Kiểm thử | Nổi bật: in-memory SQLite shim thay mock; còn ít test ở HTTP boundary |
| Nhất quán API | Yếu — envelope 401/400/500 lệch nhau giữa các route |
| Docs vs code | 1 drift trong `AGENTS.md` (`src/lib/db.ts` không tồn tại) |

---

## 2. Kiến trúc hiện tại

```
Pages (Astro SSR, server-render thuần)     src/pages/*.astro
  └─ React islands (tương tác cục bộ)      src/components/**  (fetch trực tiếp API)
API routes (thin → fat, không đồng đều)    src/pages/api/**
  └─ lib                                   src/lib/
       ├─ auth/      (12 module: password, tokens, state, session, identity,
       │              email-flow, rate-limit, cleanup, google, github, email, index)
       ├─ llm/       (client + providers + 4 task: extract/match/roadmap/tailor)
       ├─ schemas/   (zod: profile, match, roadmap, tailored — dùng cho cả LLM output lẫn D1 read)
       ├─ matching/  (prefilter SQL/JS top-N)
       ├─ parsers/   (unpdf, mammoth, dispatcher + size cap)
       └─ ingest? — KHÔNG: db.ts không tồn tại; D1 query nằm rải trong routes + adapters
Ingest (2 entrypoint, dùng chung 1 sync)   src/ingest/sync.ts
  ├─ cron worker                           workers/ingest.ts (import syncAll + purgeExpiredAuthData)
  └─ API ops                               src/pages/api/jobs/sync.ts (INGEST_TOKEN)
Bindings                                   D1 (DB), R2 (STORAGE), ASSETS — qua getEnv(locals)
```

**Nhận xét cấu trúc:**

- Phân rã chức năng khớp FDD: 6 cụm F1–F6 đều truy vết được tới module thật; FDD được cập nhật theo ADR (FDD 2.6 có purge auth, FDD 6.5 mở rộng theo ADR-034).
- Ingest là điểm sáng: `workers/ingest.ts` và `pages/api/jobs/sync.ts` import cùng `syncAll`/`syncSource` từ `src/ingest/sync.ts` — không nhân bản logic. Worker chỉ thêm try/catch độc lập từng nguồn; API route chỉ thêm check `INGEST_TOKEN`. (Lưu ý: worker import bằng relative path vì wrangler không resolve alias `@/` — đã chú thích tại `src/ingest/sync.ts:2-4`.)
- Điểm mới của ADR-035 (đang làm dở trong working tree khi review: xóa `refresh.ts` + `SyncJobsButton.tsx`, thêm `RefreshJobsButton.tsx`) hợp lý — rút gọn ingest về đúng 2 đường: cron + ops.

---

## 3. Điểm mạnh

### 3.1 Kỷ luật ADR hiếm thấy
35 ADR append-only, supersession chuỗi rõ (ADR-035 ⊃ ADR-031, ADR-030 ⊃ một phần ADR-016, ADR-014 ⊃ một phần ADR-013...), docs đổi cùng commit đúng quy tắc repo. Code comment tham chiếu số ADR tại nơi sử dụng (ví dụ `cleanup.ts:5-14` lý luận chi tiết về format timestamp D1 kèm regression test).

### 3.2 Auth: security posture cao
- PBKDF2-SHA256 600.000 vòng; verify chạy dummy-derive khi input malformed để phẳng timing (`password.ts:41-49`).
- So sánh timing-safe cho password và HMAC state (`password.ts:26-31`, `state.ts:52-55`); state có HMAC + TTL 10 phút, kiểm tra khớp cookie AND query rồi verify HMAC (`callback.ts:24-37`).
- Reset token chỉ lưu SHA-256 hash, single-use, revoke toàn bộ session khi reset (`email-flow.ts:57,186-199`).
- Origin check trên mọi route auth thay đổi state: `password.ts:12`, `email/[action].ts:10`, `logout.ts:8`, `email/verify.ts:19`.
- Không log token/secret nào (đã grep toàn repo).
- google.ts bỏ qua verify chữ ký JWT nhưng kiểm tra `aud`/`iss`/`exp`/`email_verified` — có lý do backchannel confidential client ghi rõ (`google.ts:3-4,66-75`).

### 3.3 Cost control LLM xếp lớp đúng chỗ (ADR-002/007)
1. SQL/JS prefilter chọn top-25 job trước khi gọi LLM (`prefilter.ts:80-110`), cap enforce server-side (`match.ts:13`).
2. Truncate input (CV text, JD) tại `extract-profile.ts:64`, `match-jobs.ts:30-32`, `tailor-cv.ts:43`.
3. Cache 7 ngày: match dedupe theo (profile, job) (`match.ts:61-75`), roadmap theo matchId (`[matchId].ts:55-69`); tailor cố tình không cache (ADR).
4. Skip LLM hoàn toàn khi không có skill gap (`generate-roadmap.ts:70-79`).
5. Rotation gom về một chỗ duy nhất `client.ts:94-109`: loop provider → zod validate → rotate khi HTTP/network/schema error, tích lũy `attempts` vào `LlmError` để debug.
6. Provider là data chứ không phải class hierarchy: `LlmProvider` interface + mảng `BULK_PROVIDERS` tĩnh lọc theo env (`providers.ts:7-69`); bulk-custom đứng đầu rotation khi cấu hình đủ 3 biến `BULK_LLM_*` (ADR-011).

### 3.4 Kiểm thử thật thay vì mock
`src/testing/d1.ts` bọc `node:sqlite` in-memory thành D1 adapter, nạp nguyên chuỗi migrations, honor `batch` như transaction (`d1.ts:46-60`). Test session/rate-limit/identity seed bằng SQL thô và assert trên constraint + date-math thật của SQLite. `client.test.ts` test rotation cả trường hợp JSON bọc markdown fence và schema mismatch. `prompts.test.ts` là drift-guard giữa prompt và zod schema, sinh ra từ sự cố thật (ghi trong header file).

### 3.5 Ingest pipeline sạch
Adapter uniform trong thực tế: `fetchXxxJobs(env, limit) => Promise<NormalizedJob[]>` + `mapXxx()` riêng cho fixture test (4/4 adapter đều vậy). Zod `normalizedJobSchema` (`types.ts:9-23`), strip HTML + truncate 8k, junk-row guard, dedupe in-batch bằng Map (`normalize.ts:79-99`), upsert atomic `db.batch` keyed `UNIQUE(source, external_id)` (`normalize.ts:41-57`), chunked pre-SELECT đếm job mới (`normalize.ts:102-121`), lỗi một nguồn không chết nguồn khác (`sync.ts:76-131`).

### 3.6 Vệ sinh code tổng thể tốt
0 TODO/FIXME toàn repo. Magic number đều là named constant (`match.ts:13-15`, `normalize.ts:60`). Mọi query profile đều khóa `user_id`. Status code dùng chủ đích (401/400/404/413/422/429/502/503).

---

## 4. Rủi ro nên sửa sớm (P1)

### P1-1 — Session id lưu raw trong D1
`session.ts:30-31` lưu session id ngẫu nhiên 32 byte **không hash**, trong khi reset token lại lưu SHA-256 hash (`tokens.ts:6-8`, `email-flow.ts:57`). Bất nhất trong chính discipline của codebase: D1 bị lộ (dump/backup/SQL injection) → kẻ xấu có session dùng được ngay, không cần crack.
**Hướng sửa:** hash session id như auth_tokens (SHA-256), cần migration + graceful invalidation session cũ.

### P1-2 — Ràng buộc "không bịa CV" chỉ enforce bằng prompt (hard constraint #2)
Zod chỉ validate shape, không validate provenance. Không có check nào bảo đảm:
- `coreSkills` là subset của `profile.skills` (risk: LLM thêm kỹ năng không có trong CV);
- highlights được giữ verbatim;
- `resourceHint` không chứa URL tự chế (`roadmap.ts:18` — chưa có `refine`, ví dụ fix 1 dòng: `z.string().refine(v => !/https?:/.test(v))`).
Slot `gapNote` (`tailored.ts:62`) cách ly kỹ năng thiếu chỉ theo convention, không có check.
ADR-005 chữ ký là "prompt phải có ràng buộc" nên đây không phải vi phạm ADR, nhưng với model free-tier thì hallucination là câu hỏi "khi nào" chứ không phải "có hay không" — rủi ro sản phẩm lớn nhất về lâu dài.
**Hướng sửa:** post-check so sánh skills output ⊆ profile + `.refine()` chặn URL; đưa vào test.

### P1-3 — Lỗi config lộ nguyên văn trong 500 response
`callback.ts:37-38` trả message lỗi missing-secret verbatim trong body → kẻ xấu dò được secret nào đang thiếu (recon trước khi attack OAuth flow).
**Hướng sửa:** log chi tiết ra server (`console.error`), response trả message chung chung.

### P1-4 — Provider rotation vô trạng thái, không backoff
Provider vừa 429 lại được thử **đầu tiên** ở call kế tiếp, không có per-provider cooldown/backoff — trong khi 1 run match có tới 25 call LLM (`match-jobs.ts:111-126`). ADR-007 hệ quả đã hứa "retry/backoff, chuyển provider khi 429" — rotation có, backoff chưa. Hậu quả: primary bị rate-limit thì cả run vẫn lần lượt đập vào nó trước mỗi call, tăng latency toàn run.
**Hướng sửa:** module-level Map provider → cooldown-until (Worker isolate sống đủ lâu để có ý nghĩa), hoặc đơn giản: sắp lại thứ tự trong 1 run sau lần 429 đầu.

---

## 5. Nợ kỹ thuật tầng route (P2)

### P2-1 — Fat controllers, thiếu service layer
DB orchestration nằm hết trong API routes:

| Route | LOC | Trách nhiệm |
|---|---|---|
| `pages/api/roadmap/[matchId].ts` | 128 | ownership JOIN + TTL cache read + LLM call + INSERT, cả GET lẫn POST (`:42-69, 99-127`) |
| `pages/api/match.ts` | 116 | TTL dedup query + **upsert từng row một D1 round-trip trong loop** (`:80-104` — trong khi ingest đã batch) + SQL interpolate constant `:67` |
| `pages/api/cv/index.ts` | 105 | R2 put + LLM extract + INSERT + active-profile promotion (`:29-76`) |
| `pages/api/tailor.ts` | 101 | active-profile fallback + owner check + skills parse + INSERT (`:34-98`) |

Bộ ba "lấy active profile → check owner → parse skills_json" copy-paste ít nhất 3 nơi (`match.ts:33-56`, `tailor.ts:34-59`, roadmap). UI cũng vậy: `dashboard/index.astro` 486 LOC và `profiles/index.astro` 470 LOC chứa query + mapping + format + inline `<script>` controller.

### P2-2 — API envelope không nhất quán
- 14 call site `requireUser`, 12 dùng `error: 'unauthorized'` nhưng lệch nhau: `'Chưa đăng nhập.'` (`auth/password.ts:11`), `'Cần đăng nhập để import job'` (`jobs/import.ts:14`), `'unauthorized'` (`match.ts:19`).
- Error shape: `{error}` (`match.ts:50`), `{error, message}` (`tailor.ts:42`, `cv/[id].ts:56`), `{error, issues}` (`onboarding.ts:33`, `cv/[id].ts:65`).
- Mã máy (`no_profile`, `llm_failed`, `not_found`) trộn với prose tiếng Việt trong cùng field `error` ở các route anh em (`tailor.ts:51,85` vs `match.ts:39,55`).
- Validation thiếu hệ thống: zod chỉ nơi có schema (`onboarding.ts:30`, `cv/[id].ts:62`); còn lại typeof thủ công (`tailor.ts:25-31`, `jobs/import.ts:26-32`, `match.ts:27-28`).
→ Client không thể parse lỗi thống nhất; mỗi island tự re-implement `res.ok` + toast + restore-button boilerplate.

### P2-3 — Helper nhân bản (đo đếm được)
- `parseStringArray`/`parseSkills`: **6 bản** — `prefilter.ts:36`, `match-jobs.ts:58`, `pages/api/tailor.ts:66`, `roadmap/[matchId].ts:26`, `jobs/index.ts:29` (api), và 3 bản nữa trong `.astro` (`dashboard:43`, `jobs/index.astro:113`, `jobs/[id].astro:59`).
- Codec base64url: 3 bản (`password.ts:4-14`, `state.ts:6-18`, `google.ts:36-38`); hex encode: 3 bản (`session.ts:24`, `tokens.ts:3,8`, `state.ts:29`).
- `SOURCE_LABELS`: 3 bản (`dashboard:85`, `jobs/index.astro:84`, `jobs/[id].astro`).
- Hằng TTL 7 ngày khai báo 2 nơi (`[matchId].ts:16`, `match.ts:15`); magic string `'Hồ sơ cá nhân — '` ×2 với rename guard `LIKE` fragile (`cv/[id].ts:70,76`).

### P2-4 — Bypass zod và drift schema
- `cv/[id].ts:37` dùng `JSON.parse(...) as CVProfile` thay vì `parseCVProfile` mà mọi nơi khác dùng.
- Mỗi `SYSTEM_PROMPT` tự chép zod schema ra JSON text; drift-guard test chỉ check tên field dạng substring, không check type (`prompts.test.ts:16-19`).
- `CandidateJob` mang tên cột D1 `skills_json` và re-parse inline trong tầng LLM (`match-jobs.ts:9-13,58-64`) — DB-shape concern rò vào tầng không nên biết.
- Stale comment `extract-profile.ts:56` ("coerce lại ở đây" — không còn coercion).

### P2-5 — Auth module naming + trùng lặp nhỏ
- `src/lib/auth/index.ts` không phải barrel mà chứa config loaders + `sanitizeRedirect`, và `email-flow.ts:5` import từ `"index"` — tên module gây hiểu nhầm; `GoogleAuthConfig` (`index.ts:6-10`) trùng cấu trúc `ProviderAuthConfig` (`index.ts:12-16`).
- `google.ts` vs `github.ts` cùng shape nhưng tên hàm lệch (`buildAuthUrl` vs `buildGithubAuthUrl`), return shape lệch (`sub` vs `subject`).
- `requireUser` (`session.ts:68-70`) là wrapper `?? null` gần như thừa — nhưng lại được 14 route dùng như auth-guard, khiến mỗi route vẫn tự viết dòng 401.

---

## 6. Vệ sinh + docs drift (P3)

| # | Vấn đề | Evidence |
|---|---|---|
| P3-1 | **`AGENTS.md` khai sai layout**: ghi `src/lib/db.ts (D1 queries)` nhưng file không tồn tại — query nằm trong routes/adapters. Với repo do agent bảo trì, drift này có hậu quả thật. | `ls src/lib/` |
| P3-2 | Naming gây nhầm: `/api/cv/*` đụng bảng `profiles`; `/cv/[id]` là preview CV tailored; `/profile` (account) vs `/profiles` (danh sách CV); middleware phải hack prefix-collision có chú thích | `middleware.ts:6-7`, `cv/[id].astro:28` |
| P3-3 | Endpoint gần như chết, không client nào gọi: `GET /api/jobs`, `GET /api/cv` (list), `GET /api/cv/active` (GET) | `jobs/index.ts:38`, `cv/index.ts:81`, `cv/active.ts:30` |
| P3-4 | `allowAuthAttempt` chạy DELETE sweep **mỗi** auth request, trùng với cron purge — thêm 1 write/request | `rate-limit.ts:18` vs `cleanup.ts:37` |
| P3-5 | `wrangler*.jsonc`: `database_id` staging/production vẫn là `TODO_REPLACE_AFTER_wrangler_d1_create` — chưa provision | `wrangler.jsonc:45,64` |
| P3-6 | Magic strings: template `'classic'` (`tailor.ts:95`); sentinel `'no-gap'`/`'cache'` nhét vào field `provider` (`generate-roadmap.ts:77`, `[matchId].ts:67`); default model `'glm-4.6'` hardcode (`providers.ts:63`); SQL interpolate constant `-${MATCH_TTL_DAYS} days` (`match.ts:67`) | như đã liệt kê |
| P3-7 | SSR sequential awaits (batchable, chưa phải N+1): dashboard profile → matches; jobs page COUNT → list → sync_runs | `dashboard:30,71-83`, `jobs/index.astro:51,73,154` |
| P3-8 | Mutations xong toàn bộ `location.reload()` thay vì update state — chấp nhận được nhưng pervasive | `dashboard:466`, `profiles:443,463`, `OnboardingWizard:214` |
| P3-9 | `src/lib/utils.ts` là re-export 1 dòng của package `cn` — indirection thừa | `utils.ts`, `package.json:26` |
| P3-10 | Test gap: HTTP boundary (OAuth exchange, Resend fetch) gần như chưa test (`google.test.ts` 33 dòng, chỉ URL building); match chunking/failure accounting chưa test | agent auth + llm |
| P3-11 | CSRF/Origin check chỉ có trên auth routes; các mutating route khác (`/api/tailor`, `/api/match`, `/api/cv/*`) dựa hoàn toàn vào SameSite=Lax (`session.ts:62`) — được bảo vệ ở mức Lax nhưng yếu hơn standard tự đặt ra cho auth | `password.ts:12` vs `tailor.ts` |
| P3-12 | State cookie/query compare dùng `!==` thường (non-timing-safe) — rủi ro thấp vì HMAC check theo sau | `callback.ts:24-25` |

---

## 7. Đề xuất thứ tự ưu tiên

1. **P1-1** hash session id (migration + invalidation có kiểm soát).
2. **P1-2** structural anti-fabrication: `.refine()` chặn URL trong `resourceHint` + post-check `coreSkills ⊆ profile.skills` + test.
3. **P1-3** che lỗi config ở 500 (log server, message chung chung) — fix 5 phút.
4. **P1-4** per-provider cooldown sau 429 (đơn giản nhất: đổi thứ tự trong-run).
5. **P2-3** gom `parseStringArray`/codec/`SOURCE_LABELS`/TTL thành util chung — đợt refactor nhỏ, mở đường cho:
6. **P2-1/P2-2** tách service layer (`src/lib/profiles.ts`, `src/lib/matches.ts`...) + chuẩn hóa envelope API một helper (`jsonError(code, status, ...)`).
7. **P3** dọn dẹp theo commit nhỏ: sửa `AGENTS.md` (P3-1) nên làm ngay vì cost thấp — ảnh hưởng trực tiếp tới agent tương lai.

---

## Phụ lục — Điều kiện đánh giá

- Snapshot: commit `aeb470b` + working tree **đang có thay đổi chưa commit** thực hiện ADR-035 (xóa `src/pages/api/jobs/refresh.ts`, `SyncJobsButton.tsx`; thêm `RefreshJobsButton.tsx`; sửa `docs/decisions.md`, `docs/fdd.md`, `docs/user-stories.md`, `jobs/index.astro`). Review không đụng vào các file đang dở dang này.
- Phương pháp: quét cấu trúc + đọc trực tiếp docs (FDD, 35 ADR) + 3 luồng review song song (auth / llm+domain lib / routes+UI+ingest), mọi finding đều có evidence `file:line`.
- Chưa chạy `npm run build` / `npx vitest` trong đợt review này (đánh giá là cấu trúc, không xác nhận build).
