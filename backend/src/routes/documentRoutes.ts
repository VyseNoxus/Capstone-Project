import { Router } from 'express';
import { DocumentController } from '../controllers/documentController';
import { authenticateJWT, requireRoles } from '../middleware/auth';
import { upload } from '../middleware/upload';

const router = Router();

router.get('/', authenticateJWT, DocumentController.list);
router.get('/:id', authenticateJWT, DocumentController.getById);
router.get('/:id/download', authenticateJWT, DocumentController.downloadFile);

router.post(
  '/',
  authenticateJWT,
  requireRoles(['admin', 'grc_user', 'bu_user']),
  upload.single('file'),
  DocumentController.create
);

router.put(
  '/:id',
  authenticateJWT,
  requireRoles(['admin', 'grc_user', 'bu_user']),
  upload.single('file'),
  DocumentController.update
);

router.delete(
  '/:id',
  authenticateJWT,
  requireRoles(['admin', 'grc_user']),
  DocumentController.delete
);

export default router;
