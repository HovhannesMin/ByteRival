CREATE TABLE learning_interviews (
  id TEXT PRIMARY KEY,
  learner_id TEXT NOT NULL REFERENCES student_accounts(student_id) ON DELETE CASCADE,
  career TEXT NOT NULL,
  level TEXT NOT NULL CHECK(level IN ('Intern','Junior','Middle','Senior')),
  kind TEXT NOT NULL CHECK(kind IN ('Technical','HR','Combined','Scenario')),
  language TEXT NOT NULL CHECK(language IN ('en','hy')),
  length INTEGER NOT NULL CHECK(length BETWEEN 3 AND 8),
  state TEXT NOT NULL CHECK(state IN ('active','paused','completed')),
  position INTEGER NOT NULL,
  claim TEXT,
  busy_until INTEGER,
  updated INTEGER NOT NULL,
  feedback TEXT,
  provider TEXT NOT NULL
);
CREATE INDEX learning_interviews_learner ON learning_interviews(learner_id,updated);
CREATE INDEX learning_interviews_retention ON learning_interviews(updated);
CREATE TABLE learning_interview_turns (
  interview_id TEXT NOT NULL REFERENCES learning_interviews(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  question TEXT NOT NULL,
  answer TEXT,
  PRIMARY KEY(interview_id,position)
);
