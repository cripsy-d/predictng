CREATE TABLE news_feed_cache (
  feed_id TEXT PRIMARY KEY,
  items JSONB NOT NULL DEFAULT '[]',
  fetched_at TIMESTAMPTZ,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  failed BOOLEAN NOT NULL DEFAULT false
);
CREATE TABLE news_updates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  topic TEXT NOT NULL CHECK (topic IN ('Trending','Music','Politics','Sports','Technology','Entertainment','Business','Science')),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 8 AND 180),
  summary TEXT NOT NULL CHECK (char_length(summary) BETWEEN 10 AND 500),
  source_url TEXT NOT NULL,
  author_address TEXT NOT NULL REFERENCES users(address),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PUBLISHED')),
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  withdrawn_at TIMESTAMPTZ
);
CREATE INDEX news_updates_published_idx ON news_updates (published_at DESC) WHERE withdrawn_at IS NULL AND status='PUBLISHED';
