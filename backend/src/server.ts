import app from './app';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import pool, { query } from './db';
import { runMigrations } from './db/migrate';
import { runSeed } from './db/seed';
import { RiskScoringService } from './services/riskScoringService';
import { startEmailScheduler, stopEmailScheduler } from './services/emailService';

dotenv.config();

const PORT = parseInt(process.env.PORT || '5000', 10);
const isDemoMode = process.env.DEMO_MODE === 'true';

const validateStartupConfiguration = (): void => {
  if (process.env.NODE_ENV !== 'development' && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)) {
    throw new Error('JWT_SECRET must be set to at least 32 characters outside development.');
  }
  if (isDemoMode && process.env.NODE_ENV !== 'development') {
    throw new Error('DEMO_MODE may only be enabled in development.');
  }
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const ensureDefaultUsers = async (): Promise<void> => {
  const defaultPassword = process.env.DEFAULT_SEED_PASSWORD || 'Password123!';
  const salt = bcrypt.genSaltSync(10);
  const passwordHash = bcrypt.hashSync(defaultPassword, salt);

  const defaultUsers = [
    {
      id: '11111111-1111-1111-1111-111111111111',
      email: 'admin@grc.local',
      full_name: 'Alex Chen (Admin)',
      role: 'admin',
      department: 'Information Security',
      title: 'Chief Information Security Officer'
    },
    {
      id: '22222222-2222-2222-2222-222222222222',
      email: 'grc@grc.local',
      full_name: 'Sarah Jenkins (GRC Lead)',
      role: 'grc_user',
      department: 'Cybersecurity Governance',
      title: 'Senior GRC Manager'
    },
    {
      id: '33333333-3333-3333-3333-333333333333',
      email: 'bu@grc.local',
      full_name: 'David Kumar (BU Lead)',
      role: 'bu_user',
      department: 'Enterprise Infrastructure & Cloud',
      title: 'Lead Cloud Solutions Architect'
    },
    {
      id: '44444444-4444-4444-4444-444444444444',
      email: 'viewer@grc.local',
      full_name: 'Rachel Wong (Auditor)',
      role: 'viewer',
      department: 'Internal Audit',
      title: 'Lead IT Compliance Auditor'
    }
  ];

  for (const u of defaultUsers) {
    await query(`
      INSERT INTO users (id, email, password_hash, full_name, role, department, title, is_active)
      VALUES ($1, $2, $3, $4, $5, $6, $7, true)
      ON CONFLICT (email) DO UPDATE 
      SET password_hash = $3, 
          is_active = true,
          full_name = $4,
          role = $5
    `, [u.id, u.email, passwordHash, u.full_name, u.role, u.department, u.title]);
  }

  // Ensure default active scoring matrix is available for risk calculations
  await query(`
    INSERT INTO risk_scoring_matrices (
      id, name, is_active, likelihood_levels, impact_levels, calculation_method, score_thresholds, rating_labels, matrix_grid
    ) VALUES (
      '55555555-5555-5555-5555-555555555555',
      'Standard Enterprise 5x5 Matrix',
      TRUE,
      '[
        {"level": 1, "label": "Rare", "description": "Highly unlikely (< 5%)"},
        {"level": 2, "label": "Unlikely", "description": "Unlikely (5% - 20%)"},
        {"level": 3, "label": "Possible", "description": "Possible (20% - 50%)"},
        {"level": 4, "label": "Likely", "description": "Likely (50% - 80%)"},
        {"level": 5, "label": "Almost Certain", "description": "Almost certain (> 80%)"}
      ]'::jsonb,
      '[
        {"level": 1, "label": "Insignificant", "description": "Negligible impact"},
        {"level": 2, "label": "Minor", "description": "Minor impact"},
        {"level": 3, "label": "Moderate", "description": "Moderate impact"},
        {"level": 4, "label": "Major", "description": "Major impact"},
        {"level": 5, "label": "Catastrophic", "description": "Catastrophic impact"}
      ]'::jsonb,
      'multiplication',
      '{"low": [1, 4], "medium": [5, 9], "high": [10, 19], "critical": [20, 25]}'::jsonb,
      '{"low": "Low", "medium": "Medium", "high": "High", "critical": "Critical"}'::jsonb,
      '[
        ["low", "low", "medium", "medium", "high"],
        ["low", "low", "medium", "high", "high"],
        ["medium", "medium", "high", "high", "critical"],
        ["medium", "high", "high", "critical", "critical"],
        ["high", "high", "critical", "critical", "critical"]
      ]'::jsonb
    )
    ON CONFLICT (id) DO NOTHING
  `);

  console.log('✓ Default platform accounts verified (Password: ' + defaultPassword + ')');
};

const initializeDatabase = async (maxRetries = 10, delay = 2000): Promise<void> => {
  let attempts = 0;
  while (attempts < maxRetries) {
    try {
      attempts++;
      console.log(`Checking PostgreSQL connection (Attempt ${attempts}/${maxRetries})...`);
      await query('SELECT 1');
      console.log('✓ PostgreSQL connected successfully.');

      // Auto-run migrations if enabled
      if (process.env.AUTO_MIGRATE !== 'false') {
        await runMigrations();
      }

      if (isDemoMode) {
        await ensureDefaultUsers();
      } else {
        console.log('DEMO_MODE is disabled. Demo accounts will not be created or reset.');
      }

      // Check if demo seed data should run (only when AUTO_SEED is explicitly set to 'true')
      if (process.env.AUTO_SEED === 'true') {
        // Seed only a genuinely empty database: one module being cleared (e.g. all risks deleted
        // before an Excel import) must not trigger a full demo re-seed.
        const dataCheck = await query(`
          SELECT (EXISTS (SELECT 1 FROM risks)
               OR EXISTS (SELECT 1 FROM risk_assessment_exercises)
               OR EXISTS (SELECT 1 FROM audits)
               OR EXISTS (SELECT 1 FROM frameworks)
               OR EXISTS (SELECT 1 FROM documents)) AS has_data
        `);
        if (!dataCheck.rows[0]?.has_data) {
          console.log('AUTO_SEED=true. Populating initial demo records...');
          await runSeed();
        } else {
          console.log('Database already has records. Skipping auto-seed.');
        }
      } else {
        console.log('AUTO_SEED is disabled. Clean database ready for manual entry.');
      }

      // Keep stored risk scores in step with the active scoring matrix (e.g. after a migration
      // changes how scores are calculated).
      const rescored = await RiskScoringService.recalculateAll();
      if (rescored > 0) console.log(`Re-scored ${rescored} risk record(s) with the active scoring matrix.`);

      return;
    } catch (err: any) {
      console.warn(`PostgreSQL connection failed: ${err.message}. Retrying in ${delay}ms...`);
      if (attempts >= maxRetries) {
        throw new Error(`Could not connect to PostgreSQL after ${maxRetries} attempts.`);
      }
      await wait(delay);
    }
  }
};

const startServer = async () => {
  try {
    validateStartupConfiguration();
    await initializeDatabase();

    const server = app.listen(PORT, '0.0.0.0', () => {
      console.log(`===================================================`);
      console.log(`  Cybersecurity GRC Platform API Server Running`);
      console.log(`  Port: http://localhost:${PORT}`);
      console.log(`  Health: http://localhost:${PORT}/health`);
      console.log(`  Environment: ${process.env.NODE_ENV || 'development'}`);
      console.log(`===================================================`);
    });
    // Sends queued email and runs the daily reminder digest (see services/emailService.ts).
    startEmailScheduler();

    const shutdown = async () => {
      console.log('Received shutdown signal. Closing server and database pool...');
      stopEmailScheduler();
      server.close(async () => {
        await pool.end();
        console.log('Server and database pool closed cleanly.');
        process.exit(0);
      });
    };

    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  } catch (error) {
    console.error('Server startup failed:', error);
    process.exit(1);
  }
};

startServer();
