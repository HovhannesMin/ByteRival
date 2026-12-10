ALTER TABLE games ADD COLUMN retain_answers INTEGER NOT NULL DEFAULT 1 CHECK(retain_answers IN (0,1));
ALTER TABLE practice_rooms ADD COLUMN retain_answers INTEGER NOT NULL DEFAULT 1 CHECK(retain_answers IN (0,1));
