ALTER TABLE student_activations ADD COLUMN recipient TEXT;
ALTER TABLE student_activations ADD COLUMN revoked INTEGER;
ALTER TABLE student_accounts ADD COLUMN verified_at INTEGER;

CREATE TABLE lecturer_applications (
  email TEXT PRIMARY KEY, name TEXT NOT NULL, organization TEXT NOT NULL,
  password TEXT, status TEXT NOT NULL CHECK(status IN ('unverified','pending','approved','rejected')),
  created INTEGER NOT NULL, updated INTEGER NOT NULL, verified INTEGER,
  lecturer_id TEXT REFERENCES lecturers(id)
);
CREATE INDEX lecturer_applications_status ON lecturer_applications(status,updated);

CREATE TABLE platform_admins (
  lecturer_id TEXT PRIMARY KEY REFERENCES lecturers(id), granted INTEGER NOT NULL
);
CREATE TABLE account_blocks (
  role TEXT NOT NULL CHECK(role IN ('lecturer','student')), account_id TEXT NOT NULL, blocked INTEGER NOT NULL,
  PRIMARY KEY(role,account_id)
);
CREATE TABLE account_tokens (
  purpose TEXT NOT NULL CHECK(purpose IN ('lecturer-verification','student-activation','student-reset','lecturer-reset','student-link')),
  subject TEXT NOT NULL, recipient TEXT NOT NULL, digest TEXT NOT NULL UNIQUE, payload TEXT NOT NULL,
  created INTEGER NOT NULL, expires INTEGER NOT NULL,
  PRIMARY KEY(purpose,subject)
);
CREATE INDEX account_token_expiry ON account_tokens(expires);
CREATE INDEX lecturer_sessions_owner ON auth_sessions(lecturer_id);
CREATE TABLE participant_account_sessions (
  game_id TEXT NOT NULL, participant_id TEXT NOT NULL, digest TEXT NOT NULL,
  PRIMARY KEY(game_id,participant_id),
  FOREIGN KEY(game_id,participant_id) REFERENCES participants(game_id,id) ON DELETE CASCADE
);
CREATE TABLE platform_account_events (
  id TEXT PRIMARY KEY, actor TEXT REFERENCES lecturers(id),
  action TEXT NOT NULL, target_role TEXT NOT NULL CHECK(target_role IN ('lecturer','student')),
  target TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX platform_account_events_created ON platform_account_events(created);
