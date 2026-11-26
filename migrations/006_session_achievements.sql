CREATE TABLE session_achievements (
  game_id TEXT NOT NULL,
  participant_id TEXT NOT NULL,
  rule_version INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  PRIMARY KEY(game_id, participant_id),
  FOREIGN KEY(game_id, participant_id) REFERENCES results(game_id, participant_id)
);
