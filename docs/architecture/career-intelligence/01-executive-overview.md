# 01 — Executive Architecture Overview (Deliverable 1)

## 1. Tuyên bố vấn đề

VIECNHANHAI hôm nay làm tốt việc: **thu thập giấy tờ nghề nghiệp (ví ADR-041/056) → đối chiếu JD bằng LLM (matches 0–100) → roadmap lấp gap → tailor CV**. Cái hệ thống chưa trả lời được là 3 câu hỏi giá trị cao nhất của người dùng:

1. *Tôi đang ở trình độ nào?* (Career Level — không phải tự khai "Senior" trên headline)
2. *Tôi đáng giá bao nhiêu?* (Compensation — lương employment hoặc giá dịch vụ freelance)
3. *Tôi thương lượng thế nào?* (Deal support — khoảng mục tiêu, luận cứ, so offer)

Bộ kiến trúc này thêm **Career Intelligence & Compensation Engine** như một lớp domain mới nằm trên cùng nền tảng hiện hữu (Astro SSR + Cloudflare Workers + D1 + R2), không viết lại bất cứ thứ gì đang chạy.

## 2. Kiến trúc đề xuất — 1 hình

```mermaid
C4Context
title VIECNHANHAI sau khi bổ sung Career Intelligence & Compensation (tương lai)
Person(candidate, "Ứng viên / Freelancer")
System(career, "VIECNHANHAI", "Hồ sơ nghề nghiệp · Đối chiếu · Định giá")

System_Ext(jobboards, "Nguồn việc làm (RemoteOK, Remotive, Freelancer, vLance)")
System_Ext(llm, "LLM providers (bulk/premium tier)")
System_Ext(refTaxonomy, "Taxonomy tham chiếu (ESCO / O*NET — mapping, không sao chép y nguyên)")
System_Ext(mktSources, "Nguồn market data (API đối tác, job postings, user-contributed)")
System_Ext(aiClients, "MCP clients (Claude/ChatGPT — quyền ≤ UI, ADR-064/089)")

Rel(candidate, career, "Quản lý ví, xem level, tạo kịch bản lương/báo giá")
Rel(career, jobboards, "Ingest jobs (cron 6h — có sẵn)")
Rel(career, llm, "Extract / match / roadmap / tailoring (có sẵn) + classify evidence (mới)")
Rel(career, refTaxonomy, "Mapping occupation/skill khi seed catalog")
Rel(career, mktSources, "Thu thập benchmark có provenance")
Rel(aiClients, career, "Đọc ví / chạy match / thêm mục ví (giữ nguyên)")
```

## 3. Bảy quyết định kiến trúc quan trọng (mỗi cái có ADR đầy đủ ở file 12)

| # | Quyết định | Vì sao không chọn phương án kia |
|---|---|---|
| 1 | **Modular monolith** — 7 bounded contexts là module trong `src/lib/`, chung một Worker + D1 | Microservices đẩy chi phí vận hành (n worker, n pipeline deploy) cho sản phẩm chưa có tải lớn; D1/Workers đủ cho giai đoạn này (xem ADR-134) |
| 2 | **Taxonomy nội bộ 1 bảng tự tham chiếu** (`occupations` với `parent_id` + `kind`; industry→family→occupation→specialization) + mapping tham chiếu ESCO khi seed | 4 bảng phân cấp tách riêng (nhiều migration, import đệ quy phiền) hay dùng thẳng ESCO/O*NET làm cấu trúc duy nhất (không mở được nghề đặc thù VN) — cả hai đều bị loại (ADR-135 rev 2) |
| 3 | **Career Level = kết quả đánh giá có phiên bản**, không phải trường user khai báo; input là 7 dimension (A–G), số năm chỉ là 1 tín hiệu phụ của confidence | Đánh giá theo năm kinh nghiệm là sai lệch đã được master task cấm và là fairness risk số 1 (ADR-138) |
| 4 | **Evidence layer tái dùng documents + audit_logs (ADR-056)**, thêm `evidence_links` + `verification_records`; AI extraction mãi mãi ≠ verified | Xây evidence mới từ đầu sẽ phá vỡ Documents API + MCP đã ship; còn tin "CV đã tải lên" là verified thì mọi level đều bịa (ADR-137) |
| 5 | **Market data tách 3 tầng**: sources (provenance) → observations (thô, chuẩn hóa đơn vị) → snapshots (aggregate có min-sample gate). Thiếu mẫu → `insufficient_market_data`, không sinh P25/50/75 | Trộn data không đồng nhất = benchmark giả; đây là yêu cầu mục 15 (ADR-140) |
| 6 | **Compensation = 2 engine (Employee / Freelancer) dùng chung assessment + market**, mỗi scenario lưu input + output + snapshot + calculator_version → tái tạo được | Một công thức chung cho hai mô hình định giá (lương vs giá dịch vụ) là sai bản chất nghiệp vụ (ADR-142/143) |
| 7 | **Assessment chạy sync trong request + staleness flag + cron dọn**, idempotent theo (profile, occupation, rule_version); không queue | Cloudflare Queues là chi phí hạ tầng mới cho bài toán có thể xử lý bằng "đánh dấu stale → tính lại khi đọc" (ADR-134 §jobs) |
| 8 | **"Thin slice" trước engine đầy đủ**: Phase 1.5 đưa occupation context + skill levels vào matching prompt ngay (không cần assessment engine); mỗi phase có kill-switch metric — dưới ngưỡng thì không build phase sau | Xây engine đầy đủ rồi mới tích hợp = giá trị user trễ nhất phía chăm chú nhất (ADR-148) |

## 4. Container diagram (hiện tại + mới)

```mermaid
C4Container
title Container — phần [MỚI] nằm trong Worker app hiện tại

Person(user, "Ứng viên / Freelancer")
Person(admin, "Vận hành (console /admin)")

System_Boundary(cf, "Cloudflare") {
  Container(webApp, "App Worker (Astro SSR)", "Astro 5 + React islands", "UI hiện tại: ví, đối chiếu, board ứng tuyển, admin")
  Container(ingestWorker, "Ingest cron worker", "wrangler.ingest", "Cào jobs 6h — CÓ SẮN")
  Container(mcpWorker, "MCP worker", "wrangler.mcp", "AI connector — CÓ SẮN")
  ContainerDb(d1, "D1", "SQLite", "26 bảng hiện có + [MỚI] ~14 bảng của 5 module")
  ContainerDb(r2, "R2", "Object storage", "File CV/giấy tờ — CÓ SẮN")
}

Rel(user, webApp, "HTTPS")
Rel(admin, webApp, "HTTPS + cvm_admin")
Rel(webApp, d1, "service layer src/lib")
Rel(webApp, r2, "signed keys")
Rel(ingestWorker, d1, "upsert jobs + [MỚI] market observations")
Rel(mcpWorker, d1, "PAT/OAuth scopes — không đổi")
```

**Trong App Worker, lớp domain mới** (cùng process, ranh giới bằng module + schema):

```
src/lib/
  careers/          [MỚI] Module 2 — Occupation & Career Taxonomy (catalog + search + mapping)
  evidence/         [MỚI] Module 3 — Evidence links, verification, confidence
  assessment/       [MỚI] Module 4 — Runs, calculators, rule versions, staleness
  market/           [MỚI] Module 5 — Sources, observations, snapshots, fx
  compensation/     [MỚI] Module 6 — Employee + Freelancer scenarios, negotiation
  (giữ nguyên) wallet.ts, matches.ts, roadmaps.ts, tailored.ts, profiles.ts, documents.ts,
                  matching/, llm/, applications.ts, mcp/, auth/
```

## 5. Nguyên tắc tích hợp với hệ hiện có (không phá)

- **Ví (wallet_items) là nguồn dữ liệu GỐC duy nhất của người dùng** — assessment chỉ *đọc* ví và ghi kết quả sang bảng riêng; không bao giờ sửa `data_json` vì lý do chấm điểm.
- **Active profile (profiles.structured_json) vẫn là bản chiếu write-through** cho matching/tailoring cũ — Career Level không chen vào đường này; matching chỉ *thêm* tín hiệu (xem 06 §8).
- **Feature flags (ADR-053)**: thêm `careerIntelEnabled` (chỉnh lượt), `marketEnabled`, `compensationEnabled` theo từng phase — tái dùng cơ chế `src/lib/flags.ts` sẵn có.
- **Lỗi API**: 100% qua `apiError` envelope + `assertSameOrigin` (ADR-037); admin API qua cookie `cvm_admin` (ADR-047); MCP không thêm scope mới trong phạm vi này.

## 6. Điều gì KHÔNG đổi

Auth/sessions/passkey, Documents API + R2 layout, MCP server + OAuth, ingest adapters, tailored CV pipeline, board ứng tuyển (ADR-080+), mọi route hiện có. Toàn bộ thay đổi DB là **migrations append-only mới (0013+)**, không ALTER bảng hiện có trừ các cột thêm-vào-cuối (ADD COLUMN) được liệt kê tường minh ở file 04.
