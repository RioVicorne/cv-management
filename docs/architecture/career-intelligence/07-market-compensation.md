# 07 — Market Intelligence & Compensation Methodology (Deliverable 9)

## 1. Market Intelligence

### 1.1 Chiến lược nguồn (provenance-first)

| Nguồn | Legality/provenance | Tier chất lượng | Ghi chú |
|---|---|---|---|
| `jobs.budget_*` của 4 adapter hiện có (RemoteOK/Remotive/Freelancer/vLance) | API công khai, đã chạy | trung — là *giá niêm yết*, không phải giá成交 | Bắt đầu từ đây — observation `work_arrangement=freelance/contract`, basis unknown |
| API đối tác / dataset có license (Phase 3 mua/đối tác) | theo hợp đồng | cao | Open question: đối tác VN (TopCV/ITviec không có API công khai salary) — danh sách ứng viên ở 13 |
| User-contributed (consent, ẩn danh vào aggregate) | consent bắt buộc | trung-thấp | Chỉ vào snapshot khi đủ min_sample + outlier filter |
| System estimate | — | **KHÔNG dùng làm benchmark** | Chỉ cost-based estimate phía freelance, dán nhãn rõ |

Bất biến: observation luôn giữ `raw_json` + `source_id`; snapshot ghi `method_version`; KHÔNG bao giờ trộn không provenance.

### 1.2 Chuẩn hóa & thống kê

- Chuẩn hóa trước khi so: `period` (hourly/daily/monthly/annual/project), `basis` (gross/net/unknown — không trộn), currency qua `fx_rates` **ngày-of-observation** (không dùng tỷ giá cố định); lương VN hay gross/tháng, US hay annual — `conventions` lưu theo country trong rule config.
- Level của observation: suy từ title (`inferred_level_code`) bằng rule versioned — "Senior", "Lead", "Fresher"…; không suy được → NULL, không ép vào bucket.
- Aggregate: P25/50/75 + median + sample_size; outlier IQR ×1.5 (config); **chỉ phát hành khi sample_size ≥ min_sample (mặc định đề xuất 15 — config, không hardcode)** và recency ≤ cửa sổ (12 tháng — config).
- `readiness`: `usable` / `insufficient` / `stale`. Response luôn kèm data_date + confidence của snapshot.

## 2. Employee Compensation Engine

### 2.1 Input (zod `employeeScenarioInput`)
`jobId? | jdText?` (một trong hai bắt buộc), `occupationId?` (override), `countryCode`, `region?`, `workArrangement`, `currency`, `basisPref gross|net`, `targetSalary?`, `minAcceptable?` (chỉ user cung cấp — hệ thống không suy), `currentOffer?` (amount+structure), `benefitsExpectations?`.

### 2.2 Pipeline (rules + lookup; LLM chỉ ở bước 1)
1. JD normalize (LLM bulk — occupation/level/skills, fabrication-checked; cache theo jd hash).
2. Đọc assessment run hiện hành (occupation đó) — stale thì response kèm `needs_reassessment`, tính `provisional`.
3. Snapshot lookup: (occupation, level or inferred, country, region?, period) — map level-of-user vs level-of-JD (chọn snapshot theo level của VỊ TRÍ, điều chỉnh bằng khoảng cách level của user: user dưới level JD → co biên về P25-P50…).
4. Basis/period/currency normalization theo preference + convention.
5. Điều chỉnh có bằng chứng (evidence-backed adjustments, mỗi cái ghi trong assumptions): specialization khan hiếm (cần market data hỗ trợ), chứng chỉ bắt buộc ngành (yếu tố JD match), scope vượt chuẩn (dimension scope_resp đạt band cao hơn).
6. Range = [P25·adjLow, P75·adjHigh]; target = P50 có điều chỉnh; opening ask = target·(1+ask buffer config) — tất cả nhãn `calibration: initial-heuristic`.

### 2.3 Output (`employeeRecommendationDto` — 08 §4)
range, target, openingAsk, negotiationRange, userMin (echo), offerComparison (nếu có), totalCompEstimate (components liệt kê), benchmarkConfidence + dataDate + sampleSize, assumptions[], reasons[] (mã nhóm yếu tố + mô tả khái quат), negotiation plan (luận cứ theo evidence của user, phương án thay thế: bonus/lương tháng 13/flex — không cam kết).

### 2.4 Cấm
Không sinh "mức lương chính xác tuyệt đối"; không đảm bảo chấp nhận; KHÔNG dùng level như điều kiện "được phép nhận bao nhiêu"; không suy min-acceptable từ thu nhập/tài sản user.

## 3. Freelancer Pricing Engine

### 3.1 Input (zod `freelanceScenarioInput`)
serviceOccupationId, specializationId?, clientContext?, scopeText, deliverables[], complexityHints, estimatedHours, timeline, revisionsCount, usageRights, maintenance?, currency, region, platformFeePct, taxAndExpenses?, desiredMargin? | targetRate?.

### 3.2 Ba lớp độc lập — trả từng phần, không fake hợp nhất

**A. Cost-based (deterministic — luôn tính được khi có hours + target rate)**
```
base_rate  = targetRate? || ước từ skill level + service maturity (band)  — ghi rõ nguồn
direct     = hours × base_rate
overhead   = (platform_fee + tax + costs) cho phép tính
risk       = riskBuffer% (scope risk từ revisions/timeline/ambiguity — bảng config)
price_cost = (direct + overhead) × (1+risk) × (1+margin)
```
→ Dán nhãn `cost_based_estimate` — **không** phải market benchmark.

**B. Market-based** — chỉ khi snapshot freelance usable: so sánh cùng occupation×scope-class×region; hiệu chỉnh theo độ tin cậy (confidence thấp → thắt range về P40–P60).

**C. Value-based — chỉ là checklist modifier có điều kiện evidence**
Các nhân tố (business impact, scarcity, criticality, project risk) mỗi nhân tố yêu cầu user CHỌN + GẮN evidence (project outcome, demand data). Không đủ evidence → nhân tố = 0 (không cộng). Buffer tối đa theo config; explain từng nhân tố trong assumptions.

**Hợp nhất**: đề xuất = khoảng giao của A và B (nếu B có) ∪ nhãn từng phần; nếu A∩B rỗng → báo "scope/market lệch nhau" kèm lý do (đó là tín hiệu đàm phán, không phải lỗi).

### 3.3 Output (`freelanceQuoteDto`)
estimatedPriceRange, suggestedQuote, minPrice (= cost floor — dưới đây là âm lợi nhuận), targetPrice, hourlyEquivalent, dailyEquivalent, packages? (Basic/Standard/Premium chỉ khi `occupation.packaging_fit = true` — per-occupation config, không ép), paymentMilestones[] (gợi ý % theo deliverable), scopeRisk + các điều khoản thương lượng (số vòng sửa, phí phát sinh, nghiệm thu, bàn giao, usage rights), pricingConfidence, assumptions[], marketComparison? (nếu có).

### 3.4 Cấm
Không giảm giá chỉ vì level thấp (level ảnh hưởng base_rate qua cost-based một cách minh bạch, không phải "đặt"), không value-based khi thiếu evidence, không bịa benchmark khi thiếu dữ liệu.

## 4. Negotiation Recommendation Engine (chung)

Sinh từ: (a) evidence của user hỗ trợ yếu tố nào (skill gap nhỏ với JD, chứng chỉ, kết quả dự án), (b) khoảng range + confidence, (c) input đàm phán của user. Output là **danh sách luận cứ + phương án** (không phải kịch bản đối thoại) — mỗi luận cứ trỏ về evidence_id để user kiểm chứng được nguồn gốc. Template theo ngôn ngữ trung tính, không hứa kết quả.
