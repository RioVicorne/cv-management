-- Migration 0003: cờ onboarding cho user (ADR-015).
-- User mới tạo tài khoản phải điền form /onboarding (tạo profile thủ công)
-- trước khi vào các trang riêng tư; onboarded = 0 nghĩa là chưa điền.
-- Backfill user cũ = 1 để họ không bị hỏi onboarding sau khi deploy.
ALTER TABLE users ADD COLUMN onboarded INTEGER NOT NULL DEFAULT 0;
UPDATE users SET onboarded = 1;
