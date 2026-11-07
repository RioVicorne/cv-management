-- Migration 0021: match credits theo account (ADR-189).
-- Mỗi tài khoản 20 lượt dùng AI "tìm thêm việc" sau lượt chạy ĐẦU TIÊN miễn phí
-- (auto-run ngay sau onboarding — user mới vào app phải thấy job liền, ADR-188).
-- DEFAULT 20 áp dụng luôn cho mọi user hiện có (cột NOT NULL, không cần backfill).

ALTER TABLE users ADD COLUMN match_credits INTEGER NOT NULL DEFAULT 20;
