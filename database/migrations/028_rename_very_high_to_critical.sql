-- Rename the top risk rating band from "Very High" to "Critical".
-- The stored key was always 'critical'; only the display label changes. Matrices whose label
-- was customised to something else are left alone. Excel import still accepts "Very High".
UPDATE risk_scoring_matrices
SET rating_labels = jsonb_set(rating_labels, '{critical}', '"Critical"'::jsonb)
WHERE rating_labels ->> 'critical' = 'Very High';
