import { Router } from 'express';
import { ControlController } from '../controllers/controlController';
import { authenticateJWT, requireRoles } from '../middleware/auth';

const router = Router();
const editors = requireRoles(['admin', 'grc_user', 'bu_user']);
const managers = requireRoles(['admin', 'grc_user']);

router.get('/controls', authenticateJWT, ControlController.listControls);
router.post('/controls', authenticateJWT, managers, ControlController.createControl);
router.get('/controls/:id', authenticateJWT, ControlController.getControl);
router.put('/controls/:id', authenticateJWT, managers, ControlController.updateControl);
router.post('/controls/:id/requirements', authenticateJWT, managers, ControlController.addRequirementLink);
router.delete('/controls/:id/requirements/:requirementId', authenticateJWT, managers, ControlController.removeRequirementLink);
router.post('/controls/:id/risks', authenticateJWT, managers, ControlController.addRiskLink);
router.post('/controls/:id/evidence', authenticateJWT, editors, ControlController.linkEvidence);
router.post('/controls/:id/tests', authenticateJWT, editors, ControlController.createTest);

router.get('/evidence', authenticateJWT, ControlController.listEvidence);
router.post('/evidence', authenticateJWT, editors, ControlController.createEvidence);

export default router;
