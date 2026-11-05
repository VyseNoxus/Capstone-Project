import { Router } from 'express';
import { GovernanceController } from '../controllers/governanceController';
import { authenticateJWT, requireRoles } from '../middleware/auth';
import { memoryUpload, upload, validateUploadedFile } from '../middleware/upload';

const router = Router();

// Dashboard
router.get('/dashboard-metrics', authenticateJWT, GovernanceController.getDashboardMetrics);

// Audits
router.get('/audits/export', authenticateJWT, GovernanceController.exportAuditExcel);
router.get('/audits/import-template', authenticateJWT, GovernanceController.downloadAuditExcelTemplate);
router.post('/audits/import/stage', authenticateJWT, requireRoles(['admin', 'grc_user']), memoryUpload.single('file'), validateUploadedFile, GovernanceController.stageAuditExcelImport);
router.post('/audits/import/confirm', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.confirmAuditExcelImport);
router.get('/audits', authenticateJWT, GovernanceController.listAudits);
router.get('/audits/:id', authenticateJWT, GovernanceController.getAuditById);
router.post('/audits', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.createAudit);
router.put('/audits/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.updateAudit);
router.delete('/audits/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.deleteAudit);

// Audit Findings
router.post('/audits/:auditId/findings', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.createFinding);
router.put('/findings/:findingId', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), GovernanceController.updateFinding);
router.delete('/findings/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.deleteFinding);
router.get('/findings/:findingId/evidence/download', authenticateJWT, GovernanceController.downloadFindingEvidence);

// Activities
router.get('/activities', authenticateJWT, GovernanceController.listActivities);
router.get('/activities/linkable-records', authenticateJWT, GovernanceController.searchLinkableActivityRecords);
router.get('/activities/:id', authenticateJWT, GovernanceController.getActivityById);
router.post('/activities', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.createActivity);
router.put('/activities/:id', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), GovernanceController.updateActivity);
router.delete('/activities/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.deleteActivity);

// AI Assistance Routes for Policy Drafting & Editing
router.post('/policy-drafts/ai/rewrite', authenticateJWT, GovernanceController.aiRewrite);
router.post('/policy-drafts/ai/suggest-missing', authenticateJWT, GovernanceController.aiSuggestMissing);
router.post('/policy-drafts/ai/suggest-mappings', authenticateJWT, GovernanceController.aiSuggestMappings);
router.post('/policy-drafts/ai/summarize-diff', authenticateJWT, GovernanceController.aiSummarizeDiff);

// Policy Governance Endpoints
router.get('/document-governance', authenticateJWT, GovernanceController.listDocumentGovernance);
router.get('/document-governance/:documentId', authenticateJWT, GovernanceController.getDocumentGovernance);
router.put('/document-governance/:documentId', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.updateDocumentGovernance);
router.post('/document-governance/:documentId/mappings', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.addDocumentMapping);
router.put('/document-governance/mappings/:mappingId', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.updateDocumentMapping);
router.delete('/document-governance/mappings/:mappingId', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.deleteDocumentMapping);

router.get('/policy-drafts', authenticateJWT, GovernanceController.listPolicyDrafts);
router.get('/policy-drafts/:id', authenticateJWT, GovernanceController.getPolicyDraftById);
router.get('/policy-drafts/:id/preview', authenticateJWT, GovernanceController.previewPolicyFile);
router.get('/policy-drafts/:id/download', authenticateJWT, GovernanceController.downloadFile);
router.post('/policy-drafts', authenticateJWT, requireRoles(['admin', 'grc_user']), upload.single('file'), GovernanceController.createPolicyDraft);
router.put('/policy-drafts/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.updatePolicyDraft);
router.delete('/policy-drafts/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.deletePolicyDraft);

// Workflow Actions
router.post('/policy-drafts/:id/submit', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.submitForReview);
router.post('/policy-drafts/:id/request-changes', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.requestChanges);
router.post('/policy-drafts/:id/approve', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.approvePolicy);
router.post('/policy-drafts/:id/reject', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.rejectPolicy);
router.post('/policy-drafts/:id/revision', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.startNewRevision);
router.post('/policy-drafts/:id/publish', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.publishPolicyDraft);

// Framework Mappings
router.post('/policy-drafts/:id/mappings', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.addMapping);
router.put('/policy-drafts/mappings/:mappingId', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.updateMappingStatus);
router.delete('/policy-drafts/mappings/:mappingId', authenticateJWT, requireRoles(['admin', 'grc_user']), GovernanceController.deleteMapping);

// Aliases under /policies
router.get('/policies', authenticateJWT, GovernanceController.listPolicyDrafts);
router.get('/policies/:id', authenticateJWT, GovernanceController.getPolicyDraftById);
router.post('/policies', authenticateJWT, requireRoles(['admin', 'grc_user']), upload.single('file'), GovernanceController.createPolicyDraft);

export default router;
