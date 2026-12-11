CREATE TABLE learning_ai_attempts_cloudflare (
  id TEXT PRIMARY KEY,
  usage_id TEXT NOT NULL REFERENCES learning_ai_usage(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK(provider IN ('ollama','llamacpp','openrouter','cloudflare')),
  model TEXT NOT NULL,
  created INTEGER NOT NULL,
  elapsed_ms INTEGER NOT NULL CHECK(elapsed_ms>=0),
  status TEXT NOT NULL,
  cooldown_until INTEGER
);
INSERT INTO learning_ai_attempts_cloudflare SELECT * FROM learning_ai_attempts;
DROP TABLE learning_ai_attempts;
ALTER TABLE learning_ai_attempts_cloudflare RENAME TO learning_ai_attempts;
CREATE INDEX learning_ai_attempt_created ON learning_ai_attempts(created);
CREATE INDEX learning_ai_attempt_usage ON learning_ai_attempts(usage_id);
