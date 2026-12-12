CREATE TABLE learning_ai_usage_next (
  id TEXT PRIMARY KEY,
  principal TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK(purpose IN ('quiz','interview','code','analytics','ask')),
  model TEXT NOT NULL,
  created INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('reserved','complete','failed')),
  input_tokens INTEGER,
  output_tokens INTEGER,
  cost_microusd INTEGER
);
CREATE TABLE learning_ai_attempts_next (
  id TEXT PRIMARY KEY,
  usage_id TEXT NOT NULL REFERENCES learning_ai_usage_next(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK(provider IN ('ollama','llamacpp','openrouter','cloudflare','groq')),
  model TEXT NOT NULL,
  created INTEGER NOT NULL,
  elapsed_ms INTEGER NOT NULL CHECK(elapsed_ms>=0),
  status TEXT NOT NULL,
  cooldown_until INTEGER
);
INSERT INTO learning_ai_usage_next SELECT * FROM learning_ai_usage;
INSERT INTO learning_ai_attempts_next SELECT * FROM learning_ai_attempts;
DROP TABLE learning_ai_attempts;
DROP TABLE learning_ai_usage;
ALTER TABLE learning_ai_usage_next RENAME TO learning_ai_usage;
ALTER TABLE learning_ai_attempts_next RENAME TO learning_ai_attempts;
CREATE INDEX learning_ai_usage_created ON learning_ai_usage(created);
CREATE INDEX learning_ai_usage_principal ON learning_ai_usage(principal,created);
CREATE INDEX learning_ai_attempt_created ON learning_ai_attempts(created);
CREATE INDEX learning_ai_attempt_usage ON learning_ai_attempts(usage_id);
