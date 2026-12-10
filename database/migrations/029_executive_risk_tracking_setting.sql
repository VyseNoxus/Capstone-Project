-- 029: Which risk ratings the Executive Overview's Risk headline counts.
--   executive_risk_min_rating = the lowest rating tracked; every rating above it is tracked too.
--   One of low / medium / medium_high / high / critical. Default 'high' (High and Critical).
INSERT INTO app_settings (key, value, description)
VALUES ('executive_risk_min_rating', '"high"'::jsonb, 'Lowest risk rating counted in the Executive Overview Risk headline.')
ON CONFLICT (key) DO NOTHING;
