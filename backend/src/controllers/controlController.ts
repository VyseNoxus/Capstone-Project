import { NextFunction, Request, Response } from 'express';
import { ControlService } from '../services/controlService';
import { ControlExcelService } from '../services/controlExcelService';
import { EvidenceService } from '../services/evidenceService';
import { streamFileDownload } from '../services/fileStorageService';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export class ControlController {
  static async exportExcel(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.attachment('control-library.xlsx').type(XLSX_TYPE).send(await ControlExcelService.exportWorkbook()); } catch (error) { next(error); }
  }

  static async downloadExcelTemplate(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.attachment('control-library-template.xlsx').type(XLSX_TYPE).send(await ControlExcelService.templateWorkbook()); } catch (error) { next(error); }
  }

  static async stageExcelImport(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.file) { res.status(400).json({ error: 'Validation Error', message: 'Choose an Excel workbook (.xlsx) to import.' }); return; }
      res.json(await ControlExcelService.stageWorkbook(req.file.buffer));
    } catch (error) { next(error); }
  }

  static async confirmExcelImport(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.body?.token) { res.status(400).json({ error: 'Validation Error', message: 'token is required' }); return; }
      res.json(await ControlExcelService.confirmImport(req.body.token, req.user));
    } catch (error) { next(error); }
  }

  static async listControls(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.json(await ControlService.listControls(req.query)); } catch (error) { next(error); }
  }

  static async getControl(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.json(await ControlService.getControl(req.params.id)); } catch (error) { next(error); }
  }

  static async createControl(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.status(201).json(await ControlService.createControl(req.body, req.user)); } catch (error) { next(error); }
  }

  static async updateControl(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.json(await ControlService.updateControl(req.params.id, req.body, req.user)); } catch (error) { next(error); }
  }

  static async deleteControl(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.json(await ControlService.deleteControl(req.params.id, req.user)); } catch (error) { next(error); }
  }

  static async addRequirementLink(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.body.framework_requirement_id) {
        res.status(400).json({ error: 'Validation Error', message: 'framework_requirement_id is required' });
        return;
      }
      res.status(201).json(await ControlService.addRequirementLink(req.params.id, req.body, req.user));
    } catch (error) { next(error); }
  }

  static async setRequirementLinks(req: Request, res: Response, next: NextFunction) {
    try { res.json(await ControlService.setRequirementLinks(req.params.id, req.body.requirement_ids, req.user)); } catch (error) { next(error); }
  }

  static async removeRequirementLink(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await ControlService.removeRequirementLink(req.params.id, req.params.requirementId, req.user);
      res.status(204).send();
    } catch (error) { next(error); }
  }

  static async addRiskLink(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.body.risk_id) {
        res.status(400).json({ error: 'Validation Error', message: 'risk_id is required' });
        return;
      }
      res.status(201).json(await ControlService.addRiskLink(req.params.id, req.body, req.user));
    } catch (error) { next(error); }
  }

  static async listEvidence(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.json(await ControlService.listEvidence(req.query)); } catch (error) { next(error); }
  }

  static async createEvidence(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.status(201).json(await ControlService.createEvidence(req.body, req.user)); } catch (error) { next(error); }
  }

  static async updateEvidence(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.json(await ControlService.updateEvidence(req.params.id, req.body, req.user)); } catch (error) { next(error); }
  }

  static async getEvidence(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.json(await EvidenceService.getEvidence(req.params.id)); } catch (error) { next(error); }
  }

  static async openEvidencePeriod(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.status(201).json(await EvidenceService.openPeriod(req.params.id, req.body, req.user)); } catch (error) { next(error); }
  }

  static async updateEvidencePeriod(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.json(await EvidenceService.updateOpenPeriod(req.params.id, req.params.periodId, req.body, req.user)); } catch (error) { next(error); }
  }

  static async submitEvidencePeriod(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.json(await EvidenceService.submitPeriod(req.params.id, req.params.periodId, req.body, req.file, req.user)); } catch (error) { next(error); }
  }

  static async reopenEvidencePeriod(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.json(await EvidenceService.reopenPeriod(req.params.id, req.params.periodId, req.user)); } catch (error) { next(error); }
  }

  static async downloadEvidencePeriod(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const file = await EvidenceService.getPeriodFile(req.params.id, req.params.periodId);
      if (!file) { res.status(404).json({ error: 'Not Found', message: 'No file attached to this period.' }); return; }
      streamFileDownload(res, file.file_path, file.file_name, file.file_mime_type);
    } catch (error) { next(error); }
  }

  static async linkEvidence(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.body.evidence_id) {
        res.status(400).json({ error: 'Validation Error', message: 'evidence_id is required' });
        return;
      }
      res.status(201).json(await ControlService.linkEvidence(req.params.id, req.body, req.user));
    } catch (error) { next(error); }
  }

  static async createTest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.status(201).json(await ControlService.createTest(req.params.id, req.body, req.user)); } catch (error) { next(error); }
  }
}
