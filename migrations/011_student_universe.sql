CREATE TABLE student_accounts (
  student_id TEXT PRIMARY KEY REFERENCES students(id),
  email TEXT NOT NULL UNIQUE, password TEXT NOT NULL, preferences TEXT NOT NULL DEFAULT '{}',
  created INTEGER NOT NULL
);
CREATE TABLE student_activations (
  student_id TEXT PRIMARY KEY REFERENCES students(id),
  digest TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL
);
CREATE TABLE student_sessions (
  digest TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES student_accounts(student_id),
  expires INTEGER NOT NULL
);
CREATE INDEX student_sessions_student ON student_sessions(student_id);
CREATE INDEX student_sessions_expiry ON student_sessions(expires);

CREATE TABLE practice_permissions (
  quiz_id TEXT NOT NULL REFERENCES quizzes(id), group_id TEXT NOT NULL REFERENCES groups(id),
  version_id TEXT NOT NULL REFERENCES quiz_versions(id),
  solo INTEGER NOT NULL CHECK (solo IN (0,1)), multiplayer INTEGER NOT NULL CHECK (multiplayer IN (0,1)),
  PRIMARY KEY (quiz_id,group_id), CHECK (solo=1 OR multiplayer=1)
);
CREATE INDEX practice_permissions_group ON practice_permissions(group_id,quiz_id);
CREATE TABLE practice_rooms (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id),
  version_id TEXT NOT NULL REFERENCES quiz_versions(id),
  host_id TEXT NOT NULL REFERENCES student_accounts(student_id),
  kind TEXT NOT NULL CHECK (kind IN ('solo','private')),
  mode TEXT NOT NULL CHECK (mode IN ('classic','lightning','level','neural')),
  seconds INTEGER CHECK (seconds IN (5,8,10,15)),
  question_ids TEXT NOT NULL, pin TEXT CHECK (pin IS NULL OR length(pin)=6),
  phase TEXT NOT NULL CHECK (phase IN ('lobby','question','reveal','completed','cancelled')),
  round_index INTEGER NOT NULL DEFAULT -1, started INTEGER, deadline INTEGER,
  created INTEGER NOT NULL, expires INTEGER NOT NULL, completed INTEGER,
  rematch_of TEXT UNIQUE REFERENCES practice_rooms(id),
  CHECK ((kind='solo' AND pin IS NULL) OR (kind='private' AND pin IS NOT NULL))
);
CREATE UNIQUE INDEX practice_active_pin ON practice_rooms(pin) WHERE phase IN ('lobby','question','reveal');
CREATE INDEX practice_room_phase ON practice_rooms(phase,deadline,expires);
CREATE INDEX practice_room_group ON practice_rooms(group_id,created);
CREATE INDEX practice_room_version ON practice_rooms(version_id);
CREATE TABLE practice_players (
  room_id TEXT NOT NULL REFERENCES practice_rooms(id), student_id TEXT NOT NULL REFERENCES student_accounts(student_id),
  name TEXT NOT NULL, avatar INTEGER NOT NULL, joined INTEGER NOT NULL,
  PRIMARY KEY (room_id,student_id)
);
CREATE INDEX practice_player_student ON practice_players(student_id,joined);
CREATE TABLE practice_answers (
  room_id TEXT NOT NULL, student_id TEXT NOT NULL, round_index INTEGER NOT NULL,
  selected TEXT NOT NULL, correct INTEGER NOT NULL CHECK (correct IN (0,1)),
  points INTEGER NOT NULL CHECK (points>=0), elapsed INTEGER NOT NULL CHECK (elapsed>=0),
  PRIMARY KEY (room_id,student_id,round_index),
  FOREIGN KEY (room_id,student_id) REFERENCES practice_players(room_id,student_id)
);
CREATE TABLE practice_results (
  room_id TEXT NOT NULL, student_id TEXT NOT NULL, rank INTEGER NOT NULL,
  score INTEGER NOT NULL, correct INTEGER NOT NULL, questions INTEGER NOT NULL,
  streak INTEGER NOT NULL,
  PRIMARY KEY (room_id,student_id),
  FOREIGN KEY (room_id,student_id) REFERENCES practice_players(room_id,student_id)
);
CREATE INDEX practice_result_student ON practice_results(student_id,room_id);

CREATE TABLE student_import_identities (
  owner TEXT NOT NULL REFERENCES lecturers(id), external_id TEXT NOT NULL,
  student_id TEXT NOT NULL UNIQUE REFERENCES students(id),
  PRIMARY KEY (owner,external_id)
);
