-- 027: Organisation-wide settings that administrators change in the app, stored as key -> JSON value.
--   * compliance_target_percentage: the compliance target shown on the Executive Overview
--     (headline tile status and the target line on each framework's bar). Default 80.

CREATE TABLE IF NOT EXISTS app_settings (
    key VARCHAR(100) PRIMARY KEY,
    value JSONB NOT NULL,
    description TEXT,
    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO app_settings (key, value, description)
VALUES ('compliance_target_percentage', '80'::jsonb, 'Compliance target (%) shown on the Executive Overview.')
ON CONFLICT (key) DO NOTHING;
