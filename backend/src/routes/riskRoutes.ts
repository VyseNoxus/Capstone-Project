import { Router } from 'express';
import { RiskController } from '../controllers/riskController';
import { RiskProgrammeController } from '../controllers/riskProgrammeController';
import { authenticateJWT, requireRoles } from '../middleware/auth';
import { memoryUpload, validateUploadedFile } from '../middleware/upload';

const router = Router();

// Dashboard
router.get('/dashboard-metrics', authenticateJWT, RiskController.getDashboardMetrics);

// Excel import / export of the risk workbook (all four risk sheets)
router.get('/excel/export', authenticateJWT, RiskController.exportWorkbook);
router.get('/excel/template', authenticateJWT, RiskController.downloadTemplate);
router.post('/excel/import/stage', authenticateJWT, requireRoles(['admin', 'grc_user']), memoryUpload.single('file'), validateUploadedFile, RiskController.stageImport);
router.post('/excel/import/confirm', authenticateJWT, requireRoles(['admin', 'grc_user']), RiskController.confirmImport);

// Scoring Matrices (static named routes BEFORE wildcard /:matrixId)
router.get('/matrices', authenticateJWT, RiskController.listMatrices);
router.get('/matrices/active', authenticateJWT, RiskController.getActiveMatrix);

// Risk Factors — must come BEFORE /matrices/:matrixId routes to avoid
// Express interpreting 'factors' as a :matrixId UUID (causing PostgreSQL error)
router.get('/matrices/factors', authenticateJWT, RiskController.listFactors);
router.post('/matrices/factors', authenticateJWT, requireRoles(['admin', 'grc_user']), RiskController.createFactor);

// Wildcard matrix routes (after static ones)
router.post('/matrices', authenticateJWT, requireRoles(['admin', 'grc_user']), RiskController.saveMatrix);
router.get('/matrices/:matrixId/factors', authenticateJWT, RiskController.listFactors);
router.post('/matrices/:matrixId/factors', authenticateJWT, requireRoles(['admin', 'grc_user']), RiskController.createFactor);
router.put('/matrices/:matrixId/calculation-method', authenticateJWT, requireRoles(['admin', 'grc_user']), RiskController.updateCalculationMethod);

// Factor CRUD
router.put('/factors/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), RiskController.updateFactor);
router.delete('/factors/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), RiskController.deleteFactor);

// Risk Register
router.get('/registers', authenticateJWT, RiskController.listRisks);
router.get('/registers/:id', authenticateJWT, RiskController.getRiskById);
router.post('/registers', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), RiskController.createRisk);
router.put('/registers/:id', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), RiskController.updateRisk);
router.delete('/registers/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), RiskController.deleteRisk);

// Risk Detail Tabs: Assessment, Treatment, Remarks
router.put('/registers/:id/assessment', authenticateJWT, requireRoles(['admin', 'grc_user']), RiskController.updateAssessment);
router.put('/registers/:id/treatment', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), RiskController.updateTreatment);
router.post('/registers/:id/remarks', authenticateJWT, RiskController.addRemark);

// Risk Assessments (assessment exercises conducted in the organisation)
router.get('/assessment-exercises', authenticateJWT, RiskProgrammeController.listAssessments);
router.get('/assessment-exercises/:id', authenticateJWT, RiskProgrammeController.getAssessment);
router.post('/assessment-exercises', authenticateJWT, requireRoles(['admin', 'grc_user']), RiskProgrammeController.createAssessment);
router.put('/assessment-exercises/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), RiskProgrammeController.updateAssessment);
router.delete('/assessment-exercises/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), RiskProgrammeController.deleteAssessment);

// Risk Items (open/closed)
router.get('/items', authenticateJWT, RiskProgrammeController.listItems);
router.post('/items', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), RiskProgrammeController.createItem);
router.put('/items/:id', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), RiskProgrammeController.updateItem);
router.delete('/items/:id', authenticateJWT, requireRoles(['admin', 'grc_user']), RiskProgrammeController.deleteItem);

// Risk Exceptions (API path keeps the original 'deviations' name)
router.get('/deviations', authenticateJWT, RiskController.listDeviations);
router.post('/deviations', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), RiskController.createDeviation);
router.put('/deviations/:id', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), RiskController.updateDeviation);
router.delete('/deviations/:id', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), RiskController.deleteDeviation);

export default router;
