ALTER TABLE quizzes ADD COLUMN ranking_mode TEXT NOT NULL DEFAULT 'speed' CHECK (ranking_mode IN ('speed','accuracy'));
ALTER TABLE games ADD COLUMN ranking_mode TEXT NOT NULL DEFAULT 'speed' CHECK (ranking_mode IN ('speed','accuracy'));
ALTER TABLE results ADD COLUMN shared_rank INTEGER CHECK (shared_rank IS NULL OR (shared_rank > 0 AND shared_rank <= rank));
