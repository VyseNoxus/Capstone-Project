CREATE TABLE IF NOT EXISTS governance_activity_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    activity_id UUID NOT NULL REFERENCES governance_activities(id) ON DELETE CASCADE,
    entity_type VARCHAR(80) NOT NULL CHECK (entity_type IN (
        'audit', 'risk', 'risk_deviation', 'document', 'framework',
        'framework_requirement', 'compliance_assessment', 'control', 'evidence'
    )),
    entity_id UUID NOT NULL,
    relationship_type VARCHAR(30) NOT NULL DEFAULT 'primary'
        CHECK (relationship_type IN ('primary', 'supporting', 'related')),
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (activity_id, entity_type, entity_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_gov_activity_links_primary
    ON governance_activity_links(activity_id)
    WHERE relationship_type = 'primary';

CREATE INDEX IF NOT EXISTS idx_gov_activity_links_entity
    ON governance_activity_links(entity_type, entity_id);

INSERT INTO governance_activity_links (activity_id, entity_type, entity_id, relationship_type)
SELECT id, 'audit', related_audit_id, 'primary'
FROM governance_activities
WHERE related_audit_id IS NOT NULL
ON CONFLICT (activity_id, entity_type, entity_id) DO NOTHING;

INSERT INTO governance_activity_links (activity_id, entity_type, entity_id, relationship_type)
SELECT ga.id, 'document', ga.related_document_id,
       CASE WHEN EXISTS (
           SELECT 1 FROM governance_activity_links gal
           WHERE gal.activity_id = ga.id AND gal.relationship_type = 'primary'
       ) THEN 'related' ELSE 'primary' END
FROM governance_activities ga
WHERE ga.related_document_id IS NOT NULL
ON CONFLICT (activity_id, entity_type, entity_id) DO NOTHING;