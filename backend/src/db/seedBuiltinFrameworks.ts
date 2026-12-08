import fs from 'fs';
import path from 'path';
import pool, { withTransaction } from './index';

interface ManifestGuidance {
  source_standard: string;
  guidance_reference: string;
  guidance_type: string;
  text: string;
  source_page?: number | null;
}

interface ManifestRequirement {
  clause_number: string;
  title: string;
  description: string;
  requirement_statement?: string | null;
  objective?: string | null;
  purpose?: string | null;
  attributes?: Record<string, string[]>;
  category?: string;
  subcategory?: string;
  section_reference?: string;
  section_title?: string;
  requirement_level?: number;
  requirement_type?: string;
  is_assessable?: boolean;
  parent_clause?: string | null;
  source_page?: number | null;
  guidance?: ManifestGuidance[];
}

interface BuiltInFramework {
  code: string;
  name: string;
  version: string;
  description?: string;
  category?: string;
  authority_body?: string;
  jurisdiction?: string;
  framework_type?: string;
  source_url?: string;
  requirements?: ManifestRequirement[];
}

const loadManifest = (): { frameworks: BuiltInFramework[] } => {
  const manifestCandidates = [
    path.resolve(__dirname, '../../../database/frameworks/builtin-frameworks.json'),
    path.resolve(__dirname, '../../database/frameworks/builtin-frameworks.json'),
    path.resolve(process.cwd(), 'database/frameworks/builtin-frameworks.json'),
    path.resolve(process.cwd(), '../database/frameworks/builtin-frameworks.json')
  ];
  const manifestPath = manifestCandidates.find(candidate => fs.existsSync(candidate));
  if (!manifestPath) {
    throw new Error(`Built-in framework manifest not found in: ${manifestCandidates.join(', ')}`);
  }
  return JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { frameworks: BuiltInFramework[] };
};

/**
 * Upsert the built-in frameworks and their structured requirements.
 *
 * - Requirements are keyed by (framework, clause_number), so existing assessments, evidence and
 *   mappings stay attached.
 * - Guidance sections from the manifest replace earlier guidance from the same standards (including
 *   the old single-blob rows); guidance from other sources is left alone.
 * - Records that are no longer in the dataset are NOT deleted (assessments, evidence and mappings
 *   cascade from them). They are marked `superseded` and non-assessable instead, which removes them
 *   from lists and compliance metrics while keeping their history.
 */
export const seedBuiltinFrameworks = async (): Promise<void> => {
  const manifest = loadManifest();

  for (const framework of manifest.frameworks) {
    await withTransaction(async client => {
      const frameworkResult = await client.query<{ id: string }>(`
        INSERT INTO frameworks (code, name, version, description, category, authority_body, jurisdiction, framework_type, source_url, source_type, is_verified, lifecycle_status, applicability_status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'builtin', TRUE, 'active', 'applicable')
        ON CONFLICT (code) DO UPDATE SET
          name = EXCLUDED.name, version = EXCLUDED.version, description = EXCLUDED.description,
          category = EXCLUDED.category, authority_body = EXCLUDED.authority_body,
          jurisdiction = EXCLUDED.jurisdiction, framework_type = EXCLUDED.framework_type,
          source_url = COALESCE(EXCLUDED.source_url, frameworks.source_url),
          source_type = 'builtin', is_verified = TRUE,
          lifecycle_status = CASE WHEN frameworks.code = 'ISO-IEC-27002-2022' THEN 'archived' ELSE 'active' END,
          applicability_status = CASE WHEN frameworks.code = 'ISO-IEC-27002-2022' THEN 'reference_only' ELSE 'applicable' END,
          updated_at = CURRENT_TIMESTAMP
        RETURNING id
      `, [framework.code, framework.name, framework.version, framework.description || null, framework.category || null,
        framework.authority_body || null, framework.jurisdiction || null, framework.framework_type || null, framework.source_url || null]);
      const frameworkId = frameworkResult.rows[0].id;

      const requirements = framework.requirements || [];
      const idByClause = new Map<string, string>();

      for (const [index, requirement] of requirements.entries()) {
        const statement = requirement.requirement_statement ?? null;
        const result = await client.query<{ id: string }>(`
          INSERT INTO framework_requirements (
            framework_id, clause_number, title, description, requirement_statement, objective, purpose, attributes,
            category, subcategory, sort_order, section_reference, section_title, requirement_level,
            requirement_type, is_assessable, source_page
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14, $15, $16, $17)
          ON CONFLICT (framework_id, clause_number) DO UPDATE SET
            title = EXCLUDED.title, description = EXCLUDED.description,
            requirement_statement = EXCLUDED.requirement_statement, objective = EXCLUDED.objective,
            purpose = EXCLUDED.purpose, attributes = EXCLUDED.attributes,
            category = EXCLUDED.category, subcategory = EXCLUDED.subcategory, sort_order = EXCLUDED.sort_order,
            section_reference = EXCLUDED.section_reference, section_title = EXCLUDED.section_title,
            requirement_level = EXCLUDED.requirement_level, requirement_type = EXCLUDED.requirement_type,
            is_assessable = EXCLUDED.is_assessable, source_page = EXCLUDED.source_page,
            updated_at = CURRENT_TIMESTAMP
          RETURNING id
        `, [frameworkId, requirement.clause_number, requirement.title, requirement.description || requirement.title, statement,
          requirement.objective ?? null, requirement.purpose ?? null, JSON.stringify(requirement.attributes || {}),
          requirement.category || null, requirement.subcategory || null, index + 1,
          requirement.section_reference || null, requirement.section_title || null,
          requirement.requirement_level || null, requirement.requirement_type || 'clause',
          requirement.is_assessable !== false, requirement.source_page ?? null]);
        idByClause.set(requirement.clause_number, result.rows[0].id);
      }

      // Hierarchy: link each record to its parent heading / objective.
      for (const requirement of requirements) {
        const parentId = requirement.parent_clause ? idByClause.get(requirement.parent_clause) : null;
        await client.query('UPDATE framework_requirements SET parent_requirement_id = $1 WHERE id = $2',
          [parentId || null, idByClause.get(requirement.clause_number)]);
      }

      // Typed guidance sections replace earlier guidance from the same standards.
      const managedStandards = [...new Set(requirements.flatMap(requirement => (requirement.guidance || []).map(section => section.source_standard)))];
      if (managedStandards.length > 0) {
        await client.query(`
          DELETE FROM framework_requirement_guidance
          WHERE source_standard = ANY($1::text[])
            AND requirement_id IN (SELECT id FROM framework_requirements WHERE framework_id = $2)
        `, [managedStandards, frameworkId]);
      }
      for (const requirement of requirements) {
        for (const section of requirement.guidance || []) {
          await client.query(`
            INSERT INTO framework_requirement_guidance (requirement_id, source_standard, guidance_reference, guidance_type, guidance_text, source_page)
            VALUES ($1, $2, $3, $4, $5, $6)
            ON CONFLICT (requirement_id, source_standard, guidance_reference, guidance_type) DO UPDATE SET
              guidance_text = EXCLUDED.guidance_text, source_page = EXCLUDED.source_page, updated_at = CURRENT_TIMESTAMP
          `, [idByClause.get(requirement.clause_number), section.source_standard, section.guidance_reference, section.guidance_type, section.text, section.source_page ?? null]);
        }
      }

      // Reconcile: anything the dataset no longer contains is retired, never deleted.
      const retired = await client.query(`
        UPDATE framework_requirements
        SET requirement_type = 'superseded', is_assessable = FALSE, updated_at = CURRENT_TIMESTAMP
        WHERE framework_id = $1 AND NOT (clause_number = ANY($2::text[])) AND requirement_type IS DISTINCT FROM 'superseded'
      `, [frameworkId, requirements.map(requirement => requirement.clause_number)]);

      console.log(`Seeded ${framework.code} with ${requirements.length} requirements${retired.rowCount ? `; retired ${retired.rowCount} superseded records` : ''}.`);
    });
  }
};

if (require.main === module) {
  seedBuiltinFrameworks()
    .then(() => pool.end())
    .catch(error => {
      console.error('Built-in framework seeding failed:', error);
      process.exit(1);
    });
}
