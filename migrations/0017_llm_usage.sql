-- Migration 0017: LLM usage telemetry + quota/budget (audit LLM P0a/P1).
-- llm_usage: mỗi ATTEMPT provider (kể cả fail — tiền thật) 1 dòng; KHÔNG lưu
-- prompt/output/API key (ADR bảo mật: chỉ metadata). Quota tháng = đếm dòng;
-- ngân sách tháng = SUM(tokens × bảng giá theo model thực tế).
-- tailored_cvs.input_hash: cache key reuse 24h (ADR-148 kế hoạch LLM).

CREATE TABLE llm_usage (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task TEXT NOT NULL CHECK (task IN ('match','extract','roadmap','plan','tailor')),
  provider TEXT NOT NULL,
  model TEXT,
  tokens_in INTEGER,
  tokens_out INTEGER,
  estimated INTEGER NOT NULL DEFAULT 0,      -- 1 = ước lượng chars/3.5 (Gateway thiếu usage)
  status TEXT NOT NULL CHECK (status IN ('ok','http_error','schema_error','fabrication','timeout','no_content')),
  cache_hit INTEGER NOT NULL DEFAULT 0,      -- 1 = trả từ cache, 0 call LLM
  duration_ms INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_llm_usage_user_time ON llm_usage(user_id, created_at);
CREATE INDEX idx_llm_usage_task_time ON llm_usage(task, created_at);
CREATE INDEX idx_llm_usage_time ON llm_usage(created_at);

ALTER TABLE tailored_cvs ADD COLUMN input_hash TEXT;
CREATE INDEX idx_tailored_input_hash ON tailored_cvs(input_hash);
