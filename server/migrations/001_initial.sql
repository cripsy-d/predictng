CREATE TABLE IF NOT EXISTS users (
  address TEXT PRIMARY KEY CHECK (address = lower(address)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auth_nonces (
  nonce TEXT PRIMARY KEY,
  address TEXT NOT NULL CHECK (address = lower(address)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS auth_nonces_expiry_idx ON auth_nonces (expires_at);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  address TEXT NOT NULL REFERENCES users(address) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS user_activity (
  user_address TEXT NOT NULL REFERENCES users(address) ON DELETE CASCADE,
  activity_date DATE NOT NULL DEFAULT CURRENT_DATE,
  PRIMARY KEY (user_address, activity_date)
);

CREATE TABLE IF NOT EXISTS quests (
  id INTEGER PRIMARY KEY,
  category TEXT NOT NULL CHECK (category IN ('COMMUNITY', 'ONCHAIN', 'LEARN')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  reward_xp INTEGER NOT NULL CHECK (reward_xp > 0),
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  icon TEXT NOT NULL,
  tone TEXT NOT NULL,
  gated BOOLEAN NOT NULL DEFAULT false,
  verification_type TEXT NOT NULL CHECK (verification_type IN ('SELF_REPORTED', 'WALLET_AUTH', 'ONCHAIN')),
  active BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS quest_completions (
  user_address TEXT NOT NULL REFERENCES users(address) ON DELETE CASCADE,
  quest_id INTEGER NOT NULL REFERENCES quests(id) ON DELETE RESTRICT,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  verification_type TEXT NOT NULL,
  PRIMARY KEY (user_address, quest_id)
);

CREATE TABLE IF NOT EXISTS proposals (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'PASSED', 'REJECTED')),
  ends_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS votes (
  proposal_id TEXT NOT NULL REFERENCES proposals(id) ON DELETE CASCADE,
  user_address TEXT NOT NULL REFERENCES users(address) ON DELETE CASCADE,
  choice TEXT NOT NULL CHECK (choice IN ('FOR', 'AGAINST')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (proposal_id, user_address)
);

CREATE TABLE IF NOT EXISTS posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_address TEXT NOT NULL REFERENCES users(address) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
  visibility TEXT NOT NULL DEFAULT 'PUBLIC' CHECK (visibility IN ('PUBLIC', 'HIDDEN')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS posts_created_idx ON posts (created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS post_reactions (
  post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_address TEXT NOT NULL REFERENCES users(address) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_address)
);

CREATE TABLE IF NOT EXISTS post_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  reporter_address TEXT NOT NULL REFERENCES users(address) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('SPAM', 'HARASSMENT', 'SCAM', 'OTHER')),
  details TEXT NOT NULL DEFAULT '' CHECK (char_length(details) <= 500),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'REVIEWED', 'DISMISSED', 'REMOVED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by TEXT REFERENCES users(address),
  UNIQUE (post_id, reporter_address)
);

CREATE INDEX IF NOT EXISTS post_reports_status_idx ON post_reports (status, created_at DESC);

