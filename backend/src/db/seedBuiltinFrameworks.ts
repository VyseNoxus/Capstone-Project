import fs from 'fs';
import path from 'path';
import pool, { query } from './index';

interface BuiltInFramework {
  code: string;
  name: string;
  version: string;
  description?: string;
  category?: string;
  authority_body?: string;
  jurisdiction?: string;
  framework_type?: string;
  requirements?: Array<{
    clause_number: string;
    title: string;
    description: string;
    category?: string;
    subcategory?: string;
    section_reference?: string;
    section_title?: string;
    requirement_level?: number;
    requirement_type?: string;
  }>;
}

export const seedBuiltinFrameworks = async (): Promise<void> => {
  const manifestCandidates = [
    path.resolve(__dirname, '../../../database/frameworks/builtin-frameworks.json'),
    path.resolve(__dirname, '../../database/frameworks/builtin-frameworks.json'),
    path.resolve(process.cwd(), 'database/frameworks/builtin-frameworks.json')
  ];
  const manifestPath = manifestCandidates.find(candidate => fs.existsSync(candidate));
  if (!manifestPath) {
    throw new Error(`Built-in framework manifest not found in: ${manifestCandidates.join(', ')}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { frameworks: BuiltInFramework[] };

  for (const framework of manifest.frameworks) {
    const frameworkResult = await query<{ id: string }>(`
      INSERT INTO frameworks (code, name, version, description, category, authority_body, jurisdiction, framework_type, source_type, is_verified, lifecycle_status, applicability_status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'builtin', TRUE, 'active', 'applicable')
      ON CONFLICT (code) DO UPDATE SET
        name = EXCLUDED.name, version = EXCLUDED.version, description = EXCLUDED.description,
        category = EXCLUDED.category, authority_body = EXCLUDED.authority_body,
        jurisdiction = EXCLUDED.jurisdiction, framework_type = EXCLUDED.framework_type,
        source_type = 'builtin', is_verified = TRUE,
        lifecycle_status = CASE WHEN frameworks.code = 'ISO-IEC-27002-2022' THEN 'archived' ELSE 'active' END,
        applicability_status = CASE WHEN frameworks.code = 'ISO-IEC-27002-2022' THEN 'reference_only' ELSE 'applicable' END,
        updated_at = CURRENT_TIMESTAMP
      RETURNING id
    `, [framework.code, framework.name, framework.version, framework.description || null, framework.category || null,
      framework.authority_body || null, framework.jurisdiction || null, framework.framework_type || null]);

    for (const [index, requirement] of (framework.requirements || []).entries()) {
      await query(`
        INSERT INTO framework_requirements (framework_id, clause_number, title, description, category, subcategory, sort_order, section_reference, section_title, requirement_level, requirement_type)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        ON CONFLICT (framework_id, clause_number) DO UPDATE SET
          title = EXCLUDED.title, description = EXCLUDED.description, category = EXCLUDED.category,
          subcategory = EXCLUDED.subcategory, sort_order = EXCLUDED.sort_order,
          section_reference = EXCLUDED.section_reference, section_title = EXCLUDED.section_title,
          requirement_level = EXCLUDED.requirement_level, requirement_type = EXCLUDED.requirement_type,
          updated_at = CURRENT_TIMESTAMP
      `, [frameworkResult.rows[0].id, requirement.clause_number, requirement.title, requirement.description,
        requirement.category || null, requirement.subcategory || null, index + 1,
        requirement.section_reference || null, requirement.section_title || null,
        requirement.requirement_level || null, requirement.requirement_type || null]);
    }
    console.log(`Seeded ${framework.code} with ${framework.requirements?.length || 0} requirements.`);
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