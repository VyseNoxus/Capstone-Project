import { query } from '../db';
import { logAuditTrail } from '../middleware/audit';
import { RISK_RATINGS, RiskRating } from '../types';

/**
 * Organisation-wide settings (table app_settings, migration 027). Each key has a default and a
 * validator, so a missing row or a bad value never breaks the pages that read it.
 */
interface SettingDefinition<T> {
  default: T;
  label: string;
  parse: (value: unknown) => T;
}

const fail = (message: string) => Object.assign(new Error(message), { statusCode: 400 });

export const SETTINGS = {
  compliance_target_percentage: {
    default: 80,
    label: 'Compliance target (%)',
    parse: (value: unknown) => {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > 100) throw fail('The compliance target must be a whole number from 1 to 100.');
      return n;
    },
  } as SettingDefinition<number>,
  // Lowest risk rating the Executive Overview's Risk headline counts; every rating above it is counted too
  // (e.g. 'medium' tracks Medium, Medium High, High and Critical).
  executive_risk_min_rating: {
    default: 'high',
    label: 'Executive Overview: lowest risk rating tracked',
    parse: (value: unknown) => {
      if (typeof value !== 'string' || !(RISK_RATINGS as readonly string[]).includes(value)) {
        throw fail(`The tracked rating must be one of: ${RISK_RATINGS.join(', ')}.`);
      }
      return value as RiskRating;
    },
  } as SettingDefinition<RiskRating>,
  // Wording of the Executive Overview's Risk headline, e.g. "Priority risks open". Empty = built from
  // the tracked rating labels ("Critical / High risk items open").
  executive_risk_headline_label: {
    default: '',
    label: 'Executive Overview: Risk headline wording',
    parse: (value: unknown) => {
      if (value === null || value === undefined) return '';
      if (typeof value !== 'string') throw fail('The headline wording must be text.');
      const text = value.replace(/\s+/g, ' ').trim();
      if (text.length > 60) throw fail('Keep the headline wording to 60 characters or fewer.');
      return text;
    },
  } as SettingDefinition<string>,
};

export type SettingKey = keyof typeof SETTINGS;
const isKey = (key: string): key is SettingKey => Object.prototype.hasOwnProperty.call(SETTINGS, key);

export class SettingsService {
  static async get<K extends SettingKey>(key: K): Promise<(typeof SETTINGS)[K]['default']> {
    const row = (await query<{ value: unknown }>('SELECT value FROM app_settings WHERE key = $1', [key])).rows[0];
    if (!row) return SETTINGS[key].default;
    try { return SETTINGS[key].parse(row.value); } catch { return SETTINGS[key].default; }
  }

  static async list() {
    const rows = (await query<{ key: string; value: unknown; updated_at: string; updated_by_name: string | null }>(`
      SELECT s.key, s.value, s.updated_at, u.full_name AS updated_by_name
      FROM app_settings s LEFT JOIN users u ON u.id = s.updated_by
    `)).rows;
    return (Object.keys(SETTINGS) as SettingKey[]).map(key => {
      const row = rows.find(r => r.key === key);
      let value = SETTINGS[key].default;
      try { if (row) value = SETTINGS[key].parse(row.value); } catch { /* default */ }
      return { key, label: SETTINGS[key].label, value, default: SETTINGS[key].default, updated_at: row?.updated_at || null, updated_by: row?.updated_by_name || null };
    });
  }

  static async set(key: string, rawValue: unknown, user?: any) {
    if (!isKey(key)) throw Object.assign(new Error(`Unknown setting "${key}".`), { statusCode: 404 });
    const value = SETTINGS[key].parse(rawValue);
    const previous = await this.get(key);
    await query(`
      INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, CURRENT_TIMESTAMP)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP
    `, [key, JSON.stringify(value), user?.userId || null]);
    await logAuditTrail({
      userId: user?.userId,
      userName: user?.fullName || 'System',
      userRole: user?.role || 'system',
      action: 'UPDATE_SETTING',
      module: 'settings',
      recordId: key,
      recordName: SETTINGS[key].label,
      previousValue: { value: previous },
      newValue: { value },
    });
    return { key, value };
  }
}
