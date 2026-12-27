CREATE TABLE compliance_authorizations (
  singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
  paystack_reference TEXT NOT NULL,
  license_reference TEXT NOT NULL,
  operations_reference TEXT NOT NULL,
  jurisdictions TEXT[] NOT NULL CHECK (cardinality(jurisdictions) > 0),
  valid_until TIMESTAMPTZ NOT NULL,
  recorded_by TEXT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE real_accounts DROP CONSTRAINT real_accounts_status_check;
ALTER TABLE real_accounts ADD CHECK (status IN ('PENDING','APPROVED','REJECTED','SUSPENDED'));
ALTER TABLE real_accounts ADD COLUMN verified_jurisdiction TEXT;
ALTER TABLE real_accounts ADD COLUMN verification_reference TEXT;
ALTER TABLE real_accounts ADD COLUMN verification_expires_at TIMESTAMPTZ;
ALTER TABLE real_accounts ADD COLUMN deposit_limit_kobo BIGINT NOT NULL DEFAULT 1000000 CHECK (deposit_limit_kobo > 0);
ALTER TABLE real_accounts ADD COLUMN stake_limit_kobo BIGINT NOT NULL DEFAULT 500000 CHECK (stake_limit_kobo > 0);
ALTER TABLE real_accounts ADD COLUMN excluded_until TIMESTAMPTZ;
ALTER TABLE real_accounts ADD COLUMN excluded_permanently BOOLEAN NOT NULL DEFAULT false;
-- Previous approvals lack the structured evidence required by these controls.
UPDATE real_accounts SET status = 'PENDING', reviewed_at = NULL, reviewed_by = NULL WHERE status = 'APPROVED';
CREATE TABLE compliance_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_address TEXT REFERENCES users(address),
  actor TEXT NOT NULL,
  event TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX compliance_events_user_idx ON compliance_events(user_address, created_at DESC);
CREATE INDEX prediction_real_stakes_idx ON prediction_bets(user_address, created_at) WHERE account_mode = 'REAL';
