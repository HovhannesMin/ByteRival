ALTER TABLE games ADD COLUMN integrity_policy INTEGER NOT NULL DEFAULT 1 CHECK (integrity_policy IN (1,2));
ALTER TABLE fair_play_events ADD COLUMN stream TEXT;
ALTER TABLE fair_play_events ADD COLUMN sequence INTEGER;
ALTER TABLE fair_play_events ADD COLUMN blocked INTEGER CHECK (blocked IN (0,1));

CREATE UNIQUE INDEX fair_play_stream_sequence ON fair_play_events(game_id,participant_id,stream,sequence)
  WHERE stream IS NOT NULL;
CREATE INDEX fair_play_player_recent ON fair_play_events(game_id,participant_id,observed);
