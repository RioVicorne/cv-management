-- Migration 0002: profile active cho user (FDD 1.4 — chọn profile dùng cho matching)
ALTER TABLE users ADD COLUMN active_profile_id TEXT REFERENCES profiles(id) ON DELETE SET NULL;
