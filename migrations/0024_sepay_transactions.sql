-- Migration 0024: Bảng sepay_transactions — sổ giao dịch NGÂN HÀNG đầy đủ
-- (ADR-199, mở rộng ADR-198 theo yêu cầu owner 08-11: "lưu lại toàn bộ transaction
-- về"). Thay bảng sepay_events (chỉ chứa payload JSON thô): mọi giao dịch SePay
-- webhook gửi về — tiền VÀO lẫn tiền RA, kể cả giao dịch không khớp đơn nào —
-- đều được bung vào cột có cấu trúc để tra/xuất/đối soát; payload gốc vẫn giữ
-- nguyên ở payload_json. PK txn_id (payload.id) đồng thời là lớp dedup webhook
-- retry của SePay (giữ nguyên ngữ nghĩa sepay_events cũ).
-- sepay_events chưa từng áp dụng ngoài local (0023 chưa migrate staging/prod)
-- và dữ liệu local đã dọn — DROP thẳng, không cần chuyển dữ liệu.

DROP TABLE IF EXISTS sepay_events;

CREATE TABLE sepay_transactions (
  txn_id TEXT PRIMARY KEY,            -- = payload.id từ SePay
  gateway TEXT,                       -- tên ngân hàng ("BIDV"…)
  account_number TEXT,                -- tài khoản nhận/chuyển
  sub_account TEXT,                   -- VA nếu có
  transfer_type TEXT NOT NULL,        -- 'in' | 'out' (không CHECK cứng — phòng SePay thêm loại)
  amount_vnd INTEGER NOT NULL,
  code TEXT,                          -- mã thanh toán trích từ nội dung (VNH…), null nếu không có
  content TEXT,                       -- nội dung chuyển khoản gốc
  description TEXT,                   -- mô tả ngân hàng (thường là tên người chuyển)
  reference_code TEXT,                -- mã tham chiếu giao dịch ngân hàng
  transaction_date TEXT,              -- thời điểm giao dịch theo ngân hàng ("YYYY-MM-DD HH:MM:SS")
  accumulated_vnd INTEGER,            -- số dư lũy kế sau giao dịch
  matched_order_id TEXT,              -- đơn orders khớp (null = chưa khớp đơn nào)
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  payload_json TEXT NOT NULL          -- nguyên văn payload webhook để đối chiếu/audit
);

CREATE INDEX idx_sepay_txns_received ON sepay_transactions(received_at);
CREATE INDEX idx_sepay_txns_type ON sepay_transactions(transfer_type, received_at);
CREATE INDEX idx_sepay_txns_code ON sepay_transactions(code);
