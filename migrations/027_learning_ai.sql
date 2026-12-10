CREATE TABLE learning_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE learning_ai_usage (
  id TEXT PRIMARY KEY,
  principal TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK(purpose IN ('quiz','interview')),
  model TEXT NOT NULL,
  created INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('reserved','complete','failed')),
  input_tokens INTEGER,
  output_tokens INTEGER,
  cost_microusd INTEGER
);
CREATE INDEX learning_ai_usage_created ON learning_ai_usage(created);
CREATE INDEX learning_ai_usage_principal ON learning_ai_usage(principal,created);
