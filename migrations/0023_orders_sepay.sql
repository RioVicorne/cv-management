-- Migration 0023: Đơn mua gói việc + đối soát SePay (ADR-198, pricing.md P1 §3).
-- Luồng: POST /api/orders tạo đơn pending kèm mã memo 8 ký tự 1-lần-dùng
-- ('VNH' + 5 ký tự không mơ hồ, ví dụ VNH7K2QF) + số tiền gói; user chuyển khoản
-- đúng số tiền + nội dung chứa mã (QR VietQR nhúng sẵn cả hai); SePay POST
-- webhook /api/webhooks/sepay → đối soát 3 điều kiện: đơn pending + đúng số
-- tiền + bank txn id chưa xử lý (dedup qua PK sepay_events) → 1 D1 batch:
-- mark paid + cộng users.followup_credits (ADR-197). Đơn hết 24h → 'expired'
-- (lazy, chỉ hiển thị — tiền về muộn vẫn thuộc quyền admin duyệt tay).
-- sepay_events giữ MỌI webhook nhận được (payload thô) — giao dịch không khớp
-- đơn nào vẫn nhìn thấy ở /admin/payments để đối soát tay.

CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,          -- mã memo in trong nội dung chuyển khoản
  user_id TEXT NOT NULL,
  pack_id TEXT NOT NULL,
  credits INTEGER NOT NULL,           -- số việc cộng khi thanh toán (ADR-197)
  amount_vnd INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','paid','mismatch','cancelled','expired')),
  sepay_txn_id TEXT UNIQUE,           -- id giao dịch bank từ webhook (dedup chéo)
  paid_amount_vnd INTEGER,
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL DEFAULT (datetime('now', '+24 hours')),
  meta_json TEXT                      -- snapshot payload webhook / ghi chú admin
);

CREATE INDEX idx_orders_user ON orders(user_id, created_at);
CREATE INDEX idx_orders_status ON orders(status, created_at);

CREATE TABLE sepay_events (
  txn_id TEXT PRIMARY KEY,            -- = payload.id — chặn xử lý trùng webhook
  payload_json TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  matched_order_id TEXT               -- đơn khớp (null = chưa khớp đơn nào)
);

-- Mở rộng CHECK action của admin_audit_logs (SQLite không sửa được CHECK):
-- thêm 'order_confirm' cho API duyệt tay đơn (api/admin/orders/:id/confirm).
-- Rebuild giữ nguyên dữ liệu + chỉ mục cũ.
CREATE TABLE admin_audit_logs_new (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('user_lock','user_unlock','user_revoke_sessions','admin_login','order_confirm')),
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
