# 11 — Phased Implementation Roadmap (Deliverable 12) — rev 2

> **Rev 2 (sau review kiến trúc):** thêm **Phase 1.5 (level-aware matching thin slice)**, seed taxonomy **1 nghề duy nhất + dogfood**, **hoãn Admin rules UI** khỏi Phase 2 (seed bằng migration), và **kill-switch metric cho từng phase** — làm đúng thứ tự "dọn nhà → deploy → mỏng → dày".

Nguyên tắc: mỗi phase là **nhánh riêng, merge khi "Definition of done" của repo đạt** (build + tsc + vitest + docs cùng commit); feature flag `src/lib/flags.ts` giữ mặc định OFF cho UI mới cho tới khi phase sau bật (pattern ADR-053). Không bao giờ deploy song song 2 breaking migration.

## Phase −1 — Dọn nhà & lên production (ĐI TRƯỚC mọi phase kỹ thuật)

- **Commit ~28+ file WIP** đang nằm working tree từ các session song song (tunnel/passkey/board/ADR-123/124/131/133) — verify build + test theo từng cụm, commit thành các logical commit. Không dọn thì Phase 1 conflict ngay ngày đầu.
- **Deploy production lần đầu**: apply toàn bộ migration remote (0006+ còn nợ), set secrets thiếu (RESEND, ADMIN_USERNAME/ADMIN_PASSWORD_HASH), `wrangler deploy --env production`, smoke 5 route chính. Mọi giả định parity staging≈production của bộ kiến trúc này mặc định sai cho tới khi bước này xong.
- **Nghiệm thu**: production chạy được login → ví → match → board; CI xanh.
- Kill-switch metric cho cả bộ engine: nếu sau Phase 1 vẫn **0 user ngoài chính chủ** tạo occupation context → dừng ở Phase 1.5, không xây Phase 2–5.

## Ràng buộc UI cho MỌI phase (từ design-system + ui-ux-pro-max, khớp quy ước repo)

1. **Không hệ thống UI mới** — 100% token + primitive hiện hành: shadcn/zinc qua `src/components/ui/*`, Tailwind v4, Geist Sans/Mono; icon chỉ Lucide (một họ, một stroke-width). Không thêm lớp token design-system song song.
2. Form theo Hard constraint #12 (mobile flush, không Card bao form); label hiện rõ (không placeholder-only), lỗi inline dưới field + `aria-describedby`, loading/disable nút khi async; touch target ≥44px.
3. Tiền tệ/điểm số: `tabular-nums` + format locale (`Intl.NumberFormat('vi-VN')`) — không đổi đơn vị lẫn lộn gross/net trên cùng một control.
4. Assessment/benchmark thiếu dữ liệu = **empty state có hành động** ("Chưa đủ dữ liệu — bổ sung X"), KHÔNG phải spinner vô hạn hay số 0; mọi kết quả dài >1s có progressive feedback (skeleton/toast tiến trình).
5. Dark mode: kiểm tra contrast cặp nội dung chính ≥4.5:1 ở CẢ HAI theme trước merge (repo có dark mode thật).
6. Desktop/mobile dùng cùng một nguồn DTO SSR — không nhánh render logic nghiệp vụ.

## Phase 1 — Domain Foundation (taxonomy + evidence + contexts)
- DB: migration 0013 — **1 bảng `occupations` tự tham chiếu** + skills/occupation_skills + frameworks/dimensions + tracks/bands + `user_occupation_contexts` + `evidence_links`/`verification_records`.
- Seed: **Software Engineering duy nhất** (industry Technology → family Software Development → occupation Software Engineer → specializations FE/BE/Full-stack/DevOps) + skill catalog nhập từ từ điển ADR-051 + mapping ESCO cho node occupation. Các nghề sau = import admin, không code.
- Code: `src/lib/careers/`, `src/lib/evidence/`; API catalog public (tree qua `WITH RECURSIVE`) + contexts CRUD + evidence links (user tier).
- UI: chọn occupation context trong ví (flag `careerIntelEnabled`) — combobox 2 cấp (occupation → specialization) + track + intent.
- **Nghiệm thu**: seed là data thuần (SQL), logic không biết nghề cụ thể nào; search < 50ms local; tests A/B; **dogfood: account riodev gắn context thật**.
- **Kill-switch metric**: ≥50% session vào `/wallet` có ≥1 occupation context sau 2 tuần dùng thật (chỉ tính chủ dự án + beta tester). Dưới ngưỡng → dừng, xem lại UX onboard context.
- Rủi ro: ESCO license chưa verify (A3) → seed mapping để null nếu chưa chắc, attribution bổ sung sau.

## Phase 1.5 — Level-aware Matching (thin slice — giá trị user sớm nhất)
- **Không engine, không bảng mới.** Match prompt (`src/lib/llm/match-jobs.ts`) nhận thêm: occupation context (label) + các skill của profile kèm `self_claimed_level` + tier evidence (`source` → extracted/user_confirmed) — LLM được hướng dẫn chấm thêm `level_compat` (0–100) và `skill_level_gaps` (JD cần mức nào, user đang mức nào) vào `matches.details_json` (ADD COLUMN, default '{}').
- Prefilter: khi user có occupation context, ưu tiên job có skill overlap với `occupation_skills` (SQL sẵn có, thêm 1 join) — vẫn giữ cap 25 job/run (constraint #3).
- UI: thẻ match hiện thêm 1 dòng "Phù hợp trình độ" + gap chip mức (chỉ khi details có) — không layout mới.
- **Nghiệm thu**: scenario test 8 (level cao nhưng thiếu skill chuyên biệt → gap nổi bật); TTL/fabrication checks xanh; chi phí LLM/không tăng (cùng 1 call, prompt dài thêm ~300 token).
- **Kill-switch metric**: tỷ lệ match có details được user click vào `/jobs/[id]` tăng so với baseline 2 tuần trước (dùng Cloudflare Analytics sẵn có). Không tăng → xem lại cách hiển thị trước khi build Phase 2.

## Phase 2 — Assessment Engine (1 nghề, rules seed bằng migration)
- DB: migration 0014 — rule_sets, runs, skill_assessments, competency_results, career_level_result.
- Code: `src/lib/assessment/` 8 calculator + rule loader. **Rule_set + framework + rubric cho Software Engineering seed bằng migration SQL** (đã ghi rõ `calibration: 'initial-heuristic'`); **KHÔNG dựng Admin rules UI** ở phase này — chỉnh rule = migration mới (audit tự nhiên qua git + ADR), admin UI chỉ dựng khi có >1 bộ rule thật đang chạy (dời Phase 7).
- API: assessments routes (DTO user) + admin trace đọc thẳng từ SQL console nếu cần (không UI).
- UI: trang "Trình độ" trong ví (flag): level + confidence label + coverage + checklist thiếu; **dogfood trên account riodev trước khi bật flag ở staging**.
- **Nghiệm thu**: scenario tests 1–6 xanh; replay fingerprint deterministic; CI grep rule-leak; tsc/build/vitest; user (chủ dự án) công nhận level chấm cho chính mình là hợp lý.
- **Kill-switch metric**: sau 2 tuần — người dùng có context chạy assessment ≥1 lần và quay lại xem lại ≥2 lần? Không → calibration/threshold xem lại trước khi nhân bản nghề thứ 2.

## Phase 3 — Market Intelligence
- DB: migration 0015 — sources/observations/snapshots/members/fx + ingest jobs→observations (backfill một lần từ `jobs.budget_*` — chỉ INSERT theo raw_ref UNIQUE, idempotent; test ngay trên 62 job thật local).
- Cron: mở rộng ingest worker hiện có build snapshot theo lịch; admin build tay = ops endpoint (đã có pattern token), chưa cần UI.
- API: `GET /api/market/benchmarks` (tree occupation theo parent_id).
- **Nghiệm thu**: min-sample gate hoạt động (test 7); snapshot rebuild idempotent; provenance đầy đủ mọi observation; demo trên dữ liệu RemoteOK/Remotive thật.
- **Kill-switch metric**: có ít nhất 1 snapshot `usable` cho Software Engineer (US/global remote — nguồn jobs hiện có). VN employee salary được phép vẫn `insufficient`.
- Rủi ro: thiếu nguồn employee VN → trạng thái thiếu là ĐÚNG chủ ý, không fake.

## Phase 4 — Employee Compensation
- DB: migration 0016 — compensation_scenarios + deal_recommendations (chung cho Phase 5).
- Code: `src/lib/compensation/employee` + negotiation engine.
- UI: "Kịch bản lương" từ job đã match (flag `compensationEnabled`); so offer.
- **Nghiệm thu**: tests §A Employee + E2E luồng vàng; mọi output có assumptions + confidence; JD inject test (fencing) xanh.
- **Kill-switch metric**: ≥30% session có assessment tạo ≥1 scenario trong tuần đầu bật flag.

## Phase 5 — Freelancer Pricing
- Code: `src/lib/compensation/freelance`; UI "Báo giá dự án" theo context freelance; service maturity hiển thị cạnh skill level.
- **Nghiệm thu**: tests §A Freelance + scenario 3/7; packaging per-occupation config (SWE: retainer/package fit — kiểm chứng bằng config, không hardcode).
- **Kill-switch metric**: như Phase 4 với kind=freelance.

## Phase 6 — Integration
- Matching đọc assessment chính thức thay self-claim (nâng cấp Phase 1.5); roadmap gợi ý theo gap bậc; applications gắn offer comparison; export data user mở rộng scenarios/assessments; MCP expose read-only benchmark (scope mới — ADR riêng lúc đó).
- **Nghiệm thu**: scenario 8 với assessment thật; regression toàn bộ flow matching cũ trên dữ liệu thật.

## Phase 7 — Quality, Admin Console & Optimization
- **Admin rules/taxonomy UI dựng ở đây** (khi đã có ≥2 nghề + >1 rule version thật cần quản trị — đủ use case); fairness report + calibration loop; Playwright E2E đầy đủ; perf (EXPLAIN QUERY PLAN các query mới); monitoring (sync_runs-style log cho assessment + snapshot runs).

## Ma trận dependency

```
P−1 dọn WIP + deploy production
   └► P1 taxonomy/evidence (1 nghề)
        ├► P1.5 matching mỏng ──► (giá trị user sớm)
        └► P2 assessment (rules seed) ──► P4 employee ─┐
             └► P3 market ──────────► P5 freelance ────┴► P6 integration ──► P7 admin UI + quality
```

## Rollback chung
- Mỗi phase: flag OFF trả UI về hành vi cũ; bảng mới không bị bảng cũ FK ngược → để lại vô hại.
- Migration không revert (append-only theo quy ước repo) — mọi sửa chữa đi tiếp bằng migration mới.
- Kill-switch không phải xóa code: phase dừng vẫn để nguyên sau flag OFF, tái khởi động khi metric/product cho phép.
