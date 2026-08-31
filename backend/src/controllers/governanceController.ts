import { Request, Response, NextFunction } from 'express';
import { GovernanceService } from '../services/governanceService';

export class GovernanceController {
  static async getDashboardMetrics(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const metrics = await GovernanceService.getDashboardMetrics();
      res.json(metrics);
    } catch (err) {
      next(err);
    }
  }

  // Audits
  static async listAudits(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { search, status, type } = req.query;
      const audits = await GovernanceService.listAudits({
        search: search as string,
        status: status as string,
        type: type as string
      });
      res.json({ audits });
    } catch (err) {
      next(err);
    }
  }

  static async getAuditById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const audit = await GovernanceService.getAuditById(id);
      res.json(audit);
    } catch (err) {
      next(err);
    }
  }

  static async createAudit(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const audit = await GovernanceService.createAudit(req.body, req.user, req.ip);
      res.status(201).json(audit);
    } catch (err) {
      next(err);
    }
  }

  static async updateAudit(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const audit = await GovernanceService.updateAudit(id, req.body, req.user, req.ip);
      res.json(audit);
    } catch (err) {
      next(err);
    }
  }

  static async createFinding(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params; // audit_id
      const finding = await GovernanceService.createFinding(id, req.body, req.user, req.ip);
      res.status(201).json(finding);
    } catch (err) {
      next(err);
    }
  }

  static async updateFinding(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params; // finding_id
      const finding = await GovernanceService.updateFinding(id, req.body, req.user, req.ip);
      res.json(finding);
    } catch (err) {
      next(err);
    }
  }

  // Activities
  static async listActivities(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { search, status, type } = req.query;
      const activities = await GovernanceService.listActivities({
        search: search as string,
        status: status as string,
        type: type as string
      });
      res.json({ activities });
    } catch (err) {
      next(err);
    }
  }

  static async createActivity(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const activity = await GovernanceService.createActivity(req.body, req.user, req.ip);
      res.status(201).json(activity);
    } catch (err) {
      next(err);
    }
  }

  static async updateActivity(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const activity = await GovernanceService.updateActivity(id, req.body, req.user, req.ip);
      res.json(activity);
    } catch (err) {
      next(err);
    }
  }

  // Policy Drafts
  static async listPolicyDrafts(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const drafts = await GovernanceService.listPolicyDrafts();
      res.json({ drafts });
    } catch (err) {
      next(err);
    }
  }

  static async getPolicyDraftById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const draft = await GovernanceService.getPolicyDraftById(id);
      res.json(draft);
    } catch (err) {
      next(err);
    }
  }

  static async createPolicyDraft(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const draft = await GovernanceService.createPolicyDraft(req.body, req.user, req.ip);
      res.status(201).json(draft);
    } catch (err) {
      next(err);
    }
  }

  static async updatePolicyDraft(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const draft = await GovernanceService.updatePolicyDraft(id, req.body, req.user, req.ip);
      res.json(draft);
    } catch (err) {
      next(err);
    }
  }

  static async publishPolicyDraft(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const { document_number } = req.body;
      if (!document_number) {
        res.status(400).json({ error: 'Validation Error', message: 'document_number is required for publishing' });
        return;
      }
      const result = await GovernanceService.approveAndPublishPolicy(id, document_number, req.user, req.ip);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }

  static async deleteAudit(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      await GovernanceService.deleteAudit(id, req.user, req.ip);
      res.json({ message: 'Audit deleted successfully' });
    } catch (err) {
      next(err);
    }
  }

  static async deleteFinding(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      await GovernanceService.deleteFinding(id, req.user, req.ip);
      res.json({ message: 'Finding deleted successfully' });
    } catch (err) {
      next(err);
    }
  }

  static async deleteActivity(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      await GovernanceService.deleteActivity(id, req.user, req.ip);
      res.json({ message: 'Governance activity deleted successfully' });
    } catch (err) {
      next(err);
    }
  }

  static async deletePolicyDraft(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      await GovernanceService.deletePolicyDraft(id, req.user, req.ip);
      res.json({ message: 'Policy draft deleted successfully' });
    } catch (err) {
      next(err);
    }
  }
}
