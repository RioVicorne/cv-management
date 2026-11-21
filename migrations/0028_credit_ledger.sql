-- Migration 0028: credit_transactions — sổ cái credit append-only (ADR-299,
-- hiện thực data contract của ADR-243; "credit kind match/ticket" trong
-- contract cũ không còn sau ADR-285 — thay bằng cột task). Mọi biến thiên
-- users.match_credits kèm 1 dòng ledger: topup SePay (markPaid), duyệt tay
-- (manualConfirm), grant 20 khi signup, tiêu AI (usage), hoàn AI
-- (usage_refund), hoàn đơn (refund), admin adjustment. usage_refund trỏ
-- debit gốc qua related_tx_id (ADR-243: liên kết refund với debit gốc).
--
-- Backfill: 1 dòng 'backfill' cho số dư hiện có của mỗi user (delta 0 không
-- hợp CHECK → bỏ qua user số dư 0) để bất biến SUM(delta) = balance khớp từ
-- đúng thời điểm chạy migration — lịch sử TRƯỚC đó không dựng lại được
-- (ADR-243 đã audit).
--
-- Kèm theo: orders.status thêm 'refunded' (admin hoàn tiền sau khi đã cộng
-- credit — rebuild CHECK theo pattern 0023/0025), admin_audit_logs thêm
-- action 'order_refund'.

CREATE TABLE credit_transactions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  delta INTEGER NOT NULL CHECK (delta <> 0), -- cộng luôn dương, trừ luôn âm
  reason TEXT NOT NULL CHECK (reason IN ('backfill','grant_signup','topup','topup_manual','usage','usage_refund','refund','admin_adjustment')),
  task TEXT,                              -- tính năng AI với usage/usage_refund: match/tailor/roadmap/plan/coach/rescore
  reference_type TEXT CHECK (reference_type IN ('order','admin') OR reference_type IS NULL),
  reference_id TEXT,                      -- orders.id khi reference_type = 'order'
  related_tx_id TEXT,                     -- usage_refund → id dòng debit gốc
  balance_after INTEGER NOT NULL,         -- users.match_credits ngay sau biến thiên
  meta_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_credit_tx_user_time ON credit_transactions(user_id, created_at);
CREATE INDEX idx_credit_tx_ref ON credit_transactions(reference_type, reference_id);
CREATE INDEX idx_credit_tx_related ON credit_transactions(related_tx_id);

INSERT INTO credit_transactions (id, user_id, delta, reason, balance_after)
SELECT lower(hex(randomblob(16))), id, match_credits, 'backfill', match_credits
FROM users WHERE match_credits <> 0;

-- orders: thêm 'refunded' — hoàn tiền ngược dòng sau khi đơn đã paid (ADR-299).
-- Rebuild giữ nguyên dữ liệu + chỉ mục (pattern 0023).
CREATE TABLE orders_new (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,          -- mã memo in trong nội dung chuyển khoản
  user_id TEXT NOT NULL,
  pack_id TEXT NOT NULL,
  credits INTEGER NOT NULL,           -- số credit cộng khi thanh toán (ADR-285)
  amount_vnd INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','paid','mismatch','cancelled','expired','refunded')),
  sepay_txn_id TEXT UNIQUE,           -- id giao dịch bank từ webhook (dedup chéo)
  paid_amount_vnd INTEGER,
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL DEFAULT (datetime('now', '+24 hours')),
  meta_json TEXT                      -- snapshot payload webhook / ghi chú admin
);

INSERT INTO orders_new SELECT id, code, user_id, pack_id, credits, amount_vnd, status, sepay_txn_id, paid_amount_vnd, paid_at, created_at, expires_at, meta_json FROM orders;
DROP TABLE orders;
ALTER TABLE orders_new RENAME TO orders;
CREATE INDEX idx_orders_user ON orders(user_id, created_at);
CREATE INDEX idx_orders_status ON orders(status, created_at);

-- admin_audit_logs: thêm 'order_refund' (pattern 0025).
CREATE TABLE admin_audit_logs_new (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('user_lock','user_unlock','user_revoke_sessions','admin_login','order_confirm','order_refund','job_repair')),
  target_user_id TEXT,
  result TEXT NOT NULL CHECK (result IN ('ok','error')),
  reason TEXT,
  meta_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO admin_audit_logs_new SELECT id, actor, action, target_user_id, result, reason, meta_json, created_at FROM admin_audit_logs;
DROP TABLE admin_audit_logs;
ALTER TABLE admin_audit_logs_new RENAME TO admin_audit_logs;
CREATE INDEX idx_admin_audit_time ON admin_audit_logs(created_at);
CREATE INDEX idx_admin_audit_target ON admin_audit_logs(target_user_id, created_at);
