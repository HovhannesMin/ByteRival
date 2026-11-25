ALTER TABLE participants ADD COLUMN linked_student_id TEXT REFERENCES students(id)
  CHECK (linked_student_id IS NULL OR student_id IS NULL);

CREATE UNIQUE INDEX participants_game_student_profile
  ON participants (game_id, coalesce(student_id, linked_student_id));
