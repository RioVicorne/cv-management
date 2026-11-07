-- ADR-181: phân loại jobs theo employment_type (freelance | full_time | contract | part_time)
-- và category (11 bucket: software, ai_data, design, marketing, sales, support, finance,
-- writing, ops_admin, product_pm, other).
-- Cả 2 cột là ADDITIVE: không có rollback (SQLite cũ không có DROP COLUMN) — bỏ cột
-- trong code là đủ để quay lại hành vi cũ. Index chỉ là DỰ PHÒNG: query tab dùng
-- WHERE employment_type IN (...) trên cột đầu nên mất lợi thế fetched_at DESC của
-- composite index; giữ lại cho filter category đơn lẻ và query admin.

ALTER TABLE jobs ADD COLUMN employment_type TEXT;
ALTER TABLE jobs ADD COLUMN category TEXT;

CREATE INDEX idx_jobs_employment ON jobs(employment_type, expired_at, fetched_at DESC);
CREATE INDEX idx_jobs_category ON jobs(category, expired_at, fetched_at DESC);

-- ─── Backfill employment_type ─────────────────────────────────────────────────
-- MỘT câu UPDATE duy nhất với CASE ưu tiên freelance > contract > full_time
-- (chốt ADR-181). idempotent: WHERE employment_type IS NULL.
-- LƯU Ý: SQL LIKE không có ranh giới từ nên có thể lệch nhẹ so với regex TS trong
-- src/ingest/category.ts (vd "Subcontractor" khớp %contractor% là đúng, nhưng
-- "Contracts Specialist" cũng KHÔNG khớp như regex) — chấp nhận (ADR-181).
-- Các LIKE "contract" phải CỤ THỂ ("contract role/position/basis/work", "contractor"),
-- không dùng %contract% trơn — "Contract Manager", "Contracts Specialist" là full-time.
UPDATE jobs
SET employment_type = CASE
  WHEN title LIKE '%freelance%' THEN 'freelance'
  WHEN title LIKE '%contractor%'
    OR title LIKE '%contract role%'
    OR title LIKE '%contract position%'
    OR title LIKE '%contract basis%'
    OR title LIKE '%contract work%'
    THEN 'contract'
  ELSE 'full_time'
END
WHERE employment_type IS NULL AND source IN ('remoteok', 'remotive');

-- Nguồn freelance thật (sàn gig) — toàn bộ là freelance
UPDATE jobs SET employment_type = 'freelance'
WHERE employment_type IS NULL AND source IN ('freelancer', 'vlance');

-- ─── Backfill category: remotive ──────────────────────────────────────────────
-- Remotive trả category trong API nhưng adapter cũ đã drop; slug còn sót lại
-- TRONG URL (https://remotive.com/remote-jobs/<slug>/...). Map đủ các slug
-- Remotive có thể có (slug list lấy từ SELECT DISTINCT trên DB local 11-07 +
-- danh mục chính thức của Remotive cho staging/prod).
UPDATE jobs
SET category = CASE
  WHEN url LIKE '%/remote-jobs/artificial-intelligence/%' THEN 'ai_data'
  WHEN url LIKE '%/remote-jobs/data/%'                    THEN 'ai_data'
  WHEN url LIKE '%/remote-jobs/software-development/%'    THEN 'software'
  WHEN url LIKE '%/remote-jobs/information-technology/%'  THEN 'software'
  WHEN url LIKE '%/remote-jobs/devops-sysadmin/%'         THEN 'software'
  WHEN url LIKE '%/remote-jobs/qa/%'                      THEN 'software'
  WHEN url LIKE '%/remote-jobs/design/%'                  THEN 'design'
  WHEN url LIKE '%/remote-jobs/marketing/%'               THEN 'marketing'
  WHEN url LIKE '%/remote-jobs/sales/%'                   THEN 'sales'
  WHEN url LIKE '%/remote-jobs/customer-service/%'        THEN 'support'
  WHEN url LIKE '%/remote-jobs/customer-support/%'        THEN 'support'
  WHEN url LIKE '%/remote-jobs/finance-legal/%'           THEN 'finance'
  WHEN url LIKE '%/remote-jobs/finance/%'                 THEN 'finance'
  WHEN url LIKE '%/remote-jobs/writing/%'                 THEN 'writing'
  WHEN url LIKE '%/remote-jobs/operations/%'              THEN 'ops_admin'
  WHEN url LIKE '%/remote-jobs/human-resources/%'         THEN 'ops_admin'
  WHEN url LIKE '%/remote-jobs/business/%'                THEN 'ops_admin'
  WHEN url LIKE '%/remote-jobs/product/%'                 THEN 'product_pm'
  WHEN url LIKE '%/remote-jobs/project-management/%'      THEN 'product_pm'
  ELSE NULL
  END
WHERE category IS NULL AND source = 'remotive';

-- ─── Backfill category: remoteok ──────────────────────────────────────────────
-- RemoteOK không có category; dùng tags đã lưu trong skills_json (JSON array,
-- LIKE '%"tag"%' khớp đúng phần tử). THỨ TỰ ƯU TIÊN khi 1 job nhiều tag
-- (chốt ADR-181 — bucket hẹp/đặc thù trước bucket rộng):
--   ai_data > software > design > marketing > sales > support > finance > writing > ops_admin > product_pm
UPDATE jobs
SET category = CASE
  WHEN skills_json LIKE '%"ai"%' OR skills_json LIKE '%"machine learning"%'
    OR skills_json LIKE '%"machine-learning"%' OR skills_json LIKE '%"ml"%'
    OR skills_json LIKE '%"data science"%' OR skills_json LIKE '%"data engineering"%'
    OR skills_json LIKE '%"data"%' THEN 'ai_data'
  WHEN skills_json LIKE '%"dev"%' OR skills_json LIKE '%"development"%'
    OR skills_json LIKE '%"developer"%' OR skills_json LIKE '%"backend"%'
    OR skills_json LIKE '%"frontend"%' OR skills_json LIKE '%"full-stack"%'
    OR skills_json LIKE '%"fullstack"%' OR skills_json LIKE '%"software"%'
    OR skills_json LIKE '%"engineering"%' OR skills_json LIKE '%"devops"%'
    OR skills_json LIKE '%"sysadmin"%' OR skills_json LIKE '%"sre"%'
    OR skills_json LIKE '%"qa"%' OR skills_json LIKE '%"mobile"%'
    OR skills_json LIKE '%"ios"%' OR skills_json LIKE '%"android"%' THEN 'software'
  WHEN skills_json LIKE '%"design"%' OR skills_json LIKE '%"designer"%'
    OR skills_json LIKE '%"ui"%' OR skills_json LIKE '%"ux"%'
    OR skills_json LIKE '%"graphic design"%' OR skills_json LIKE '%"creative"%' THEN 'design'
  WHEN skills_json LIKE '%"marketing"%' OR skills_json LIKE '%"seo"%'
    OR skills_json LIKE '%"growth"%' OR skills_json LIKE '%"social media"%' THEN 'marketing'
  WHEN skills_json LIKE '%"sales"%' OR skills_json LIKE '%"business development"%'
    OR skills_json LIKE '%"account executive"%' OR skills_json LIKE '%"partnerships"%' THEN 'sales'
  WHEN skills_json LIKE '%"customer support"%' OR skills_json LIKE '%"customer service"%'
    OR skills_json LIKE '%"support"%' OR skills_json LIKE '%"customer success"%' THEN 'support'
  WHEN skills_json LIKE '%"finance"%' OR skills_json LIKE '%"accounting"%'
    OR skills_json LIKE '%"bookkeeping"%' OR skills_json LIKE '%"payroll"%' THEN 'finance'
  WHEN skills_json LIKE '%"writing"%' OR skills_json LIKE '%"writer"%'
    OR skills_json LIKE '%"content"%' OR skills_json LIKE '%"copywriting"%' THEN 'writing'
  WHEN skills_json LIKE '%"ops"%' OR skills_json LIKE '%"operations"%'
    OR skills_json LIKE '%"hr"%' OR skills_json LIKE '%"recruiting"%'
    OR skills_json LIKE '%"admin"%' OR skills_json LIKE '%"legal"%' THEN 'ops_admin'
  WHEN skills_json LIKE '%"product"%' OR skills_json LIKE '%"product manager"%'
    OR skills_json LIKE '%"product management"%' OR skills_json LIKE '%"project manager"%'
    OR skills_json LIKE '%"project management"%' THEN 'product_pm'
  ELSE NULL
  END
WHERE category IS NULL AND source = 'remoteok';

-- Chốt: mọi tin còn sót (không khớp slug/tag nào) về 'other' — sau migration
-- KHÔNG còn tin remoteok/remotive nào category NULL. Verify prod sau này:
--   SELECT COUNT(*) FROM jobs WHERE category IS NULL AND source IN ('remoteok','remotive'); -- kỳ vọng 0
UPDATE jobs SET category = 'other'
WHERE category IS NULL AND source IN ('remotive', 'remoteok');
