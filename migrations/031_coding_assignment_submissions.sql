ALTER TABLE coding_submissions ADD COLUMN assignment_id TEXT REFERENCES coding_assignments(id) ON DELETE SET NULL;
CREATE INDEX coding_assignment_review ON coding_submissions(assignment_id,created,id) WHERE assignment_id IS NOT NULL;
