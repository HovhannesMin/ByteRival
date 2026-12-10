CREATE TABLE learning_module_flags (
  module TEXT PRIMARY KEY CHECK(module IN ('pwa','analytics','quizAi','interview','code')),
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1))
);
