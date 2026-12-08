import { Request, Response, NextFunction } from 'express';
import { RiskService } from '../services/riskService';
import { RiskExcelService, RiskSheetKey } from '../services/riskExcelService';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export class RiskController {
  // Excel workbook (Enterprise Risk Register, Risk Assessment, Risk Items, Risk Exceptions)
  static async exportWorkbook(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      res.attachment(`risk-register-${stamp}.xlsx`).type(XLSX_TYPE).send(await RiskExcelService.exportWorkbook());
    } catch (err) {
      next(err);
    }
  }

  static async downloadTemplate(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      res.attachment('risk-import-template.xlsx').type(XLSX_TYPE).send(await RiskExcelService.exportWorkbook({ empty: true }));
    } catch (err) {
      next(err);
    }
  }

  static async stageImport(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.file?.buffer) {
        res.status(400).json({ error: 'Validation Error', message: 'An .xlsx workbook is required.' });
        return;
      }
      res.json(await RiskExcelService.stageWorkbook(req.file.buffer));
    } catch (err) {
      next(err);
    }
  }

  static async confirmImport(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { token, sheets } = req.body as { token?: string; sheets?: RiskSheetKey[] };
      if (!token) {
        res.status(400).json({ error: 'Validation Error', message: 'An import token is required.' });
        return;
      }
      res.json(await RiskExcelService.confirmImport(token, Array.isArray(sheets) ? sheets : undefined, req.user));
    } catch (err) {
      next(err);
    }
  }

  static async getDashboardMetrics(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const metrics = await RiskService.getDashboardMetrics();
      res.json(metrics);
    } catch (err) {
      next(err);
    }
  }

  // Risk Register
  static async listRisks(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { search, owner, category, status, rating, year } = req.query;
      const risks = await RiskService.listRisks({
        search: search as string,
        owner: owner as string,
        category: category as string,
        status: status as string,
        rating: rating as string,
        year: year as string
      });
      res.json({ risks });
    } catch (err) {
      next(err);
    }
  }

  static async getRiskById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const risk = await RiskService.getRiskById(id);
      res.json(risk);
    } catch (err) {
      next(err);
    }
  }

  static async createRisk(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const risk = await RiskService.createRisk(req.body, req.user);
      res.status(201).json(risk);
    } catch (err) {
      next(err);
    }
  }

  static async updateRisk(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const risk = await RiskService.updateRisk(id, req.body, req.user);
      res.json(risk);
    } catch (err) {
      next(err);
    }
  }

  static async updateAssessment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params; // risk_id
      const assessment = await RiskService.updateAssessment(id, req.body, req.user);
      res.json(assessment);
    } catch (err) {
      next(err);
    }
  }

  static async updateTreatment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params; // risk_id
      const treatment = await RiskService.updateTreatment(id, req.body, req.user);
      res.json(treatment);
    } catch (err) {
      next(err);
    }
  }

  static async addRemark(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params; // risk_id
      const { comment_type, comment_text } = req.body;
      if (!['c_and_g', 'bu'].includes(comment_type)) {
        res.status(400).json({ error: 'Validation Error', message: 'Choose who the remark is from (C&G or BU).' });
        return;
      }
      if (!String(comment_text || '').trim()) {
        res.status(400).json({ error: 'Validation Error', message: 'Enter the remark text before adding it.' });
        return;
      }
      const remark = await RiskService.addRemark(id, comment_type, comment_text, req.user);
      res.status(201).json(remark);
    } catch (err) {
      next(err);
    }
  }

  // Scoring Matrix
  static async getActiveMatrix(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const matrix = await RiskService.getActiveMatrix();
      res.json(matrix);
    } catch (err) {
      next(err);
    }
  }

  static async listMatrices(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const matrices = await RiskService.listMatrices();
      res.json({ matrices });
    } catch (err) {
      next(err);
    }
  }

  static async saveMatrix(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const matrix = await RiskService.saveMatrix(req.body, req.user);
      res.json(matrix);
    } catch (err) {
      next(err);
    }
  }

  // Deviations
  static async listDeviations(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { search, status, business_unit } = req.query;
      const deviations = await RiskService.listDeviations({
        search: search as string,
        status: status as string,
        business_unit: business_unit as string
      });
      res.json({ deviations });
    } catch (err) {
      next(err);
    }
  }

  static async createDeviation(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const deviation = await RiskService.createDeviation(req.body, req.user);
      res.status(201).json(deviation);
    } catch (err) {
      next(err);
    }
  }

  static async updateDeviation(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const deviation = await RiskService.updateDeviation(id, req.body, req.user);
      res.json(deviation);
    } catch (err) {
      next(err);
    }
  }

  static async deleteRisk(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      await RiskService.deleteRisk(id, req.user);
      res.json({ message: 'Risk record deleted successfully' });
    } catch (err) {
      next(err);
    }
  }

  static async deleteDeviation(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      await RiskService.deleteDeviation(id, req.user);
      res.json({ message: 'Risk exception deleted successfully' });
    } catch (err) {
      next(err);
    }
  }

  // Risk Factors
  static async listFactors(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // Accept matrixId from path param OR query string (for /matrices/factors?matrix_id=...)
      const matrixId = (req.params.matrixId && req.params.matrixId !== 'factors')
        ? req.params.matrixId
        : (req.query.matrix_id as string | undefined);
      res.json({ factors: await RiskService.listFactors(matrixId) });
    } catch (err) {
      next(err);
    }
  }

  static async createFactor(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const matrixId = (req.params.matrixId && req.params.matrixId !== 'factors')
        ? req.params.matrixId
        : req.body.matrix_id;
      if (!matrixId) {
        res.status(400).json({ error: 'Validation Error', message: 'matrix_id is required' });
        return;
      }
      const factor = await RiskService.createFactor(matrixId, req.body, req.user);
      res.status(201).json(factor);
    } catch (err) {
      next(err);
    }
  }

  static async updateFactor(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const factor = await RiskService.updateFactor(id, req.body, req.user);
      res.json(factor);
    } catch (err) {
      next(err);
    }
  }

  static async deleteFactor(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      await RiskService.deleteFactor(id, req.user);
      res.json({ message: 'Factor deleted successfully' });
    } catch (err) {
      next(err);
    }
  }

  static async updateCalculationMethod(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { matrixId } = req.params;
      const { factor_calculation_method, impact_factor_method, method } = req.body;
      const matrix = await RiskService.updateCalculationMethod(matrixId, {
        factor_calculation_method: factor_calculation_method ?? method,
        impact_factor_method,
      }, req.user);
      res.json(matrix);
    } catch (err) {
      next(err);
    }
  }
}
