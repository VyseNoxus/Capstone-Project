import { Router } from 'express';
import { DocumentController } from '../controllers/documentController';
import { authenticateJWT, requireRoles } from '../middleware/auth';
import { memoryUpload, upload, validateUploadedFile } from '../middleware/upload';

const router = Router();
// Static named routes BEFORE wildcards
router.get('/next-number', authenticateJWT, DocumentController.getNextNumber);
router.get('/repository-baseline', authenticateJWT, DocumentController.getRepositoryBaseline);
router.post('/repository-baseline', authenticateJWT, requireRoles(['admin', 'grc_user']), DocumentController.establishRepositoryBaseline);
router.post('/reconcile-repository-item', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), DocumentController.reconcileRepositoryDocument);
router.post('/mark-missing-repository-items', authenticateJWT, requireRoles(['admin', 'grc_user']), DocumentController.markMissingRepositoryDocuments);
router.post('/analyze-policy', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), memoryUpload.single('file'), validateUploadedFile, DocumentController.analyzePolicyPdf);

router.get('/', authenticateJWT, DocumentController.list);
router.get('/:id', authenticateJWT, DocumentController.getById);
router.get('/:id/download', authenticateJWT, DocumentController.downloadFile);
router.get('/:id/preview', authenticateJWT, DocumentController.previewFile);

router.post(
  '/',
  authenticateJWT,
  requireRoles(['admin', 'grc_user', 'bu_user']),
  upload.single('file'),
  validateUploadedFile,
  DocumentController.create
);

router.put(
  '/:id',
  authenticateJWT,
  requireRoles(['admin', 'grc_user', 'bu_user']),
  upload.single('file'),
  validateUploadedFile,
  DocumentController.update
);

router.delete(
  '/:id',
  authenticateJWT,
  requireRoles(['admin', 'grc_user']),
  DocumentController.delete
);

export default router;
