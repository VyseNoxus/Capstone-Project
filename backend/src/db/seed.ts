import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import pool, { query } from './index';

export const runSeed = async (): Promise<void> => {
  console.log('--- Seeding PostgreSQL Database with Demo Records ---');

  const seedDirs = [
    path.join(__dirname, '../../../database/seeds'),
    path.join(__dirname, '../../database/seeds'),
    path.join(process.cwd(), 'database/seeds'),
    path.join(process.cwd(), '../database/seeds')
  ];

  const seedDir = seedDirs.find(d => fs.existsSync(d));

  if (!seedDir) {
    throw new Error(`Seed directory not found in candidate paths: ${seedDirs.join(', ')}`);
  }

  const seedFile = path.join(seedDir, '01_realistic_demo_seed.sql');
  if (!fs.existsSync(seedFile)) {
    throw new Error(`Seed file not found: ${seedFile}`);
  }

  console.log(`Executing seed SQL: ${seedFile}`);
  const sql = fs.readFileSync(seedFile, 'utf8');
  await query(sql);

  // Ensure standard password hash for all demo users
  const defaultPassword = process.env.DEFAULT_SEED_PASSWORD || 'Password123!';
  const salt = bcrypt.genSaltSync(10);
  const passwordHash = bcrypt.hashSync(defaultPassword, salt);

  await query('UPDATE users SET password_hash = $1', [passwordHash]);

  const builtInDatasetPath = path.join(seedDir, '../frameworks/builtin-frameworks.json');
  if (fs.existsSync(builtInDatasetPath)) {
    const builtInData = JSON.parse(fs.readFileSync(builtInDatasetPath, 'utf8')) as {
      frameworks?: Array<{
        code: string;
        name: string;
        version: string;
        description?: string;
        category?: string;
        authority_body?: string;
        jurisdiction?: string;
        framework_type?: string;
        source_url?: string;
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
      }>;
    };

    for (const dataset of builtInData.frameworks || []) {
      const frameworkResult = await query<{ id: string }>(`
        INSERT INTO frameworks (code, name, version, description, category, authority_body, jurisdiction, framework_type, source_url, source_type, is_verified, lifecycle_status, applicability_status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'builtin', TRUE, 'active', 'applicable')
        ON CONFLICT (code) DO UPDATE SET
          name = EXCLUDED.name, version = EXCLUDED.version, description = EXCLUDED.description,
          category = EXCLUDED.category, authority_body = EXCLUDED.authority_body,
          jurisdiction = EXCLUDED.jurisdiction, framework_type = EXCLUDED.framework_type,
          source_url = EXCLUDED.source_url, source_type = 'builtin', is_verified = TRUE,
          lifecycle_status = 'active', updated_at = CURRENT_TIMESTAMP
        RETURNING id
      `, [dataset.code, dataset.name, dataset.version, dataset.description || null, dataset.category || null,
        dataset.authority_body || null, dataset.jurisdiction || null, dataset.framework_type || null, dataset.source_url || null]);

      for (const [index, requirement] of (dataset.requirements || []).entries()) {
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
    }
    console.log('✓ Built-in framework datasets processed.');
  }

  console.log(`✓ Database demo seed data loaded successfully. Default password: ${defaultPassword}`);
};

if (require.main === module) {
  runSeed()
    .then(() => pool.end())
    .catch((err) => {
      console.error('Seeding failed:', err);
      process.exit(1);
    });
}
