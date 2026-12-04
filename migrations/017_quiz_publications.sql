CREATE TABLE quiz_publications (
  quiz_id TEXT PRIMARY KEY REFERENCES quizzes(id) ON DELETE CASCADE,
  version_id TEXT NOT NULL REFERENCES quiz_versions(id),
  course_id TEXT NOT NULL REFERENCES courses(id),
  description TEXT NOT NULL,
  cover TEXT,
  ranking_mode TEXT NOT NULL CHECK (ranking_mode IN ('speed','accuracy')),
  official INTEGER NOT NULL CHECK (official IN (0,1)),
  published INTEGER NOT NULL
);
