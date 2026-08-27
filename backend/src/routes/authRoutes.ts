import { Router } from 'express';
import { AuthController } from '../controllers/authController';
import { authenticateJWT, requireRoles } from '../middleware/auth';

const router = Router();

router.post('/login', AuthController.login);
router.get('/me', authenticateJWT, AuthController.me);
router.get('/users', authenticateJWT, AuthController.listUsers);
router.post('/users', authenticateJWT, requireRoles(['admin']), AuthController.createUser);

export default router;
