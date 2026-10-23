import { Router } from 'express';
import { AuthController } from '../controllers/authController';
import { authenticateJWT, requireRoles } from '../middleware/auth';
import rateLimit from 'express-rate-limit';

const router = Router();

const loginRateLimit = rateLimit({
	windowMs: 15 * 60 * 1000,
	limit: 10,
	standardHeaders: 'draft-8',
	legacyHeaders: false,
	message: { error: 'Too Many Requests', message: 'Too many login attempts. Try again later.' },
});

router.post('/login', loginRateLimit, AuthController.login);
router.get('/me', authenticateJWT, AuthController.me);
router.get('/users', authenticateJWT, AuthController.listUsers);
router.post('/users', authenticateJWT, requireRoles(['admin']), AuthController.createUser);

export default router;
