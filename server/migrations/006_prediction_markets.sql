CREATE TABLE prediction_wallets (
  user_address TEXT PRIMARY KEY REFERENCES users(address) ON DELETE CASCADE,
  balance_kobo BIGINT NOT NULL CHECK (balance_kobo >= 0)
);
CREATE TABLE prediction_markets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  closes_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','TRUE','FALSE','VOID')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE prediction_bets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id UUID NOT NULL REFERENCES prediction_markets(id),
  user_address TEXT NOT NULL REFERENCES users(address),
  choice BOOLEAN NOT NULL,
  stake_kobo BIGINT NOT NULL CHECK (stake_kobo = 100000),
  payout_kobo BIGINT NOT NULL DEFAULT 0 CHECK (payout_kobo >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (market_id, user_address)
);
CREATE TABLE prediction_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_address TEXT NOT NULL REFERENCES users(address),
  amount_kobo BIGINT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('DEMO_CREDIT','STAKE','PAYOUT','REFUND')),
  bet_id UUID REFERENCES prediction_bets(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX prediction_bets_user_idx ON prediction_bets(user_address, created_at DESC);
INSERT INTO prediction_markets (title, description, category, closes_at) VALUES
 ('Example · Will Nigeria win its next senior men’s football match?', 'Illustrative market. Resolve True if Nigeria wins its next senior men’s international match after the closing time. Use the official match result. Void if the match is cancelled.', 'Sports', now() + interval '7 days'),
 ('Example · Will the next Apple keynote announce an iPhone?', 'Illustrative market. Resolve True if Apple announces an iPhone at its next keynote after the closing time. Use Apple’s official event announcement. Void if no keynote occurs within 90 days.', 'Technology', now() + interval '14 days'),
 ('Example · Will Lagos record rain on the day after closing?', 'Illustrative market. Resolve True if NiMet records rainfall in Lagos on the calendar day following the closing date in Lagos. Void if official observations are unavailable.', 'Weather', now() + interval '5 days');
