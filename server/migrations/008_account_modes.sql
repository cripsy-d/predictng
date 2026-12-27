ALTER TABLE prediction_wallets ADD COLUMN account_mode TEXT NOT NULL DEFAULT 'DEMO' CHECK (account_mode IN ('DEMO','REAL'));
ALTER TABLE prediction_wallets DROP CONSTRAINT prediction_wallets_pkey;
ALTER TABLE prediction_wallets ADD PRIMARY KEY (user_address, account_mode);
ALTER TABLE prediction_bets ADD COLUMN account_mode TEXT NOT NULL DEFAULT 'DEMO' CHECK (account_mode IN ('DEMO','REAL'));
ALTER TABLE prediction_bets DROP CONSTRAINT prediction_bets_market_id_user_address_key;
ALTER TABLE prediction_bets ADD UNIQUE (market_id, user_address, account_mode);
ALTER TABLE prediction_ledger ADD COLUMN account_mode TEXT NOT NULL DEFAULT 'DEMO' CHECK (account_mode IN ('DEMO','REAL'));
ALTER TABLE prediction_ledger DROP CONSTRAINT prediction_ledger_kind_check;
ALTER TABLE prediction_ledger ADD CHECK (kind IN ('DEMO_CREDIT','STAKE','PAYOUT','REFUND','DEPOSIT'));
ALTER TABLE prediction_markets ADD COLUMN real_enabled BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE real_accounts (
  user_address TEXT PRIMARY KEY REFERENCES users(address),
  legal_name TEXT NOT NULL,
  date_of_birth DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  attested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by TEXT
);
CREATE TABLE payment_deposits (
  reference TEXT PRIMARY KEY,
  user_address TEXT NOT NULL REFERENCES users(address),
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','CREDITED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  credited_at TIMESTAMPTZ
);
CREATE INDEX payment_deposits_user_idx ON payment_deposits(user_address, created_at DESC);
