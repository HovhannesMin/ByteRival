ALTER TABLE games ADD COLUMN answer_policy INTEGER NOT NULL DEFAULT 1 CHECK(answer_policy IN (1,2));
ALTER TABLE games ADD COLUMN paused_at INTEGER;
ALTER TABLE games ADD COLUMN paused_ms INTEGER NOT NULL DEFAULT 0;
ALTER TABLE games ADD COLUMN resumed_at INTEGER;
ALTER TABLE practice_rooms ADD COLUMN answer_policy INTEGER NOT NULL DEFAULT 1 CHECK(answer_policy IN (1,2));

CREATE TABLE answer_drafts (
  game_id TEXT NOT NULL, question_index INTEGER NOT NULL, participant_id TEXT NOT NULL,
  revision INTEGER NOT NULL, selected TEXT NOT NULL, elapsed INTEGER NOT NULL,
  PRIMARY KEY(game_id,question_index,participant_id),
  FOREIGN KEY(game_id,question_index) REFERENCES rounds(game_id,question_index),
  FOREIGN KEY(game_id,participant_id) REFERENCES participants(game_id,id)
);
CREATE TABLE practice_answer_drafts (
  room_id TEXT NOT NULL, round_index INTEGER NOT NULL, student_id TEXT NOT NULL,
  revision INTEGER NOT NULL, selected TEXT NOT NULL, elapsed INTEGER NOT NULL,
  PRIMARY KEY(room_id,round_index,student_id),
  FOREIGN KEY(room_id,student_id) REFERENCES practice_players(room_id,student_id)
);
