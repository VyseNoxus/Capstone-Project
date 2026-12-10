-- Recurring evidence: each evidence record becomes a standing requirement ("Firewall logs, yearly,
-- IT Ops") and each period it covers ("Apr 2025 - Mar 2026") is a row here, with its own file and
-- submission details. Submitted periods are kept as history; at most one period is open at a time.

CREATE TABLE IF NOT EXISTS evidence_periods (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    evidence_id UUID NOT NULL REFERENCES evidence(id) ON DELETE CASCADE,
    period_start DATE,
    period_end DATE,
    due_date DATE,
    status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'submitted')),
    submitted_at TIMESTAMP WITH TIME ZONE,
    submitted_by UUID REFERENCES users(id) ON DELETE SET NULL,
    submitted_by_name VARCHAR(255),
    file_path TEXT,
    file_name VARCHAR(255),
    file_size INTEGER,
    file_mime_type VARCHAR(100),
    external_link TEXT,
    document_id UUID REFERENCES documents(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CHECK (period_end IS NULL OR period_start IS NULL OR period_end >= period_start)
);
CREATE INDEX IF NOT EXISTS idx_evidence_periods_evidence ON evidence_periods(evidence_id, period_end);
CREATE UNIQUE INDEX IF NOT EXISTS uq_evidence_periods_one_open ON evidence_periods(evidence_id) WHERE status = 'pending';

-- Standard frequency keys: monthly, quarterly, semi_annually, annually, ad_hoc (or NULL = one-off).
UPDATE evidence SET refresh_frequency = CASE
    WHEN refresh_frequency IS NULL OR btrim(refresh_frequency) = '' THEN NULL
    WHEN lower(refresh_frequency) LIKE 'month%' THEN 'monthly'
    WHEN lower(refresh_frequency) LIKE 'quarter%' THEN 'quarterly'
    WHEN lower(refresh_frequency) LIKE 'semi%' OR lower(refresh_frequency) LIKE 'half%' OR lower(refresh_frequency) LIKE 'bi-annual%' THEN 'semi_annually'
    WHEN lower(refresh_frequency) LIKE 'annual%' OR lower(refresh_frequency) LIKE 'year%' THEN 'annually'
    ELSE 'ad_hoc' END;

-- Backfill: every existing record becomes one submitted period holding what it has today...
INSERT INTO evidence_periods (evidence_id, period_start, period_end, due_date, status, submitted_at, submitted_by,
    submitted_by_name, file_path, file_name, file_size, file_mime_type, external_link, document_id, notes, created_at)
SELECT e.id,
       COALESCE(e.valid_from, e.collection_date, e.evidence_date),
       GREATEST(COALESCE(e.valid_until, e.collection_date, e.evidence_date), COALESCE(e.valid_from, e.collection_date, e.evidence_date)),
       NULL, 'submitted',
       COALESCE(e.collection_date, e.evidence_date)::timestamptz, e.owner_id, e.owner,
       e.file_path, e.file_name, e.file_size, e.file_mime_type, e.external_link, e.document_id,
       'Carried over from the evidence register before recurring periods were introduced.', e.created_at
FROM evidence e
WHERE NOT EXISTS (SELECT 1 FROM evidence_periods p WHERE p.evidence_id = e.id);

-- ...and, when a next refresh date was set, an open period due on that date.
INSERT INTO evidence_periods (evidence_id, period_start, period_end, due_date, status)
SELECT e.id,
       LEAST(p.period_end + 1, e.next_refresh_date),
       e.next_refresh_date,
       e.next_refresh_date,
       'pending'
FROM evidence e
JOIN evidence_periods p ON p.evidence_id = e.id AND p.status = 'submitted'
WHERE e.next_refresh_date IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM evidence_periods q WHERE q.evidence_id = e.id AND q.status = 'pending');

-- One status per evidence requirement, used by the register, controls and clauses alike.
--   overdue     an open period is past its due date
--   awaiting    nothing has been submitted yet
--   due_soon    the open period is due within 30 days (the last submission still counts)
--   up_to_date  the last submission covers today
CREATE OR REPLACE VIEW evidence_status_v AS
SELECT e.id AS evidence_id,
       open_p.id AS open_period_id,
       open_p.period_start AS open_period_start,
       open_p.period_end AS open_period_end,
       open_p.due_date AS open_due_date,
       last_p.id AS last_period_id,
       last_p.period_start AS last_period_start,
       last_p.period_end AS last_period_end,
       last_p.submitted_at AS last_submitted_at,
       last_p.submitted_by_name AS last_submitted_by,
       COALESCE(counts.submitted, 0) AS submitted_count,
       CASE
         WHEN e.is_archived THEN 'archived'
         WHEN open_p.due_date IS NOT NULL AND open_p.due_date < CURRENT_DATE THEN 'overdue'
         WHEN last_p.id IS NULL THEN 'awaiting'
         WHEN open_p.due_date IS NOT NULL AND open_p.due_date <= CURRENT_DATE + 30 THEN 'due_soon'
         ELSE 'up_to_date'
       END AS status
FROM evidence e
LEFT JOIN LATERAL (
    SELECT p.* FROM evidence_periods p WHERE p.evidence_id = e.id AND p.status = 'pending'
    ORDER BY p.due_date NULLS LAST LIMIT 1) open_p ON TRUE
LEFT JOIN LATERAL (
    SELECT p.* FROM evidence_periods p WHERE p.evidence_id = e.id AND p.status = 'submitted'
    ORDER BY p.period_end DESC NULLS LAST, p.submitted_at DESC NULLS LAST LIMIT 1) last_p ON TRUE
LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS submitted FROM evidence_periods p WHERE p.evidence_id = e.id AND p.status = 'submitted') counts ON TRUE;

-- Evidence that supports each clause: uploaded on the clause directly, or linked to a control that
-- is mapped (approved) to the clause.
CREATE OR REPLACE VIEW clause_evidence_v AS
SELECT e.requirement_id, e.id AS evidence_id, NULL::uuid AS via_control_id
FROM evidence e
WHERE e.requirement_id IS NOT NULL
UNION
SELECT crl.framework_requirement_id, cel.evidence_id, cel.control_id
FROM control_requirement_links crl
JOIN control_evidence_links cel ON cel.control_id = crl.control_id
WHERE crl.mapping_status = 'approved';
