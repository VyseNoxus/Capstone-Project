import { Router } from 'express';
import { GovernanceController } from '../controllers/governanceController';
import { authenticateJWT, requireRoles } from '../middleware/auth';

const router = Router();

// Dashboard
router.get('/dashboard-metrics', authenticateJWT, GovernanceController.getDashboardMetrics);

// Audits
router.get('/audits', authenticateJWT, GovernanceController.listAudits);
router.get('/audits/:id', authenticateJWT, GovernanceController.getAuditById);
router.post('/audits', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.createAudit);
router.put('/audits/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.updateAudit);
router.delete('/audits/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.deleteAudit);

// Audit Findings
router.post('/audits/:id/findings', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.createFinding);
router.put('/findings/:id', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), GovernanceController.updateFinding);
router.delete('/findings/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.deleteFinding);

// Activities
router.get('/activities', authenticateJWT, GovernanceController.listActivities);
router.post('/activities', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.createActivity);
router.put('/activities/:id', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), GovernanceController.updateActivity);
router.delete('/activities/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.deleteActivity);

// Policy Drafts
router.get('/policy-drafts', authenticateJWT, GovernanceController.listPolicyDrafts);
router.get('/policy-drafts/:id', authenticateJWT, GovernanceController.getPolicyDraftById);
router.post('/policy-drafts', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.createPolicyDraft);
router.put('/policy-drafts/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.updatePolicyDraft);
router.post('/policy-drafts/:id/publish', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.publishPolicyDraft);
router.delete('/policy-drafts/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.deletePolicyDraft);

export default router;
