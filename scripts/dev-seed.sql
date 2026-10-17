-- Dữ liệu test cho dev local: user + session + profile + 3 job + 1 match.
-- Session cookie để test: cvm_session=deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef
-- Chạy: npm run migrate:local && npx wrangler d1 execute cvmatch-staging --env staging --local --file scripts/dev-seed.sql
INSERT OR REPLACE INTO users (id, google_sub, email, name, avatar_url, active_profile_id) VALUES
  ('u-test-1','sub-test-1','test@example.com','Test User',NULL,NULL);
INSERT OR REPLACE INTO profiles (id, user_id, file_key, file_name, raw_text, structured_json) VALUES
  ('p-test-1','u-test-1',NULL,'cv-test.pdf','Nguyen Van A - React Node.js developer 5 nam',
   '{"fullName":"Nguyễn Văn A","headline":"Full-stack developer","summary":"5 năm kinh nghiệm web","skills":["React","Node.js","SQL","Git"],"experiences":[{"company":"ABC Corp","title":"Developer","current":true,"description":"Xây web app","highlights":["Giảm 30% latency"]}],"education":[],"projects":[],"certifications":[],"languages":[]}');
UPDATE users SET active_profile_id = 'p-test-1' WHERE id = 'u-test-1';
INSERT OR REPLACE INTO jobs (id, source, external_id, title, company, url, description, skills_json, budget_min, budget_max, currency, location, remote, posted_at) VALUES
  ('j-job-1','remoteok','ext-1','Senior React Developer','Acme','https://example.com/1','We need a React developer with Node.js experience. Remote.','["React","Node.js","TypeScript"]',3000,5000,'USD',NULL,1,'2026-10-01 00:00:00'),
  ('j-job-2','freelancer','ext-2','WordPress site builder','Beta','https://example.com/2','Build a WordPress website with PHP and CSS.','["WordPress","PHP","CSS"]',200,800,'USD',NULL,1,'2026-10-05 00:00:00'),
  ('j-job-3','manual','ext-3','Data engineer Python','Gamma','https://example.com/3','Python data pipeline engineer. SQL and Airflow.','["Python","SQL","Airflow"]',1000,2000,'USD','Hà Nội',0,'2026-10-10 00:00:00');
INSERT OR REPLACE INTO matches (id, profile_id, job_id, score, matched_skills_json, missing_skills_json, reasons) VALUES
  ('m-test-1','p-test-1','j-job-1',75,'["React","Node.js"]','["TypeScript"]','CV khớp React và Node.js, thiếu TypeScript.');
INSERT OR REPLACE INTO sessions (id, user_id, expires_at) VALUES
  ('deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef','u-test-1',datetime('now','+7 days'));
