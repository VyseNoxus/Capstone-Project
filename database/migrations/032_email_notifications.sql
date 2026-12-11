-- 032: Email notifications.
--   email_outbox       every email the platform sends. Emails are queued here and a background worker
--                      sends them, retrying failures, so a mail server problem never breaks a save.
--                      dedupe_key stops the same email (e.g. one person's digest for one day) twice.
--   email_digest_runs  the days the daily reminder digest has run, so it runs once a day.
--   app_settings       'email_notifications': on/off, reminder days, mailboxes, test redirect.
--                      Mail server credentials are never stored here; they come from the environment.

CREATE TABLE IF NOT EXISTS email_outbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kind VARCHAR(30) NOT NULL,                         -- digest, test, event
    dedupe_key VARCHAR(255) UNIQUE,
    to_addresses TEXT[] NOT NULL,
    cc_addresses TEXT[] NOT NULL DEFAULT '{}',
    subject VARCHAR(255) NOT NULL,
    html_body TEXT NOT NULL,
    text_body TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_error TEXT,
    delivered_to TEXT[],                               -- where it actually went (differs when redirected for testing)
    transport VARCHAR(20),
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    sent_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_email_outbox_pending ON email_outbox (next_attempt_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_email_outbox_created ON email_outbox (created_at DESC);

CREATE TABLE IF NOT EXISTS email_digest_runs (
    run_date DATE PRIMARY KEY,
    started_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    finished_at TIMESTAMP WITH TIME ZONE,
    triggered_by VARCHAR(20) NOT NULL DEFAULT 'schedule',
    emails_queued INTEGER NOT NULL DEFAULT 0,
    items_included INTEGER NOT NULL DEFAULT 0,
    unrouted_items INTEGER NOT NULL DEFAULT 0
);

INSERT INTO app_settings (key, value, description)
VALUES ('email_notifications', jsonb_build_object(
    'enabled', false,
    'sender_name', 'GRC Platform',
    'grc_mailbox', '',
    'redirect_to', '',
    'send_time', '08:00',
    'time_zone', 'Asia/Singapore',
    'reminder_days', jsonb_build_array(30, 14, 7, 1),
    'overdue_every_days', 7,
    'app_url', 'http://localhost:3000',
    'bu_mailboxes', '[]'::jsonb
), 'Email notification settings (credentials come from the environment, never from here).')
ON CONFLICT (key) DO NOTHING;
