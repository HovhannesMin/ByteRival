CREATE TABLE control_owner (
  id INTEGER PRIMARY KEY CHECK(id=1), email TEXT NOT NULL UNIQUE, password TEXT NOT NULL,
  seed TEXT NOT NULL, verified INTEGER NOT NULL, last_step INTEGER NOT NULL
);
CREATE TABLE control_setup (
  id INTEGER PRIMARY KEY CHECK(id=1), email TEXT NOT NULL, digest TEXT NOT NULL UNIQUE,
  operator_digest TEXT NOT NULL, seed TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE control_sessions (
  digest TEXT PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES control_owner(id),
  expires INTEGER NOT NULL, last_seen INTEGER NOT NULL, reauthenticated INTEGER NOT NULL
);
CREATE INDEX control_sessions_expiry ON control_sessions(expires,last_seen);
CREATE TABLE control_recovery_codes (
  digest TEXT PRIMARY KEY, owner_id INTEGER NOT NULL REFERENCES control_owner(id)
);
CREATE TABLE control_mfa_recovery (
  session_digest TEXT PRIMARY KEY REFERENCES control_sessions(digest) ON DELETE CASCADE,
  seed TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE control_settings (
  id INTEGER PRIMARY KEY CHECK(id=1), settings TEXT NOT NULL
);
CREATE TABLE control_organization_settings (
  organization_id TEXT PRIMARY KEY REFERENCES organizations(id),
  website TEXT, visibility TEXT NOT NULL CHECK(visibility IN ('public','private')),
  enrollment INTEGER NOT NULL CHECK(enrollment IN (0,1)),
  suspended INTEGER NOT NULL CHECK(suspended IN (0,1)), logo BLOB
);
CREATE TABLE control_announcements (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, title_hy TEXT NOT NULL, message TEXT NOT NULL,
  message_hy TEXT NOT NULL, audience TEXT NOT NULL CHECK(audience IN ('all','lecturer','student','guest','organization')),
  organization_id TEXT REFERENCES organizations(id), publish_at INTEGER, archived INTEGER NOT NULL CHECK(archived IN (0,1))
);
CREATE INDEX control_announcements_schedule ON control_announcements(archived,publish_at);
CREATE TABLE control_events (
  id TEXT PRIMARY KEY, actor INTEGER REFERENCES control_owner(id), category TEXT NOT NULL
    CHECK(category IN ('admin','security','email','system')),
  action TEXT NOT NULL, target TEXT, success INTEGER NOT NULL CHECK(success IN (0,1)),
  reason TEXT, created INTEGER NOT NULL
);
CREATE INDEX control_events_recent ON control_events(category,created,id);
CREATE INDEX control_events_target ON control_events(target,created);
