# Career Intelligence & Compensation Engine — Bộ tài liệu kiến trúc (PROPOSED · rev 2)

> **Trạng thái: ĐỀ XUẤT — chờ phê duyệt.** Chưa có dòng code/migration nào được triển khai từ bộ này.
> Ngày lập: 2026-10-31 · **Rev 2 cùng ngày** (sau review "gợi ý từ người hiểu codebase"): taxonomy gộp 1 bảng tự tham chiếu, seed 1 nghề + dogfood, hoãn Admin rules UI về Phase 7, thêm Phase −1 (dọn WIP + deploy production) và Phase 1.5 (level-aware matching thin slice), kill-switch metric mỗi phase, ràng buộc UI theo design system hiện hành (skills design-system + ui-ux-pro-max).
> Repo ở thời điểm khảo sát: main @ 6f6a787, ADR hiện hành tới **ADR-133**, migrations tới **0012**. ADR đề xuất: **134 → 148**.

## Cách đọc

| File | Deliverable (theo master task) | Nội dung chính |
|---|---|---|
| [01-executive-overview.md](01-executive-overview.md) | D1 | Tổng quan hệ thống, quyết định kiến trúc then chốt, C4 Context + Container |
| [02-current-audit.md](02-current-audit.md) | D2 | Audit codebase thật (schema D1, service layer, matching, LLM) + trả lời 10 câu hỏi mục 7: giữ lại / chuẩn hóa / bổ sung / không đụng |
| [03-domain-model.md](03-domain-model.md) | D3 | Bounded contexts, entities, value objects, aggregates, domain events |
| [04-data-model.md](04-data-model.md) | D5 | ERD tổng thể + 5 ERD chi tiết (Assessment, Evidence, Benchmark, Compensation, Taxonomy) trên D1 |
| [05-flows.md](05-flows.md) | D6 | Sequence diagrams Flow A–F |
| [06-assessment-methodology.md](06-assessment-methodology.md) | D8 | Skill Proficiency, Competency Framework, Career Level, Confidence, Service Maturity, versioning |
| [07-market-compensation.md](07-market-compensation.md) | D9 | Market Intelligence, Employee Compensation Engine, Freelancer Pricing Engine, Negotiation |
| [08-api-architecture.md](08-api-architecture.md) | D7 + XXVI | API contracts, DTO rules, permission matrix, error codes |
| [09-security-fairness.md](09-security-fairness.md) | D10 | Threat model, phân quyền, bảo vệ rules nội bộ, fairness risks |
| [10-testing-strategy.md](10-testing-strategy.md) | D11 | Unit / integration / domain scenarios 1–8 / fairness / security |
| [11-roadmap.md](11-roadmap.md) | D12 | Phase 0–7: dependency, DB/API changes, nghiệm thu, rủi ro, rollback |
| [12-adrs-proposed.md](12-adrs-proposed.md) | D13 | ADR-134 → ADR-147 đề xuất (merge vào `docs/decisions.md` khi được duyệt) |
| [13-assumptions.md](13-assumptions.md) | — | Giả định, vấn đề mở, và bảng đáp 26 câu hỏi nghiệm thu (mục 32 master task) |

## Quy tắc bất biến rút từ master task (áp cho mọi file)

1. Ba khái niệm **Skill Proficiency / Career Level / Compensation Level** không bao giờ gộp thành một con số.
2. **Không hardcode** nghề nghiệp, cấp độ, trọng số trong UI hay code rải rác — mọi cấu hình là dữ liệu có phiên bản trong DB.
3. **Tách dữ liệu gốc (user-provided) vs suy luận (assessment/market)** — không bao giờ ghi đè lẫn nhau.
4. **Không đủ dữ liệu → trả trạng thái thiếu** (`Insufficient Evidence` / `Insufficient Market Data`), không bịa giá trị.
5. Người dùng có thể **vừa ứng viên vừa freelancer** — không có `user_type` loại trừ; tách Identity / Profile / Occupation Context / Compensation Context.
6. AI chỉ **đề xuất và trích xuất**; kết quả chính thức do rules engine có phiên bản quyết định, output AI qua zod + fabrication checks (theo pattern ADR-005/048 hiện có).
7. Kiến trúc: **modular monolith** trên Workers + D1 hiện tại; không microservices, không hạ tầng mới khi service layer đủ.
