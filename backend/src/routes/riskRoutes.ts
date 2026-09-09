import { Router } from 'express';
import { RiskController } from '../controllers/riskController';
import { authenticateJWT, requireRoles } from '../middleware/auth';

const router = Router();

// Dashboard
router.get('/dashboard-metrics', authenticateJWT, RiskController.getDashboardMetrics);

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

// Deviations
router.get('/deviations', authenticateJWT, RiskController.listDeviations);
router.post('/deviations', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), RiskController.createDeviation);
router.put('/deviations/:id', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), RiskController.updateDeviation);
router.delete('/deviations/:id', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), RiskController.deleteDeviation);

export default router;
