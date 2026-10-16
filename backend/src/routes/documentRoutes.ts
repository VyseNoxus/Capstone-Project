import { Router } from 'express';
import { DocumentController } from '../controllers/documentController';
import { authenticateJWT, requireRoles } from '../middleware/auth';
import { upload } from '../middleware/upload';
import multer from 'multer';

const router = Router();
const policyAnalysisUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

// Static named routes BEFORE wildcards
router.get('/next-number', authenticateJWT, DocumentController.getNextNumber);
router.get('/repository-baseline', authenticateJWT, DocumentController.getRepositoryBaseline);
router.post('/repository-baseline', authenticateJWT, requireRoles(['admin', 'grc_user']), DocumentController.establishRepositoryBaseline);
router.post('/reconcile-repository-item', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), DocumentController.reconcileRepositoryDocument);
router.post('/mark-missing-repository-items', authenticateJWT, requireRoles(['admin', 'grc_user']), DocumentController.markMissingRepositoryDocuments);
router.post('/analyze-policy', authenticateJWT, requireRoles(['admin', 'grc_user', 'bu_user']), policyAnalysisUpload.single('file'), DocumentController.analyzePolicyPdf);

router.get('/', authenticateJWT, DocumentController.list);
router.get('/:id', authenticateJWT, DocumentController.getById);
router.get('/:id/download', authenticateJWT, DocumentController.downloadFile);
router.get('/:id/preview', authenticateJWT, DocumentController.previewFile);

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
