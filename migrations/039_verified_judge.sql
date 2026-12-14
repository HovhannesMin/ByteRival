-- Independent durable queue. No alteration of previous competition or grade tables.
CREATE TABLE judge_library (
 version TEXT PRIMARY KEY, slug TEXT NOT NULL, title TEXT NOT NULL, owner TEXT NOT NULL,
 topic TEXT NOT NULL, difficulty TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL, published INTEGER NOT NULL
);
CREATE INDEX judge_library_scope ON judge_library(owner,published,slug);
CREATE TABLE judge_jobs (
 id TEXT PRIMARY KEY, actor TEXT NOT NULL, role TEXT NOT NULL, version TEXT REFERENCES judge_library(version),
 room TEXT REFERENCES code_battles(id) ON DELETE CASCADE, card INTEGER, side TEXT,
 kind TEXT NOT NULL, language TEXT NOT NULL, source TEXT NOT NULL, stdin TEXT NOT NULL, digest TEXT NOT NULL,
 provider TEXT NOT NULL, received INTEGER NOT NULL, ordinal INTEGER NOT NULL UNIQUE,
 status TEXT NOT NULL, retries INTEGER NOT NULL DEFAULT 0, claim TEXT, claimed INTEGER, finished INTEGER,
 passed INTEGER, total INTEGER, diagnostic TEXT, duration INTEGER
);
CREATE INDEX judge_personal ON judge_jobs(actor,received);
CREATE INDEX judge_queue ON judge_jobs(status,ordinal);
CREATE INDEX judge_capacity ON judge_jobs(received);
CREATE INDEX judge_room ON judge_jobs(room,status,side,card);
CREATE UNIQUE INDEX judge_one_award ON judge_jobs(room,card,side) WHERE status='Accepted' AND kind='submit' AND room IS NOT NULL;
