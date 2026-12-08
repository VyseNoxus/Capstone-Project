import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import pool, { query } from './index';
import { seedBuiltinFrameworks } from './seedBuiltinFrameworks';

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

  // Built-in framework datasets are loaded by the single authoritative loader so the structured
  // fields, guidance sections and assessability flags are handled in one place.
  await seedBuiltinFrameworks();
  console.log('✓ Built-in framework datasets processed.');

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
