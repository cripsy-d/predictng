ALTER TABLE posts ADD COLUMN IF NOT EXISTS parent_id UUID REFERENCES posts(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS posts_parent_idx ON posts (parent_id, created_at) WHERE parent_id IS NOT NULL;
