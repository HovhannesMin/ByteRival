CREATE TABLE lecturers (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password TEXT NOT NULL,
  demo INTEGER NOT NULL DEFAULT 0 CHECK (demo IN (0,1)), preferences TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE auth_sessions (
  token TEXT PRIMARY KEY, lecturer_id TEXT NOT NULL REFERENCES lecturers(id), expires INTEGER NOT NULL
);
CREATE INDEX auth_expiry ON auth_sessions(expires);
CREATE TABLE courses (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES lecturers(id), title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL, artwork TEXT NOT NULL, cover TEXT, url TEXT, archived INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX course_owner ON courses(owner, archived);
CREATE TABLE groups (
  id TEXT PRIMARY KEY, course_id TEXT NOT NULL REFERENCES courses(id), name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '', color TEXT NOT NULL, icon TEXT NOT NULL DEFAULT 'users',
  start_date TEXT, archived INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX group_course ON groups(course_id, archived);
CREATE TABLE students (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES lecturers(id), first_name TEXT NOT NULL, last_name TEXT NOT NULL,
  display_name TEXT NOT NULL, avatar INTEGER NOT NULL CHECK (avatar BETWEEN 0 AND 19),
  code_hash TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL,
  UNIQUE(owner, code_hash)
);
CREATE INDEX student_owner ON students(owner, archived);
CREATE TABLE memberships (
  group_id TEXT NOT NULL REFERENCES groups(id), student_id TEXT NOT NULL REFERENCES students(id),
  enrolled INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(group_id, student_id)
);
CREATE INDEX membership_student ON memberships(student_id, archived);
CREATE TABLE quizzes (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES lecturers(id), course_id TEXT NOT NULL REFERENCES courses(id),
  title TEXT NOT NULL, description TEXT NOT NULL, cover TEXT, questions TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL CHECK (status IN ('draft','published','archived')), updated INTEGER NOT NULL
);
CREATE INDEX quiz_owner ON quizzes(owner, status, updated);
CREATE TABLE quiz_versions (
  id TEXT PRIMARY KEY, quiz_id TEXT NOT NULL REFERENCES quizzes(id), title TEXT NOT NULL,
  questions TEXT NOT NULL, created INTEGER NOT NULL, UNIQUE(quiz_id, title, questions)
);
CREATE TABLE assignments (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id), quiz_id TEXT NOT NULL REFERENCES quizzes(id),
  name TEXT NOT NULL, created INTEGER NOT NULL, UNIQUE(group_id, quiz_id, name)
);
CREATE INDEX assignment_group ON assignments(group_id);
CREATE TABLE games (
  id TEXT PRIMARY KEY, assignment_id TEXT NOT NULL REFERENCES assignments(id), version_id TEXT NOT NULL REFERENCES quiz_versions(id),
  pin TEXT NOT NULL CHECK(length(pin)=6), phase TEXT NOT NULL CHECK(phase IN
    ('LOBBY','QUESTION_INTRO','QUESTION_ACTIVE','QUESTION_CLOSED','ANSWER_REVEAL','ROUND_LEADERBOARD','FINAL_PODIUM','COMPLETED','CANCELLED')),
  ranked INTEGER NOT NULL CHECK(ranked IN (0,1)), guests INTEGER NOT NULL DEFAULT 0 CHECK(guests IN (0,1) AND (guests=0 OR ranked=0)),
  locked INTEGER NOT NULL DEFAULT 0, question_index INTEGER NOT NULL DEFAULT -1,
  created INTEGER NOT NULL, updated INTEGER NOT NULL, started INTEGER, deadline INTEGER,
  completed INTEGER, invalidated INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX active_pin ON games(pin) WHERE phase NOT IN ('COMPLETED','CANCELLED','FINAL_PODIUM');
CREATE INDEX game_assignment ON games(assignment_id, completed);
CREATE INDEX game_timed ON games(phase, deadline);
CREATE TABLE participants (
  id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES games(id), student_id TEXT REFERENCES students(id),
  display_name TEXT NOT NULL, avatar INTEGER NOT NULL, token_hash TEXT NOT NULL, removed INTEGER NOT NULL DEFAULT 0,
  joined INTEGER NOT NULL, UNIQUE(game_id, student_id), UNIQUE(game_id, id)
);
CREATE INDEX participant_lookup ON participants(game_id, token_hash);
CREATE TABLE rounds (
  game_id TEXT NOT NULL REFERENCES games(id), question_index INTEGER NOT NULL,
  started INTEGER, deadline INTEGER, skipped INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(game_id, question_index)
);
CREATE TABLE answers (
  game_id TEXT NOT NULL, participant_id TEXT NOT NULL, question_index INTEGER NOT NULL,
  selected TEXT NOT NULL, correct INTEGER NOT NULL, points INTEGER NOT NULL, elapsed INTEGER NOT NULL,
  PRIMARY KEY(game_id, participant_id, question_index),
  FOREIGN KEY(game_id, participant_id) REFERENCES participants(game_id, id),
  FOREIGN KEY(game_id, question_index) REFERENCES rounds(game_id, question_index)
);
CREATE INDEX answer_round ON answers(game_id, question_index);
CREATE TABLE results (
  game_id TEXT NOT NULL, participant_id TEXT NOT NULL, score INTEGER NOT NULL, correct INTEGER NOT NULL,
  correct_time INTEGER NOT NULL, answered INTEGER NOT NULL, questions INTEGER NOT NULL, rank INTEGER NOT NULL,
  PRIMARY KEY(game_id, participant_id), UNIQUE(game_id, rank),
  FOREIGN KEY(game_id, participant_id) REFERENCES participants(game_id, id)
);
CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES lecturers(id), action TEXT NOT NULL, entity TEXT NOT NULL,
  detail TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX audit_owner ON audit_logs(owner, created);
CREATE TABLE uploads (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES lecturers(id), mime TEXT NOT NULL, data BLOB NOT NULL
);
