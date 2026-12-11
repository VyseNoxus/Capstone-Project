import { NextFunction, Request, Response, Router } from 'express';
import { authenticateJWT, requireRoles } from '../middleware/auth';
import {
  buildTestEmail, emailOverview, getEmailSettings, getOutboxEmail, listOutbox, planDigest,
  processOutbox, queueEmail, retryEmail, runDigest, saveEmailSettings
} from '../services/emailService';

const router = Router();
const handle = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next); };

// Email notifications are set up by administrators only.
router.use(authenticateJWT, requireRoles(['admin']));

router.get('/overview', handle(async (_req, res) => { res.json(await emailOverview()); }));
router.put('/settings', handle(async (req, res) => { res.json({ settings: await saveEmailSettings(req.body?.settings, req.user) }); }));

/** Sends a test email straight away, to the given address or the admin's own. */
router.post('/test', handle(async (req, res) => {
  const to = String(req.body?.to || req.user?.email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    res.status(400).json({ error: 'Bad Request', message: 'Give an email address to send the test to.' });
    return;
  }
  const settings = await getEmailSettings();
  const id = await queueEmail({ kind: 'test', to: [to], createdBy: req.user?.userId, ...buildTestEmail(settings, req.user?.fullName || 'an administrator') });
  await processOutbox();
  res.json({ email: id ? await getOutboxEmail(id) : null });
}));

/** Today's digest as it would be sent now, without sending anything. */
router.get('/digest/preview', handle(async (_req, res) => { res.json(await planDigest(await getEmailSettings())); }));

/** Sends today's digest now (each person still gets at most one digest a day). */
router.post('/digest/run', handle(async (req, res) => {
  const settings = await getEmailSettings();
  if (!settings.enabled) {
    res.status(409).json({ error: 'Conflict', message: 'Turn email notifications on before sending the digest.' });
    return;
  }
  const result = await runDigest('manual', req.user?.userId);
  await processOutbox();
  res.json(result);
}));

router.get('/outbox', handle(async (req, res) => { res.json({ emails: await listOutbox(Number(req.query.limit), String(req.query.status || '')) }); }));
router.get('/outbox/:id', handle(async (req, res) => { res.json({ email: await getOutboxEmail(req.params.id) }); }));
router.post('/outbox/:id/retry', handle(async (req, res) => {
  await retryEmail(req.params.id);
  await processOutbox();
  res.json({ email: await getOutboxEmail(req.params.id) });
}));

export default router;
