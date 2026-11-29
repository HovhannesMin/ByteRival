ALTER TABLE games ADD COLUMN fullscreen_monitoring INTEGER NOT NULL DEFAULT 0 CHECK (fullscreen_monitoring IN (0,1));
CREATE TABLE fair_play_events (
  id TEXT NOT NULL, game_id TEXT NOT NULL, participant_id TEXT NOT NULL,
  kind TEXT NOT NULL, observed INTEGER NOT NULL, question_index INTEGER NOT NULL,
  ordinal INTEGER NOT NULL,
  PRIMARY KEY (game_id,participant_id,id),
  FOREIGN KEY (game_id,participant_id) REFERENCES participants(game_id,id)
);
CREATE INDEX fair_play_room_order ON fair_play_events(game_id,observed,ordinal);

CREATE TABLE question_bank (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES lecturers(id),
  course_id TEXT REFERENCES courses(id), question TEXT NOT NULL,
  prompt TEXT NOT NULL, topic TEXT NOT NULL, tags TEXT NOT NULL,
  difficulty TEXT NOT NULL, kind TEXT NOT NULL,
  revision INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1)),
  created INTEGER NOT NULL, updated INTEGER NOT NULL
);
CREATE INDEX question_bank_owner_updated ON question_bank(owner,archived,updated,id);
