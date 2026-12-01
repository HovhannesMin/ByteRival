CREATE TABLE student_account_links (
  student_id TEXT PRIMARY KEY REFERENCES students(id),
  account_id TEXT NOT NULL REFERENCES student_accounts(student_id),
  owner TEXT NOT NULL REFERENCES lecturers(id),
  linked INTEGER NOT NULL,
  UNIQUE (owner,account_id)
);
CREATE INDEX student_account_links_account ON student_account_links(account_id);
CREATE TABLE public_practice_permissions (
  quiz_id TEXT PRIMARY KEY REFERENCES quizzes(id),
  version_id TEXT NOT NULL REFERENCES quiz_versions(id)
);
ALTER TABLE games ADD COLUMN game_mode TEXT NOT NULL DEFAULT 'classic' CHECK (game_mode IN ('classic','lightning','level','neural'));
ALTER TABLE games ADD COLUMN lightning_seconds INTEGER CHECK (lightning_seconds IN (5,8,10,15));
ALTER TABLE games ADD COLUMN account_only INTEGER NOT NULL DEFAULT 0 CHECK (account_only IN (0,1));
