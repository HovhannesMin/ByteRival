CREATE TABLE guest_quiz_permissions (
  quiz_id TEXT PRIMARY KEY REFERENCES quizzes(id),
  version_id TEXT NOT NULL REFERENCES quiz_versions(id),
  description TEXT NOT NULL,
  topics TEXT NOT NULL,
  difficulties TEXT NOT NULL,
  modes TEXT NOT NULL,
  question_count INTEGER NOT NULL,
  estimated_seconds INTEGER NOT NULL
);

ALTER TABLE participants ADD COLUMN guest_workspace INTEGER NOT NULL DEFAULT 0 CHECK (guest_workspace IN (0,1));
