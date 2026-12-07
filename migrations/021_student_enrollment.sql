CREATE TABLE student_registration_links (
  email TEXT PRIMARY KEY, first_name TEXT NOT NULL, last_name TEXT NOT NULL,
  password TEXT NOT NULL, digest TEXT NOT NULL UNIQUE, created INTEGER NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX student_registration_link_expiry ON student_registration_links(expires);

CREATE TABLE organizations (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1))
);
CREATE TABLE organization_lecturers (
  organization_id TEXT NOT NULL REFERENCES organizations(id), lecturer_id TEXT NOT NULL REFERENCES lecturers(id),
  role TEXT NOT NULL CHECK (role IN ('manager','lecturer')),
  PRIMARY KEY (organization_id, lecturer_id)
);
CREATE INDEX organization_lecturers_lookup ON organization_lecturers(lecturer_id,organization_id);
CREATE TABLE course_organizations (
  course_id TEXT PRIMARY KEY REFERENCES courses(id), organization_id TEXT NOT NULL REFERENCES organizations(id)
);
CREATE INDEX course_organization ON course_organizations(organization_id,course_id);
CREATE TABLE group_discovery (
  group_id TEXT PRIMARY KEY REFERENCES groups(id), visibility TEXT NOT NULL CHECK (visibility IN ('private','closed','open'))
);

CREATE TABLE student_enrollment_requests (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id),
  account_id TEXT NOT NULL REFERENCES student_accounts(student_id),
  status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected','cancelled')),
  created INTEGER NOT NULL, reviewed INTEGER, reason TEXT, reviewed_by TEXT REFERENCES lecturers(id)
);
CREATE UNIQUE INDEX enrollment_pending ON student_enrollment_requests(group_id,account_id) WHERE status='pending';
CREATE INDEX enrollment_account ON student_enrollment_requests(account_id,created);
CREATE INDEX enrollment_group_status ON student_enrollment_requests(group_id,status,created);

CREATE TABLE student_live_permissions (
  quiz_id TEXT PRIMARY KEY REFERENCES quizzes(id), version_id TEXT NOT NULL REFERENCES quiz_versions(id),
  guests INTEGER NOT NULL DEFAULT 0 CHECK (guests IN (0,1))
);
CREATE TABLE student_live_rooms (
  game_id TEXT PRIMARY KEY REFERENCES games(id), host_id TEXT NOT NULL REFERENCES student_accounts(student_id),
  audience TEXT NOT NULL CHECK (audience IN ('registered','guest'))
);
CREATE INDEX student_live_host ON student_live_rooms(host_id,game_id);
CREATE TABLE student_live_players (
  game_id TEXT NOT NULL, participant_id TEXT NOT NULL, account_id TEXT NOT NULL REFERENCES student_accounts(student_id),
  PRIMARY KEY (game_id,account_id),
  FOREIGN KEY (game_id,participant_id) REFERENCES participants(game_id,id)
);
CREATE INDEX student_live_player_account ON student_live_players(account_id,game_id);
