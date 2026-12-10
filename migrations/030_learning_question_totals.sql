CREATE TABLE learning_question_totals (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  question_index INTEGER NOT NULL,
  attempts INTEGER NOT NULL CHECK(attempts > 0),
  correct INTEGER NOT NULL CHECK(correct >= 0 AND correct <= attempts),
  PRIMARY KEY(game_id,question_index)
);
CREATE TABLE learning_practice_mistakes (
  room_id TEXT NOT NULL REFERENCES practice_rooms(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL,
  PRIMARY KEY(room_id,student_id,question_id)
);
CREATE INDEX learning_mistakes_student ON learning_practice_mistakes(student_id,room_id);
