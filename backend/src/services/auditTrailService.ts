import { query } from '../db';
import { AuditLog } from '../types';

export class AuditTrailService {
  /** Values the audit trail filters can offer: modules, actions and users that appear in the log. */
  static async getFacets(): Promise<{ modules: string[]; actions: string[]; users: string[] }> {
    const [modules, actions, users] = await Promise.all([
      query<{ v: string }>('SELECT DISTINCT module AS v FROM audit_logs WHERE module IS NOT NULL ORDER BY 1'),
      query<{ v: string }>('SELECT DISTINCT action AS v FROM audit_logs WHERE action IS NOT NULL ORDER BY 1'),
      query<{ v: string }>('SELECT DISTINCT user_name AS v FROM audit_logs WHERE user_name IS NOT NULL ORDER BY 1'),
    ]);
    return { modules: modules.rows.map(r => r.v), actions: actions.rows.map(r => r.v), users: users.rows.map(r => r.v) };
  }

  static async listLogs(filters?: {
    search?: string;
    module?: string;
    action?: string;
    user_name?: string;
    startDate?: string;
    endDate?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ logs: AuditLog[]; total: number }> {
    const isClean = (v?: string) => Boolean(v && v !== 'all' && v !== 'undefined' && v !== 'null' && v.trim() !== '');

    let sql = 'SELECT * FROM audit_logs WHERE 1=1';
    let countSql = 'SELECT COUNT(*)::int as total FROM audit_logs WHERE 1=1';
    const params: any[] = [];
    let idx = 1;

    if (isClean(filters?.module)) {
      sql += ` AND module = $${idx}`;
      countSql += ` AND module = $${idx}`;
      params.push(filters!.module);
      idx++;
    }

    if (isClean(filters?.action)) {
      sql += ` AND action = $${idx}`;
      countSql += ` AND action = $${idx}`;
      params.push(filters!.action);
      idx++;
    }

    if (isClean(filters?.user_name)) {
      sql += ` AND user_name ILIKE $${idx}`;
      countSql += ` AND user_name ILIKE $${idx}`;
      params.push(`%${filters!.user_name}%`);
      idx++;
    }

    if (isClean(filters?.startDate)) {
      sql += ` AND created_at >= $${idx}`;
      countSql += ` AND created_at >= $${idx}`;
      params.push(filters!.startDate);
      idx++;
    }

    if (isClean(filters?.endDate)) {
      sql += ` AND created_at <= $${idx}`;
      countSql += ` AND created_at <= $${idx}`;
      params.push(filters!.endDate);
      idx++;
    }

    if (isClean(filters?.search)) {
      sql += ` AND (record_name ILIKE $${idx} OR action ILIKE $${idx} OR user_name ILIKE $${idx} OR record_id ILIKE $${idx})`;
      countSql += ` AND (record_name ILIKE $${idx} OR action ILIKE $${idx} OR user_name ILIKE $${idx} OR record_id ILIKE $${idx})`;
      params.push(`%${filters!.search}%`);
      idx++;
    }

    const countRes = await query(countSql, params);
    const total = countRes.rows[0]?.total || 0;

    sql += ' ORDER BY created_at DESC';

    const limit = filters?.limit || 50;
    const offset = filters?.offset || 0;

    sql += ` LIMIT $${idx++} OFFSET $${idx++}`;
    params.push(limit, offset);

    const res = await query<AuditLog>(sql, params);

    return {
      logs: res.rows,
      total
    };
  }
}
