import { Request, Response, NextFunction } from 'express';
import { buildFrameworkTemplate } from '../services/frameworkImportService';
import path from 'path';
import { ComplianceService } from '../services/complianceService';
import { streamFileDownload } from '../services/fileStorageService';
import { query } from '../db';

export class ComplianceController {
  static async getDashboardMetrics(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const metrics = await ComplianceService.getDashboardMetrics();
      res.json(metrics);
    } catch (err) {
      next(err);
    }
  }

  // Frameworks
  static async listFrameworks(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const frameworks = await ComplianceService.listFrameworks();
      res.json({ frameworks });
    } catch (err) {
      next(err);
    }
  }

  static async getFrameworkById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const framework = await ComplianceService.getFrameworkById(id);
      res.json(framework);
    } catch (err) {
      next(err);
    }
  }

  static async getFrameworkHierarchy(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      res.json(await ComplianceService.getFrameworkHierarchy(req.params.id));
    } catch (err) {
      next(err);
    }
  }

  static async searchFrameworks(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const search = String(req.query.q || '').trim();
      if (search.length < 2) {
        res.status(400).json({ error: 'Validation Error', message: 'Search query must contain at least two characters.' });
        return;
      }
      res.json({ results: await ComplianceService.searchFrameworks(search) });
    } catch (err) {
      next(err);
    }
  }

  static async createFramework(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { name, version, description, category, authority_body, status } = req.body;
      const clauses = req.body.requirements || req.body.clauses;
      if (!name) {
        res.status(400).json({ error: 'Validation Error', message: 'Framework name is required' });
        return;
      }
      if (!Array.isArray(clauses) || clauses.length === 0) {
        res.status(422).json({ error: 'Validation Error', message: 'At least one framework requirement is required' });
        return;
      }
      const framework = await ComplianceService.createFramework(
        { name, version, description, category, authority_body, status },
        clauses,
        req.user
      );
      res.status(201).json(framework);
    } catch (err) {
      next(err);
    }
  }

  // GET /compliance/requirements/options
  static async listRequirementOptions(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      res.json(await ComplianceService.listRequirementOptions());
    } catch (err) {
      next(err);
    }
  }

  // Requirements / Clauses
  static async getRequirementById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const requirement = await ComplianceService.getRequirementById(id);
      res.json(requirement);
    } catch (err) {
      next(err);
    }
  }

  static async updateAssessment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params; // requirement_id
      const assessment = await ComplianceService.updateAssessment(id, req.body, req.user);
      res.json(assessment);
    } catch (err) {
      next(err);
    }
  }

  // Document Links
  static async linkDocument(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params; // requirement_id
      const { document_id, relevant_section, relationship_type } = req.body;
      if (!document_id) {
        res.status(400).json({ error: 'Validation Error', message: 'document_id is required' });
        return;
      }
      const link = await ComplianceService.linkDocument(id, document_id, relevant_section, relationship_type, req.user);
      res.status(201).json(link);
    } catch (err) {
      next(err);
    }
  }

  static async unlinkDocument(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id, docId } = req.params;
      await ComplianceService.unlinkDocument(id, docId, req.user);
      res.json({ message: 'Document unlinked successfully' });
    } catch (err) {
      next(err);
    }
  }

  // Evidence
  static async addEvidence(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params; // requirement_id
      const file = req.file;
      const data = req.body;

      if (!data.name) {
        res.status(400).json({ error: 'Validation Error', message: 'Evidence name is required' });
        return;
      }

      const evidenceData: any = {
        requirement_id: id,
        name: data.name,
        description: data.description,
        owner: data.owner,
        evidence_date: data.evidence_date,
        external_link: data.external_link,
        refresh_frequency: data.refresh_frequency
      };

      if (file) {
        evidenceData.file_path = file.path;
        evidenceData.file_name = file.originalname;
        evidenceData.file_size = file.size;
        evidenceData.file_mime_type = file.mimetype;
      }

      const evidence = await ComplianceService.addEvidence(evidenceData, req.user);
      res.status(201).json(evidence);
    } catch (err) {
      next(err);
    }
  }

  static async deleteEvidence(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params; // evidence_id
      await ComplianceService.deleteEvidence(id, req.user);
      res.json({ message: 'Evidence deleted successfully' });
    } catch (err) {
      next(err);
    }
  }

  // Gaps
  static async addGap(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params; // requirement_id
      const data = req.body;
      if (!data.gap_description || !data.recommended_remediation || !data.due_date) {
        res.status(400).json({ error: 'Validation Error', message: 'gap_description, recommended_remediation, and due_date are required' });
        return;
      }
      const gap = await ComplianceService.addGap({ ...data, requirement_id: id }, req.user);
      res.status(201).json(gap);
    } catch (err) {
      next(err);
    }
  }

  static async updateGap(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params; // gap_id
      const gap = await ComplianceService.updateGap(id, req.body, req.user);
      res.json(gap);
    } catch (err) {
      next(err);
    }
  }

  // CSV Import
  static async importCsv(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { code, name, version, description, csv_content } = req.body;
      if (!code || !name || !csv_content) {
        res.status(400).json({ error: 'Validation Error', message: 'code, name, and csv_content are required' });
        return;
      }

      // Simple robust CSV line parser
      const lines = (csv_content as string).split(/\r?\n/).filter(l => l.trim().length > 0);
      const clauses: any[] = [];

      for (let i = 1; i < lines.length; i++) { // skip header
        const parts = lines[i].split(',').map(p => p.trim().replace(/^["']|["']$/g, ''));
        if (parts.length >= 2) {
          clauses.push({
            clause_number: parts[0],
            title: parts[1],
            description: parts[2] || parts[1],
            category: parts[3] || 'General Controls',
            subcategory: parts[4] || null
          });
        }
      }

      const framework = await ComplianceService.createFramework(
        { code, name, version: version || '1.0', description, status: 'in_assessment' },
        clauses,
        req.user
      );

      res.status(201).json(framework);
    } catch (err) {
      next(err);
    }
  }

  static async updateFramework(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const framework = await ComplianceService.updateFramework(id, req.body, req.user);
      res.json(framework);
    } catch (err) {
      next(err);
    }
  }

  static async deleteFramework(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      await ComplianceService.deleteFramework(id, req.user);
      res.json({ message: 'Framework deleted successfully' });
    } catch (err) {
      next(err);
    }
  }

  static async verifyFramework(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      res.json(await ComplianceService.verifyFramework(req.params.id, req.user));
    } catch (err) {
      next(err);
    }
  }

  static async updateFrameworkLifecycle(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const framework = await ComplianceService.updateFrameworkLifecycle(req.params.id, req.body.lifecycle_status, req.body.supersedes_framework_id, req.user);
      res.json(framework);
    } catch (err) {
      next(err);
    }
  }

  static async deleteGap(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      await ComplianceService.deleteGap(id, req.user);
      res.json({ message: 'Gap record deleted successfully' });
    } catch (err) {
      next(err);
    }
  }

  static async extractFile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Validation Error', message: 'File is required for clause extraction' });
        return;
      }
      const result = await ComplianceService.parseImportFile(req.file.path, req.file.originalname, req.body.parser as string | undefined, req.body.custom_example as string | undefined);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }

  // GET /compliance/frameworks/import-template
  static async downloadFrameworkTemplate(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const buffer = await buildFrameworkTemplate();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="Framework Import Template.xlsx"');
      res.send(Buffer.from(buffer as ArrayBuffer));
    } catch (err) {
      next(err);
    }
  }

  // GET /compliance/evidence/:id/download
  static async downloadEvidence(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const result = await query<{ file_path: string; file_name: string; file_mime_type: string; name: string }>(
        'SELECT file_path, file_name, file_mime_type, name FROM evidence WHERE id = $1',
        [id]
      );
      if (result.rows.length === 0) {
        res.status(404).json({ error: 'Not Found', message: 'Evidence record not found.' });
        return;
      }
      const { file_path, file_name, file_mime_type } = result.rows[0];
      if (!file_path) {
        res.status(404).json({ error: 'Not Found', message: 'No file attached to this evidence record.' });
        return;
      }
      streamFileDownload(res, file_path, file_name || path.basename(file_path), file_mime_type);
    } catch (err) {
      next(err);
    }
  }
}
