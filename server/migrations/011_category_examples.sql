-- Illustrative, demo-only markets for browsing the category filters.
WITH examples(title, description, category, labels) AS (VALUES
  ('Example · Which model leads the AI demo challenge?', 'Use the fictional challenge leaderboard at closing. Void if the challenge is cancelled.', 'AI', ARRAY['Model A','Model B','Model C']),
  ('Example · Which company wins the innovation showcase?', 'Use the announced winner in the fictional showcase results. Void if no result is published.', 'Companies', ARRAY['Northstar Labs','Cedar Works','Meridian Tech']),
  ('Example · Which share leads the sample index?', 'Use the fictional index closing bulletin and select the share with the highest return. Void if no bulletin is published.', 'Shares', ARRAY['Cedar','Meridian','Northstar']),
  ('Example · Which asset leads the crypto sample index?', 'Use the fictional index closing bulletin and select the asset with the highest return. Void if no bulletin is published.', 'Crypto', ARRAY['Asset A','Asset B','Asset C']),
  ('Example · Who wins the mock election?', 'Use the announced result of the fictional election exercise. Void if the exercise is cancelled.', 'Politics', ARRAY['Candidate A','Candidate B','Tie']),
  ('Example · Which experiment wins the science fair?', 'Use the judges result for the fictional science fair. Void if the event is cancelled.', 'Science', ARRAY['Water project','Solar project','Materials project']),
  ('Example · Which film wins the sample festival?', 'Use the announced winner of the fictional festival. Void if the festival is cancelled.', 'Entertainment', ARRAY['Film A','Film B','Film C']),
  ('Example · Which business wins the pitch final?', 'Use the announced winner of the fictional pitch final. Void if the event is cancelled.', 'Business', ARRAY['Team A','Team B'])
), markets AS (
  INSERT INTO prediction_markets (title,description,category,closes_at,market_type)
  SELECT title,description,category,now()+interval '45 days','CUSTOM' FROM examples
  RETURNING id,title
)
INSERT INTO prediction_options (market_id,label,position)
SELECT m.id, option.label, (option.ordinality-1)::integer
FROM markets m JOIN examples e ON e.title=m.title
CROSS JOIN LATERAL unnest(e.labels) WITH ORDINALITY AS option(label,ordinality);
