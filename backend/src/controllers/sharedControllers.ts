import { Request, Response, NextFunction } from 'express';
import { canEditModule, visibleModules } from '../middleware/moduleAccess';
import { CalendarService } from '../services/calendarService';
import { NotificationService } from '../services/notificationService';
import { AuditTrailService } from '../services/auditTrailService';
import { AiService } from '../services/aiService';

export class CalendarController {
  static async getEvents(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { start, end, module } = req.query;
      const events = await CalendarService.getEvents({
        start: start as string,
        end: end as string,
        module: module as string
      });
      res.json({ events });
    } catch (err) {
      next(err);
    }
  }
}

export class NotificationController {
  static async getNotifications(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const alerts = await NotificationService.getLiveAlerts(req.user?.userId);
      // Only alerts from modules the role can open.
      const modules = visibleModules(req.user?.role) as string[];
      if (canEditModule(req.user?.role, 'governance')) {
        res.json(alerts);
        return;
      }
      const notifications = alerts.notifications.filter(alert => modules.includes(alert.module));
      res.json({
        notifications,
        summary: {
          total: notifications.length,
          critical: notifications.filter(alert => alert.severity === 'critical').length,
          warning: notifications.filter(alert => alert.severity === 'warning').length,
          info: notifications.filter(alert => alert.severity === 'info').length,
          overdue_items: notifications.filter(alert => /overdue/i.test(alert.id)).length,
          due_soon_items: notifications.filter(alert => /due-?soon/i.test(alert.id)).length
        }
      });
    } catch (err) {
      next(err);
    }
  }
}

export class AuditTrailController {
  static async getFacets(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      res.json(await AuditTrailService.getFacets());
    } catch (err) {
      next(err);
    }
  }

  static async listLogs(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { search, module, action, user_name, startDate, endDate, limit, offset } = req.query;
      const result = await AuditTrailService.listLogs({
        search: search as string,
        module: module as string,
        action: action as string,
        user_name: user_name as string,
        startDate: startDate as string,
        endDate: endDate as string,
        limit: limit ? Math.min(Math.max(parseInt(limit as string, 10) || 50, 1), 5000) : 50,
        offset: offset ? parseInt(offset as string, 10) : 0
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
}

export class AiController {
  static async draftPolicy(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { title, policy_type, category, context_prompt, target_audience } = req.body;
      if (!policy_type || !category) {
        res.status(400).json({ error: 'Validation Error', message: 'policy_type and category are required' });
        return;
      }
      const draft = await AiService.draftPolicy({
        title,
        policy_type,
        category,
        context_prompt,
        target_audience
      });
      res.json(draft);
    } catch (err) {
      next(err);
    }
  }

  static async extractFramework(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { framework_name, framework_code, raw_text } = req.body;
      if (!raw_text) {
        res.status(400).json({ error: 'Validation Error', message: 'raw_text is required for framework extraction' });
        return;
      }
      const result = await AiService.extractFrameworkClauses({
        framework_name,
        framework_code,
        raw_text
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
}
