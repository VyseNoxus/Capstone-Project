import { NextFunction, Request, Response } from 'express';
import { UserRole } from '../types';

/**
 * Which roles can use which module. The frontend greys out the same modules and buttons
 * (frontend/src/utils/access.ts); keep the two in step.
 *   Admin, GRC         every module, full access
 *   Business Unit Lead Risk Management only
 *   Auditor (viewer)   Compliance only, read-only
 * Routes keep their own requireRoles checks for finer rules (for example, only Admin and GRC change
 * the scoring matrix); this check runs first and closes whole modules.
 */
export type AppModule = 'executive' | 'overview' | 'governance' | 'risk' | 'compliance' | 'documents' | 'audit_trail';

const FULL: UserRole[] = ['admin', 'grc_user'];

const VIEW: Record<AppModule, UserRole[]> = {
  executive: FULL,
  overview: FULL,
  governance: FULL,
  risk: [...FULL, 'bu_user'],
  compliance: [...FULL, 'viewer'],
  documents: FULL,
  audit_trail: FULL,
};

const EDIT: Record<AppModule, UserRole[]> = {
  ...VIEW,
  compliance: FULL,
};

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export const canViewModule = (role: UserRole | undefined, module: AppModule): boolean => Boolean(role && VIEW[module].includes(role));
export const canEditModule = (role: UserRole | undefined, module: AppModule): boolean => Boolean(role && EDIT[module].includes(role));

/** Modules whose notifications a role should see. */
export const visibleModules = (role: UserRole | undefined): AppModule[] =>
  (Object.keys(VIEW) as AppModule[]).filter(module => canViewModule(role, module));

/** Blocks the whole module for roles without access, and changes for roles with read-only access. Run after authenticateJWT. */
export const requireModule = (module: AppModule) => (req: Request, res: Response, next: NextFunction): void => {
  const role = req.user?.role;
  if (!role) {
    res.status(401).json({ error: 'Unauthorized', message: 'Authentication required' });
    return;
  }
  if (!canViewModule(role, module)) {
    res.status(403).json({ error: 'Forbidden', message: 'Your role does not have access to this module.' });
    return;
  }
  if (!READ_METHODS.has(req.method) && !canEditModule(role, module)) {
    res.status(403).json({ error: 'Forbidden', message: 'Your role has read-only access to this module.' });
    return;
  }
  next();
};
