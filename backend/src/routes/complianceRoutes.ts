import { Router } from 'express';
import { ComplianceController } from '../controllers/complianceController';
import { authenticateJWT, requireRoles } from '../middleware/auth';
import { upload, validateUploadedFile } from '../middleware/upload';

const router = Router();

// Dashboard
router.get('/dashboard-metrics', authenticateJWT, ComplianceController.getDashboardMetrics);

// Framework Library
router.get('/frameworks', authenticateJWT, ComplianceController.listFrameworks);
router.get('/frameworks/search', authenticateJWT, ComplianceController.searchFrameworks);
router.get('/frameworks/import-template', authenticateJWT, ComplianceController.downloadFrameworkTemplate);
router.get('/frameworks/:id/hierarchy', authenticateJWT, ComplianceController.getFrameworkHierarchy);
router.get('/frameworks/:id', authenticateJWT, ComplianceController.getFrameworkById);
router.post('/frameworks', authenticateJWT, requireRoles(['admin', 'grc_user']), ComplianceController.createFramework);
router.put('/frameworks/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), ComplianceController.updateFramework);
router.post('/frameworks/:id/verify', authenticateJWT, requireRoles(['admin', 'grc_user']), ComplianceController.verifyFramework);
router.patch('/frameworks/:id/lifecycle', authenticateJWT, requireRoles(['admin', 'grc_user']), ComplianceController.updateFrameworkLifecycle);
router.delete('/frameworks/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), ComplianceController.deleteFramework);
router.post('/frameworks/import-csv', authenticateJWT, requireRoles(['admin', 'grc_user']), ComplianceController.importCsv);
router.post('/frameworks/extract-file', authenticateJWT, requireRoles(['admin', 'grc_user']), upload.single('file'), validateUploadedFile, ComplianceController.extractFile);

// Requirements / Clauses
router.get('/requirements/options', authenticateJWT, ComplianceController.listRequirementOptions);
router.get('/requirements/:id', authenticateJWT, ComplianceController.getRequirementById);
router.put('/requirements/:id/assessment', authenticateJWT, requireRoles(['admin', 'grc_user']), ComplianceController.updateAssessment);

// Requirement Document Links
router.post('/requirements/:id/documents', authenticateJWT, requireRoles(['admin', 'grc_user']), ComplianceController.linkDocument);
router.delete('/requirements/:id/documents/:docId', authenticateJWT, requireRoles(['admin', 'grc_user']), ComplianceController.unlinkDocument);

// Operational Evidence
router.post(
  '/requirements/:id/evidence',
  authenticateJWT,
  requireRoles(['admin', 'grc_user', 'bu_user']),
  upload.single('file'),
  validateUploadedFile,
  ComplianceController.addEvidence
);
router.delete('/evidence/:id', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), ComplianceController.deleteEvidence);
router.get('/evidence/:id/download', authenticateJWT, ComplianceController.downloadEvidence);

// Gaps & Remediation
router.post('/requirements/:id/gaps', authenticateJWT, requireRoles(['admin', 'grc_user']), ComplianceController.addGap);
router.put('/gaps/:id', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), ComplianceController.updateGap);
router.delete('/gaps/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), ComplianceController.deleteGap);

export default router;
