-- ADR-041: Ví hồ sơ — mỗi loại "giấy tờ" (thông tin cơ bản, kinh nghiệm, học vấn,
-- chứng chỉ, kỹ năng, ngoại ngữ, dự án) là một mục wallet_items của user. Active
-- profile (profiles.structured_json + raw_text) trở thành bản chiếu write-through
-- sinh từ ví để matching/roadmap/tailoring không phải đổi. Backfill: tách dữ liệu
-- từ structured_json của active profile hiện có thành các mục ví.

CREATE TABLE wallet_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('basic_info','experience','education','certification','skill','language','project')),
  data_json TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_wallet_items_user ON wallet_items(user_id, kind);

-- basic_info là mục đơn (1 row/user) — index unique một phần bảo đảm bất biến này ở tầng DB.
CREATE UNIQUE INDEX idx_wallet_items_basic_singleton ON wallet_items(user_id) WHERE kind = 'basic_info';

-- Backfill basic_info từ các scalar của active profile. nullif loại chuỗi rỗng;
-- giá trị NULL trong json_object được zod phía app chuẩn hoá thành undefined.
-- dateOfBirth giữ lại dù UI ví không hỏi thêm (không mất dữ liệu cũ).
INSERT INTO wallet_items (id, user_id, kind, data_json, sort_order)
SELECT lower(hex(randomblob(16))), u.id, 'basic_info', json_object(
  'fullName', coalesce(json_extract(p.structured_json, '$.fullName'), ''),
  'headline', coalesce(json_extract(p.structured_json, '$.headline'), ''),
  'summary', coalesce(json_extract(p.structured_json, '$.summary'), ''),
  'email', nullif(json_extract(p.structured_json, '$.email'), ''),
  'phone', nullif(json_extract(p.structured_json, '$.phone'), ''),
  'location', nullif(json_extract(p.structured_json, '$.location'), ''),
  'githubUrl', nullif(json_extract(p.structured_json, '$.githubUrl'), ''),
  'website', nullif(json_extract(p.structured_json, '$.website'), ''),
  'dateOfBirth', nullif(json_extract(p.structured_json, '$.dateOfBirth'), '')
), 0
FROM users u
JOIN profiles p ON p.id = u.active_profile_id
WHERE u.active_profile_id IS NOT NULL;

-- Các loại danh sách: mỗi phần tử mảng thành 1 mục, sort_order giữ thứ tự gốc (e.key),
-- json(e.value) lưu nguyên object. coalesce(..., '[]') an toàn khi key không tồn tại.
INSERT INTO wallet_items (id, user_id, kind, data_json, sort_order)
SELECT lower(hex(randomblob(16))), u.id, 'experience', json(e.value), CAST(e.key AS INTEGER)
FROM users u
JOIN profiles p ON p.id = u.active_profile_id,
     json_each(coalesce(json_extract(p.structured_json, '$.experiences'), '[]')) e
WHERE u.active_profile_id IS NOT NULL;

INSERT INTO wallet_items (id, user_id, kind, data_json, sort_order)
SELECT lower(hex(randomblob(16))), u.id, 'education', json(e.value), CAST(e.key AS INTEGER)
FROM users u
JOIN profiles p ON p.id = u.active_profile_id,
     json_each(coalesce(json_extract(p.structured_json, '$.education'), '[]')) e
WHERE u.active_profile_id IS NOT NULL;

INSERT INTO wallet_items (id, user_id, kind, data_json, sort_order)
SELECT lower(hex(randomblob(16))), u.id, 'project', json(e.value), CAST(e.key AS INTEGER)
FROM users u
JOIN profiles p ON p.id = u.active_profile_id,
     json_each(coalesce(json_extract(p.structured_json, '$.projects'), '[]')) e
WHERE u.active_profile_id IS NOT NULL;

INSERT INTO wallet_items (id, user_id, kind, data_json, sort_order)
SELECT lower(hex(randomblob(16))), u.id, 'certification', json(e.value), CAST(e.key AS INTEGER)
FROM users u
JOIN profiles p ON p.id = u.active_profile_id,
     json_each(coalesce(json_extract(p.structured_json, '$.certifications'), '[]')) e
WHERE u.active_profile_id IS NOT NULL;

INSERT INTO wallet_items (id, user_id, kind, data_json, sort_order)
SELECT lower(hex(randomblob(16))), u.id, 'language', json(e.value), CAST(e.key AS INTEGER)
FROM users u
JOIN profiles p ON p.id = u.active_profile_id,
     json_each(coalesce(json_extract(p.structured_json, '$.languages'), '[]')) e
WHERE u.active_profile_id IS NOT NULL;

-- Kỹ năng: mảng string trong structured_json → mỗi skill 1 mục {name}.
INSERT INTO wallet_items (id, user_id, kind, data_json, sort_order)
SELECT lower(hex(randomblob(16))), u.id, 'skill', json_object('name', e.value), CAST(e.key AS INTEGER)
FROM users u
JOIN profiles p ON p.id = u.active_profile_id,
     json_each(coalesce(json_extract(p.structured_json, '$.skills'), '[]')) e
WHERE u.active_profile_id IS NOT NULL;
