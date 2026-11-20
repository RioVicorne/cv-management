-- 0026: Bỏ vé việc — MỘT pool "credit" cho mọi tính năng AI/LLM (ADR-285,
-- supersedes ADR-197/272). users.match_credits giữ tên cột lịch sử nhưng từ
-- nay là số dư credit chung: quét việc + mỗi lần sinh mới (coach/plan/
-- roadmap/tailor/rescore) đều trừ 1 credit.
--   1. Cộng dồn số dư vé việc cũ vào credit (user đã tặng 3 + có thể đã mua
--      gói — không mất tiền của ai);
--   2. Xoá cột followup_credits (không còn code nào đọc — ADR-285);
--   3. Xoá bảng followup_tickets (vé 30 ngày + counter gen hết tác dụng).
UPDATE users SET match_credits = match_credits + followup_credits;

ALTER TABLE users DROP COLUMN followup_credits;

DROP TABLE IF EXISTS followup_tickets;
