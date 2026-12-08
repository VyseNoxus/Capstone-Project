import { Request, Response, NextFunction } from 'express';
import { RiskProgrammeService } from '../services/riskProgrammeService';

type Handler = (req: Request, res: Response) => Promise<void>;
const handle = (fn: Handler) => async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    await fn(req, res);
  } catch (err) {
    next(err);
  }
};

const str = (value: unknown) => (typeof value === 'string' ? value : undefined);

export class RiskProgrammeController {
  // Risk Assessments
  static listAssessments = handle(async (req, res) => {
    const assessments = await RiskProgrammeService.listAssessments({ status: str(req.query.status), search: str(req.query.search) });
    res.json({ assessments });
  });

  static getAssessment = handle(async (req, res) => {
    res.json(await RiskProgrammeService.getAssessment(req.params.id));
  });

  static createAssessment = handle(async (req, res) => {
    res.status(201).json(await RiskProgrammeService.createAssessment(req.body, req.user));
  });

  static updateAssessment = handle(async (req, res) => {
    res.json(await RiskProgrammeService.updateAssessment(req.params.id, req.body, req.user));
  });

  static deleteAssessment = handle(async (req, res) => {
    await RiskProgrammeService.deleteAssessment(req.params.id, req.user);
    res.json({ message: 'Risk assessment deleted successfully' });
  });

  // Risk Items
  static listItems = handle(async (req, res) => {
    const items = await RiskProgrammeService.listItems({
      status: str(req.query.status),
      assessment_id: str(req.query.assessment_id),
      severity: str(req.query.severity),
      search: str(req.query.search),
    });
    res.json({ items });
  });

  static createItem = handle(async (req, res) => {
    res.status(201).json(await RiskProgrammeService.createItem(req.body, req.user));
  });

  static updateItem = handle(async (req, res) => {
    res.json(await RiskProgrammeService.updateItem(req.params.id, req.body, req.user));
  });

  static deleteItem = handle(async (req, res) => {
    await RiskProgrammeService.deleteItem(req.params.id, req.user);
    res.json({ message: 'Risk item deleted successfully' });
  });
}
