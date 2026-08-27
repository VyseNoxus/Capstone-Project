import { query } from '../db';
import { AuditLog } from '../types';

export class AuditTrailService {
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
    let sql = 'SELECT * FROM audit_logs WHERE 1=1';
    let countSql = 'SELECT COUNT(*)::int as total FROM audit_logs WHERE 1=1';
    const params: any[] = [];
    let idx = 1;

    if (filters?.module && filters.module !== 'all') {
      sql += ` AND module = $${idx}`;
      countSql += ` AND module = $${idx}`;
      params.push(filters.module);
      idx++;
    }

    if (filters?.action && filters.action !== 'all') {
      sql += ` AND action = $${idx}`;
      countSql += ` AND action = $${idx}`;
      params.push(filters.action);
      idx++;
    }

    if (filters?.user_name) {
      sql += ` AND user_name ILIKE $${idx}`;
      countSql += ` AND user_name ILIKE $${idx}`;
      params.push(`%${filters.user_name}%`);
      idx++;
    }

    if (filters?.startDate) {
      sql += ` AND created_at >= $${idx}`;
      countSql += ` AND created_at >= $${idx}`;
      params.push(filters.startDate);
      idx++;
    }

    if (filters?.endDate) {
      sql += ` AND created_at <= $${idx}`;
      countSql += ` AND created_at <= $${idx}`;
      params.push(filters.endDate);
      idx++;
    }

    if (filters?.search) {
      sql += ` AND (record_name ILIKE $${idx} OR action ILIKE $${idx} OR user_name ILIKE $${idx} OR record_id ILIKE $${idx})`;
      countSql += ` AND (record_name ILIKE $${idx} OR action ILIKE $${idx} OR user_name ILIKE $${idx} OR record_id ILIKE $${idx})`;
      params.push(`%${filters.search}%`);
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
