import { NextFunction, Request, Response, Router } from 'express';
import { authenticateJWT, requireRoles } from '../middleware/auth';
import { SettingsService } from '../services/settingsService';

const router = Router();

// Organisation settings: everyone signed in can read them; admins and GRC users can change them.
router.get('/', authenticateJWT, async (_req: Request, res: Response, next: NextFunction) => {
  try { res.json({ settings: await SettingsService.list() }); } catch (error) { next(error); }
});
router.put('/:key', authenticateJWT, requireRoles(['admin', 'grc_user']), async (req: Request, res: Response, next: NextFunction) => {
  try { res.json(await SettingsService.set(req.params.key, req.body?.value, req.user)); } catch (error) { next(error); }
});

export default router;
