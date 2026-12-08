import { query } from '../db';
import { UserRole } from '../types';

export interface LogAuditParams {
  userId?: string;
  userName: string;
  userRole: UserRole | string;
  action: string;
  module: string;
  recordId?: string;
  recordName?: string;
  previousValue?: any;
  newValue?: any;
}

/**
 * Audit entries are attributed to the user account (id, name, role). Network details such as the
 * client IP are intentionally not recorded here: once sign-in moves to Microsoft Entra ID, the
 * identity provider's sign-in logs hold IP, device and location for each session.
 */
export const logAuditTrail = async (params: LogAuditParams): Promise<void> => {
  try {
    const text = `
      INSERT INTO audit_logs (
        user_id, user_name, user_role, action, module, 
        record_id, record_name, previous_value, new_value
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    `;
    const values = [
      params.userId || null,
      params.userName || 'System',
      params.userRole || 'system',
      params.action,
      params.module,
      params.recordId || null,
      params.recordName || null,
      params.previousValue ? JSON.stringify(params.previousValue) : null,
      params.newValue ? JSON.stringify(params.newValue) : null
    ];
    await query(text, values);
  } catch (err) {
    console.error('Failed to write audit trail entry:', err);
    // Do not throw to avoid failing the main operational transaction if logging has a glitch
  }
};
