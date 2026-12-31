-- Previously seeded examples remain available in development and staging.
ALTER TABLE prediction_markets ADD COLUMN is_example BOOLEAN NOT NULL DEFAULT false;
UPDATE prediction_markets SET is_example = true
WHERE title LIKE 'Example · %' AND real_enabled = false;
ALTER TABLE prediction_markets ADD CONSTRAINT example_markets_are_demo_only
  CHECK (NOT is_example OR NOT real_enabled);
CREATE INDEX prediction_bets_discovery_idx
  ON prediction_bets (market_id, account_mode, created_at);
CREATE INDEX prediction_bets_demo_activity_idx
  ON prediction_bets (created_at DESC) WHERE account_mode = 'DEMO';
