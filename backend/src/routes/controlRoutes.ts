import { Router } from 'express';
import { ControlController } from '../controllers/controlController';
import { authenticateJWT, requireRoles } from '../middleware/auth';
import { memoryUpload, upload, validateUploadedFile } from '../middleware/upload';

const router = Router();
const editors = requireRoles(['admin', 'grc_user', 'bu_user']);
const managers = requireRoles(['admin', 'grc_user']);

// Excel import / export of the "Existing Controls" sheet (before /controls/:id)
router.get('/controls/excel/export', authenticateJWT, ControlController.exportExcel);
router.get('/controls/excel/template', authenticateJWT, ControlController.downloadExcelTemplate);
router.post('/controls/excel/import/stage', authenticateJWT, managers, memoryUpload.single('file'), validateUploadedFile, ControlController.stageExcelImport);
router.post('/controls/excel/import/confirm', authenticateJWT, managers, ControlController.confirmExcelImport);

router.get('/controls', authenticateJWT, ControlController.listControls);
router.post('/controls', authenticateJWT, managers, ControlController.createControl);
router.get('/controls/:id', authenticateJWT, ControlController.getControl);
router.put('/controls/:id', authenticateJWT, managers, ControlController.updateControl);
router.delete('/controls/:id', authenticateJWT, managers, ControlController.deleteControl);
router.post('/controls/:id/requirements', authenticateJWT, managers, ControlController.addRequirementLink);
router.put('/controls/:id/requirements', authenticateJWT, managers, ControlController.setRequirementLinks);
router.delete('/controls/:id/requirements/:requirementId', authenticateJWT, managers, ControlController.removeRequirementLink);
router.post('/controls/:id/risks', authenticateJWT, managers, ControlController.addRiskLink);
router.post('/controls/:id/evidence', authenticateJWT, editors, ControlController.linkEvidence);
router.post('/controls/:id/tests', authenticateJWT, editors, ControlController.createTest);

router.get('/evidence', authenticateJWT, ControlController.listEvidence);
router.post('/evidence', authenticateJWT, editors, ControlController.createEvidence);
router.get('/evidence/:id', authenticateJWT, ControlController.getEvidence);
router.put('/evidence/:id', authenticateJWT, editors, ControlController.updateEvidence);
// Periods of a recurring evidence requirement
router.post('/evidence/:id/periods', authenticateJWT, editors, ControlController.openEvidencePeriod);
router.put('/evidence/:id/periods/:periodId', authenticateJWT, editors, ControlController.updateEvidencePeriod);
router.post('/evidence/:id/periods/:periodId/submit', authenticateJWT, editors, upload.single('file'), validateUploadedFile, ControlController.submitEvidencePeriod);
router.post('/evidence/:id/periods/:periodId/reopen', authenticateJWT, requireRoles(['admin']), ControlController.reopenEvidencePeriod);
router.get('/evidence/:id/periods/:periodId/download', authenticateJWT, ControlController.downloadEvidencePeriod);

export default router;
