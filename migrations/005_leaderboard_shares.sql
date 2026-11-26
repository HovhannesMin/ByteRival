CREATE TABLE leaderboard_shares (
  group_id TEXT PRIMARY KEY REFERENCES groups(id),
  token TEXT NOT NULL UNIQUE,
  show_all INTEGER NOT NULL DEFAULT 0 CHECK (show_all IN (0,1)),
  created INTEGER NOT NULL
);
