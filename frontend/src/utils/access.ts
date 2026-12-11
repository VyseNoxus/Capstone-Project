import { UserRole } from '../types';

/**
 * Who can open which part of the platform. The backend enforces the same rules
 * (backend/src/middleware/moduleAccess.ts); keep the two in step.
 *   Admin, GRC         every module, full access
 *   Business Unit Lead Risk Management only
 *   Auditor            Compliance only, read-only
 *   Email Notifications (settings) is for Admin only.
 * Modules a role cannot open are greyed out in the navigation, and so are buttons it cannot use.
 */
export type AppModule = 'executive' | 'home' | 'governance' | 'risk' | 'compliance' | 'documents' | 'audit_trail' | 'email';

export const APP_MODULES: AppModule[] = ['executive', 'home', 'governance', 'risk', 'compliance', 'documents', 'audit_trail', 'email'];

const MODULE_ACCESS: Record<UserRole, AppModule[]> = {
  admin: APP_MODULES,
  grc_user: APP_MODULES.filter(module => module !== 'email'),
  bu_user: ['risk'],
  viewer: ['compliance'],
};

export const canViewModule = (role: UserRole | undefined, module: AppModule): boolean =>
  Boolean(role && MODULE_ACCESS[role]?.includes(module));

/** Whether the role may change anything in the module (create, edit, upload). */
export const canEditModule = (role: UserRole | undefined, module: AppModule): boolean =>
  role === 'admin' || (role === 'grc_user' && module !== 'email') || (role === 'bu_user' && module === 'risk');

/** Where the role lands after signing in, or when it opens a module it cannot use. */
export const homeModuleFor = (role: UserRole | undefined): AppModule =>
  APP_MODULES.find(module => canViewModule(role, module)) || 'executive';

export const NO_ACCESS_MESSAGE = 'Your role does not have access to this module';
export const READ_ONLY_MESSAGE = 'Your role has read-only access';
export const NOT_PERMITTED_MESSAGE = 'Your role cannot do this';

/**
 * Props for a button the role may not use: it stays visible but greyed out and cannot be clicked.
 * Spread onto the element: <button {...lockUnless(canEdit)} onClick=...>.
 */
export const lockUnless = (allowed: boolean, reason: string = NOT_PERMITTED_MESSAGE): { disabled?: boolean; title?: string; 'aria-disabled'?: boolean } =>
  (allowed ? {} : { disabled: true, title: reason, 'aria-disabled': true });
