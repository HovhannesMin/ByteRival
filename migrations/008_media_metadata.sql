ALTER TABLE uploads ADD COLUMN digest TEXT;
ALTER TABLE uploads ADD COLUMN width INTEGER;
ALTER TABLE uploads ADD COLUMN height INTEGER;
CREATE UNIQUE INDEX uploads_owner_digest ON uploads(owner,digest) WHERE digest IS NOT NULL;
