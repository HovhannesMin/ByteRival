CREATE TABLE ask_ai_chats (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  title TEXT NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('public','private')),
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  claim TEXT,
  busy_until INTEGER
);
CREATE INDEX ask_ai_chats_owner_updated ON ask_ai_chats(owner,updated,id);
CREATE TABLE ask_ai_turns (
  id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES ask_ai_chats(id) ON DELETE CASCADE,
  submission TEXT NOT NULL,
  prompt TEXT NOT NULL,
  language TEXT NOT NULL CHECK(language IN ('en','hy')),
  context TEXT NOT NULL,
  response TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  created INTEGER NOT NULL,
  UNIQUE(chat_id,submission)
);
CREATE INDEX ask_ai_turns_chat_created ON ask_ai_turns(chat_id,created,id);
