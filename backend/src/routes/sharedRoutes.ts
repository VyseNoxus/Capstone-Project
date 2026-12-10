import { Router } from 'express';
import { CalendarController, NotificationController, AuditTrailController, AiController } from '../controllers/sharedControllers';
import { authenticateJWT, requireRoles } from '../middleware/auth';

const router = Router();

// GRC Calendar
router.get('/calendar/events', authenticateJWT, CalendarController.getEvents);

// Notifications & Alerts
router.get('/notifications', authenticateJWT, NotificationController.getNotifications);

// Audit Trail
router.get('/audit-trail/facets', authenticateJWT, requireRoles(['admin', 'grc_user', 'viewer']), AuditTrailController.getFacets);
router.get('/audit-trail', authenticateJWT, requireRoles(['admin', 'grc_user', 'viewer']), AuditTrailController.listLogs);

// AI Assistant
router.post('/ai/draft-policy', authenticateJWT, requireRoles(['admin', 'grc_user']), AiController.draftPolicy);
router.post('/ai/extract-framework', authenticateJWT, requireRoles(['admin', 'grc_user']), AiController.extractFramework);

export default router;
