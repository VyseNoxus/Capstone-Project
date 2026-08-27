import fs from 'fs';
import path from 'path';
import pool, { query } from './index';

export const runClean = async (): Promise<void> => {
  console.log('--- Cleaning/Truncating Demo Records from Database ---');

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

  const cleanFile = path.join(seedDir, 'clean_data.sql');
  if (!fs.existsSync(cleanFile)) {
    throw new Error(`Clean SQL file not found: ${cleanFile}`);
  }

  console.log(`Executing clean SQL: ${cleanFile}`);
  const sql = fs.readFileSync(cleanFile, 'utf8');
  await query(sql);

  console.log('✓ Database cleaned successfully. All demo records removed.');
};

if (require.main === module) {
  runClean()
    .then(() => pool.end())
    .catch((err) => {
      console.error('Database clean failed:', err);
      process.exit(1);
    });
}
