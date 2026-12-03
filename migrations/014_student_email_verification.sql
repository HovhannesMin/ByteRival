CREATE TABLE student_pending_registrations (
  email TEXT PRIMARY KEY,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  password TEXT NOT NULL,
  challenge TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL,
  expires INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 5 CHECK (attempts BETWEEN 0 AND 5)
);
CREATE INDEX student_pending_registrations_expiry ON student_pending_registrations(expires);
