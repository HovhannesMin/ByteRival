CREATE TABLE official_rematches (
  original_id TEXT PRIMARY KEY REFERENCES games(id), rematch_id TEXT NOT NULL UNIQUE REFERENCES games(id)
);
ALTER TABLE leaderboard_shares ADD COLUMN month TEXT;
