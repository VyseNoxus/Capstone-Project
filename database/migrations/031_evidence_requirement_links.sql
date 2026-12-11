-- Evidence can support several clauses directly, across frameworks, as well as through the
-- controls it proves. evidence.requirement_id stays as the clause the file was first uploaded on.

CREATE TABLE IF NOT EXISTS evidence_requirement_links (
    evidence_id UUID NOT NULL REFERENCES evidence(id) ON DELETE CASCADE,
    requirement_id UUID NOT NULL REFERENCES framework_requirements(id) ON DELETE CASCADE,
    linked_by UUID REFERENCES users(id) ON DELETE SET NULL,
    linked_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (evidence_id, requirement_id)
);

CREATE INDEX IF NOT EXISTS idx_evidence_requirement_links_requirement ON evidence_requirement_links(requirement_id);

-- Every clause upload so far becomes a direct link.
INSERT INTO evidence_requirement_links (evidence_id, requirement_id, linked_by, linked_at)
SELECT e.id, e.requirement_id, e.updated_by, COALESCE(e.created_at, CURRENT_TIMESTAMP)
FROM evidence e
WHERE e.requirement_id IS NOT NULL
ON CONFLICT DO NOTHING;

-- Evidence for a clause: linked directly (or uploaded on it), or proving a control mapped to it.
CREATE OR REPLACE VIEW clause_evidence_v AS
SELECT e.requirement_id, e.id AS evidence_id, NULL::uuid AS via_control_id
FROM evidence e
WHERE e.requirement_id IS NOT NULL
UNION
SELECT erl.requirement_id, erl.evidence_id, NULL::uuid
FROM evidence_requirement_links erl
UNION
SELECT crl.framework_requirement_id, cel.evidence_id, cel.control_id
FROM control_requirement_links crl
JOIN control_evidence_links cel ON cel.control_id = crl.control_id
WHERE crl.mapping_status = 'approved';
