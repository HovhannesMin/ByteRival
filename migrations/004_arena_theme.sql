ALTER TABLE games ADD COLUMN arena_theme TEXT NOT NULL DEFAULT 'cyberpunk'
  CHECK (arena_theme IN ('cyberpunk','space','arcade','championship','playful','minimal'));
