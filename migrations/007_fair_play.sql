ALTER TABLE games ADD COLUMN monitoring TEXT NOT NULL DEFAULT 'off'
  CHECK (monitoring IN ('off','monitoring','strict'));

CREATE TABLE integrity_events (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL,
  participant_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('hidden','blur','focused','fullscreen-exit','connected','disconnected')),
  observed INTEGER NOT NULL,
  question_index INTEGER NOT NULL,
  FOREIGN KEY (game_id,participant_id) REFERENCES participants(game_id,id)
);
CREATE INDEX integrity_events_room_participant ON integrity_events(game_id, participant_id, observed);

CREATE TABLE integrity_reviews (
  game_id TEXT NOT NULL,
  participant_id TEXT NOT NULL,
  label TEXT NOT NULL CHECK (label IN ('reviewed','technical','explained','follow-up')),
  note TEXT NOT NULL,
  updated INTEGER NOT NULL,
  PRIMARY KEY (game_id,participant_id),
  FOREIGN KEY (game_id,participant_id) REFERENCES participants(game_id,id)
);
