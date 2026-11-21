-- ADR-293: bỏ mật khẩu người dùng — xác thực email hoàn toàn bằng mã OTP (passwordless).
-- DROP cột password_hash (thêm ở migration 0004) thay vì để hash chết trong DB:
-- hygiene dữ liệu cá nhân (PDPL tối thiểu hoá), chống dùng lại về sau. Cột không
-- có index/constraint nên ALTER TABLE DROP COLUMN chạy trực tiếp được trên D1.
-- LƯU Ý: destructive + không đảo ngược — rollback code sau migration này thì
-- người dùng không còn cách đăng nhập mật khẩu (OTP vẫn hoạt động bình thường).
ALTER TABLE users DROP COLUMN password_hash;
