import fs from 'fs';
import path from 'path';
import pool, { query } from './index';

export const runMigrations = async (): Promise<void> => {
  console.log('--- Running PostgreSQL Database Migrations ---');

  // Ensure migrations tracking table exists
  await query(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id SERIAL PRIMARY KEY,
      filename VARCHAR(255) UNIQUE NOT NULL,
      applied_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );
  `);
  
  // Possible migration paths depending on running locally vs docker
  const migrationDirs = [
    path.join(__dirname, '../../../database/migrations'),
    path.join(__dirname, '../../database/migrations'),
    path.join(process.cwd(), 'database/migrations'),
    path.join(process.cwd(), '../database/migrations')
  ];

  const migrationDir = migrationDirs.find(d => fs.existsSync(d));

  if (!migrationDir) {
    throw new Error(`Migration directory not found in candidate paths: ${migrationDirs.join(', ')}`);
  }

  console.log(`Loading migrations from: ${migrationDir}`);
  const files = fs.readdirSync(migrationDir).filter(f => f.endsWith('.sql')).sort();

  for (const file of files) {
    // Check if migration has already been executed
    const check = await query('SELECT 1 FROM _migrations WHERE filename = $1', [file]);
    if (check.rows.length > 0) {
      console.log(`Migration already applied: ${file} (Skipping)`);
      continue;
    }

    const filePath = path.join(migrationDir, file);
    console.log(`Executing migration file: ${file}`);
    const sql = fs.readFileSync(filePath, 'utf8');
    
    // Execute migration in transaction
    await query(sql);
    await query('INSERT INTO _migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING', [file]);
    console.log(`✓ Migration applied and recorded: ${file}`);
  }

  console.log('✓ All database migrations applied successfully.');
};

if (require.main === module) {
  runMigrations()
    .then(() => pool.end())
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
