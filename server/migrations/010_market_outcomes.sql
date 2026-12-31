ALTER TABLE prediction_markets ADD COLUMN market_type TEXT NOT NULL DEFAULT 'BINARY' CHECK (market_type IN ('BINARY','CUSTOM'));
ALTER TABLE prediction_markets DROP CONSTRAINT prediction_markets_status_check;
ALTER TABLE prediction_markets ADD CHECK (status IN ('OPEN','TRUE','FALSE','VOID','RESOLVED'));
CREATE TABLE prediction_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id UUID NOT NULL REFERENCES prediction_markets(id) ON DELETE CASCADE,
  label TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 60),
  position INTEGER NOT NULL CHECK (position >= 0),
  UNIQUE (market_id, id),
  UNIQUE (market_id, position)
);
CREATE UNIQUE INDEX prediction_options_label_idx ON prediction_options(market_id, lower(label));
ALTER TABLE prediction_markets ADD COLUMN resolved_option_id UUID;
ALTER TABLE prediction_markets ADD FOREIGN KEY (id, resolved_option_id) REFERENCES prediction_options(market_id, id);
ALTER TABLE prediction_bets ALTER COLUMN choice DROP NOT NULL;
ALTER TABLE prediction_bets ADD COLUMN option_id UUID;
ALTER TABLE prediction_bets ADD FOREIGN KEY (market_id, option_id) REFERENCES prediction_options(market_id, id);
ALTER TABLE prediction_bets ADD CHECK ((choice IS NOT NULL AND option_id IS NULL) OR (choice IS NULL AND option_id IS NOT NULL));
CREATE INDEX prediction_bets_option_idx ON prediction_bets(market_id, account_mode, option_id);
WITH market AS (
  INSERT INTO prediction_markets (title, description, category, closes_at, market_type)
  VALUES ('Example · Who wins the exhibition debate?',
    'Illustrative market. Resolve to the announced winner of the fictional exhibition debate. Select Draw if the judges declare a tie. Void if the event is cancelled.',
    'Other', now() + interval '30 days', 'CUSTOM') RETURNING id
)
INSERT INTO prediction_options (market_id, label, position)
SELECT market.id, options.label, options.position FROM market
CROSS JOIN (VALUES ('Ada',0),('Bayo',1),('Draw',2)) AS options(label,position);
