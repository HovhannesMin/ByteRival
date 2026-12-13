-- Battle content is separate from official assessment records. Each room freezes
-- its own problem, allowed compilers, provider and execution configuration.
CREATE TABLE code_battle_problems (
  id TEXT PRIMARY KEY,
  lecturer_id TEXT NOT NULL REFERENCES lecturers(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  difficulty TEXT NOT NULL CHECK(difficulty IN ('easy','medium','hard')),
  description TEXT NOT NULL,
  examples TEXT NOT NULL,
  private_tests TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX battle_problems_owner ON code_battle_problems(lecturer_id,created,id);

CREATE TABLE code_battles (
  id TEXT PRIMARY KEY,
  host_account TEXT REFERENCES student_accounts(student_id) ON DELETE CASCADE,
  lecturer_id TEXT REFERENCES lecturers(id) ON DELETE CASCADE,
  group_id TEXT REFERENCES groups(id) ON DELETE CASCADE,
  pin TEXT NOT NULL,
  title TEXT NOT NULL,
  problem TEXT NOT NULL,
  private_tests TEXT NOT NULL,
  profile TEXT NOT NULL,
  languages TEXT NOT NULL,
  minutes INTEGER NOT NULL CHECK(minutes BETWEEN 1 AND 120),
  created INTEGER NOT NULL,
  starts INTEGER,
  ends INTEGER,
  cancelled INTEGER,
  rematch_id TEXT,
  CHECK((host_account IS NOT NULL AND lecturer_id IS NULL AND group_id IS NULL)
     OR (host_account IS NULL AND lecturer_id IS NOT NULL AND group_id IS NOT NULL)),
  CHECK((starts IS NULL AND ends IS NULL) OR (starts IS NOT NULL AND ends>starts))
);
CREATE INDEX battles_pin ON code_battles(pin,created);
CREATE INDEX battles_lecturer ON code_battles(lecturer_id,created);
CREATE INDEX battles_student ON code_battles(host_account,created);
CREATE INDEX battles_active ON code_battles(cancelled,ends,created);

CREATE TABLE code_battle_players (
  battle_id TEXT NOT NULL REFERENCES code_battles(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES student_accounts(student_id) ON DELETE CASCADE,
  player_id TEXT NOT NULL UNIQUE,
  joined INTEGER NOT NULL,
  ready INTEGER NOT NULL DEFAULT 0 CHECK(ready IN (0,1)),
  PRIMARY KEY (battle_id,account_id)
);
CREATE INDEX battles_participant ON code_battle_players(account_id,joined);

CREATE TABLE code_battle_attempts (
  id TEXT PRIMARY KEY,
  battle_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  submission TEXT NOT NULL,
  digest TEXT NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('run','submit')),
  language TEXT NOT NULL CHECK(language IN ('C','C++','Python')),
  created INTEGER NOT NULL,
  source TEXT,
  status TEXT NOT NULL,
  output TEXT,
  UNIQUE(battle_id,account_id,submission),
  FOREIGN KEY (battle_id,account_id) REFERENCES code_battle_players(battle_id,account_id) ON DELETE CASCADE
);
CREATE INDEX battles_pending ON code_battle_attempts(battle_id,status,created);
CREATE INDEX battles_limits ON code_battle_attempts(account_id,created);
CREATE INDEX battles_retention ON code_battle_attempts(created);
