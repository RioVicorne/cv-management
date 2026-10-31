-- Migration 0015: Phase 1.5 level-aware matching (ADR-148).
-- matches.details_json lưu kết quả level_compat + skill_level_gaps do LLM trả
-- trong CÙNG call match (không tăng số call — constraint #3). ADD COLUMN cuối
-- bảng, default '{}' — match cũ/tính năng tắt render như cũ (rollback sạch).

ALTER TABLE matches ADD COLUMN details_json TEXT NOT NULL DEFAULT '{}';
