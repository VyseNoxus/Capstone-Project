import { NextFunction, Request, Response, Router } from 'express';
import { authenticateJWT } from '../middleware/auth';
import { ExecutiveService } from '../services/executiveService';

const router = Router();

// Read-only summary of all four modules for the Executive Overview page.
router.get('/overview', authenticateJWT, async (_req: Request, res: Response, next: NextFunction) => {
  try { res.json(await ExecutiveService.getOverview()); } catch (error) { next(error); }
});

export default router;
