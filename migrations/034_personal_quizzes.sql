CREATE TABLE personal_quizzes (
  quiz_id TEXT PRIMARY KEY REFERENCES quizzes(id),
  student_id TEXT NOT NULL REFERENCES student_accounts(student_id),
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1)),
  question_count INTEGER NOT NULL CHECK (question_count BETWEEN 1 AND 60),
  created INTEGER NOT NULL
);
CREATE INDEX personal_quiz_student ON personal_quizzes(student_id, archived);
