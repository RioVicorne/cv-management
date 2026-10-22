-- ADR-040: metadata profile công khai của provider OAuth (login/html_url/blog/location
-- của GitHub) lưu dạng JSON để prefill onboarding. NULL với provider không có dữ liệu
-- hữu ích (Google chỉ cung cấp email/name/picture đã có cột riêng).
ALTER TABLE auth_identities ADD COLUMN profile_json TEXT;
