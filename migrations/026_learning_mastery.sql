CREATE TABLE learning_mastery (
  source TEXT NOT NULL CHECK(source IN ('classroom','practice')),
  room_id TEXT NOT NULL,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  subtopic TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  attempts INTEGER NOT NULL CHECK(attempts > 0),
  correct INTEGER NOT NULL CHECK(correct >= 0 AND correct <= attempts),
  response_ms INTEGER NOT NULL CHECK(response_ms >= 0),
  PRIMARY KEY(source,room_id,student_id,topic,subtopic,difficulty)
);
CREATE INDEX learning_mastery_student ON learning_mastery(student_id,source,room_id);
CREATE INDEX learning_classroom_finished ON games(completed,assignment_id);
CREATE INDEX learning_practice_finished ON practice_rooms(completed);
