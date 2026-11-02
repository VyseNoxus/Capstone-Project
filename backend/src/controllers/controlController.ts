import { NextFunction, Request, Response } from 'express';
import { ControlService } from '../services/controlService';

export class ControlController {
  static async listControls(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.json(await ControlService.listControls(req.query)); } catch (error) { next(error); }
  }

  static async getControl(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.json(await ControlService.getControl(req.params.id)); } catch (error) { next(error); }
  }

  static async createControl(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.status(201).json(await ControlService.createControl(req.body, req.user, req.ip)); } catch (error) { next(error); }
  }

  static async updateControl(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.json(await ControlService.updateControl(req.params.id, req.body, req.user, req.ip)); } catch (error) { next(error); }
  }

  static async addRequirementLink(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.body.framework_requirement_id) {
        res.status(400).json({ error: 'Validation Error', message: 'framework_requirement_id is required' });
        return;
      }
      res.status(201).json(await ControlService.addRequirementLink(req.params.id, req.body, req.user, req.ip));
    } catch (error) { next(error); }
  }

  static async removeRequirementLink(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await ControlService.removeRequirementLink(req.params.id, req.params.requirementId, req.user, req.ip);
      res.status(204).send();
    } catch (error) { next(error); }
  }

  static async addRiskLink(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.body.risk_id) {
        res.status(400).json({ error: 'Validation Error', message: 'risk_id is required' });
        return;
      }
      res.status(201).json(await ControlService.addRiskLink(req.params.id, req.body, req.user, req.ip));
    } catch (error) { next(error); }
  }

  static async listEvidence(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.json(await ControlService.listEvidence(req.query)); } catch (error) { next(error); }
  }

  static async createEvidence(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.status(201).json(await ControlService.createEvidence(req.body, req.user, req.ip)); } catch (error) { next(error); }
  }

  static async linkEvidence(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.body.evidence_id) {
        res.status(400).json({ error: 'Validation Error', message: 'evidence_id is required' });
        return;
      }
      res.status(201).json(await ControlService.linkEvidence(req.params.id, req.body, req.user, req.ip));
    } catch (error) { next(error); }
  }

  static async createTest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.status(201).json(await ControlService.createTest(req.params.id, req.body, req.user, req.ip)); } catch (error) { next(error); }
  }
}
