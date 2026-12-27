ALTER TABLE users
  ADD COLUMN IF NOT EXISTS name TEXT,
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS password_hash TEXT,
  ADD COLUMN IF NOT EXISTS wallet_address TEXT;

UPDATE users
SET wallet_address = address
WHERE wallet_address IS NULL AND address ~ '^0x[a-f0-9]{40}$';

CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_unique
  ON users (lower(email)) WHERE email IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS users_wallet_address_unique
  ON users (wallet_address) WHERE wallet_address IS NOT NULL;
