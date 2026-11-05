import { Request, Response, NextFunction } from 'express';
import { GovernanceService } from '../services/governanceService';
import { AuditExcelService } from '../services/auditExcelService';
import { ComplianceService } from '../services/complianceService';
import { AiService } from '../services/aiService';
import { query } from '../db';
import fs from 'fs';
import path from 'path';
import { extractFileContent, streamFileDownload } from '../services/fileStorageService';

export class GovernanceController {
  static async stageAuditExcelImport(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.file?.buffer) { res.status(400).json({ error: 'Validation Error', message: 'An XLSX file is required.' }); return; }
      res.json(await AuditExcelService.stageWorkbook(req.file.buffer, req.body.sheet || req.query.sheet as string | undefined));
    } catch (error) { next(error); }
  }

  static async confirmAuditExcelImport(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.json(await AuditExcelService.confirmImport(req.body.token, req.body.decisions || [], req.user, req.ip)); } catch (error) { next(error); }
  }

  static async exportAuditExcel(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { const workbook = await AuditExcelService.exportWorkbook(); res.attachment('governance-audit-register.xlsx').type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(workbook); } catch (error) { next(error); }
  }

  static async downloadAuditExcelTemplate(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try { const workbook = await AuditExcelService.templateWorkbook(); res.attachment('governance-audit-import-template.xlsx').type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(workbook); } catch (error) { next(error); }
  }

  static async listDocumentGovernance(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const documents = await GovernanceService.listDocumentGovernance({ type: req.query.type as string, status: req.query.status as string, frameworkId: req.query.framework_id as string, search: req.query.search as string });
      res.json({ documents });
    } catch (error) { next(error); }
  }

  static async getDocumentGovernance(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.json(await GovernanceService.getDocumentGovernance(req.params.documentId)); } catch (error) { next(error); }
  }

  static async updateDocumentGovernance(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await GovernanceService.updateDocumentGovernance(req.params.documentId, req.body.governance_status, req.body.comments, req.user, req.ip);
      res.json(result);
    } catch (error) { next(error); }
  }

  static async addDocumentMapping(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const mapping = await GovernanceService.addDocumentMapping(req.params.documentId, req.body.requirement_id, req.body, req.user, req.ip);
      res.status(201).json(mapping);
    } catch (error) { next(error); }
  }

  static async updateDocumentMapping(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { res.json(await GovernanceService.updateDocumentMapping(req.params.mappingId, req.body.status, req.user, req.ip)); } catch (error) { next(error); }
  }

  static async deleteDocumentMapping(req: Request, res: Response, next: NextFunction): Promise<void> {
    try { await GovernanceService.deleteDocumentMapping(req.params.mappingId, req.user, req.ip); res.status(204).send(); } catch (error) { next(error); }
  }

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

  // Audit Findings
  static async createFinding(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { auditId } = req.params;
      const finding = await GovernanceService.createFinding(auditId, req.body, req.user, req.ip);
      res.status(201).json(finding);
    } catch (err) {
      next(err);
    }
  }

  static async updateFinding(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { findingId } = req.params;
      const finding = await GovernanceService.updateFinding(findingId, req.body, req.user, req.ip);
      res.json(finding);
    } catch (err) {
      next(err);
    }
  }

  // Governance Activities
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

  static async getActivityById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const activity = await GovernanceService.getActivityById(id);
      res.json(activity);
    } catch (err) {
      next(err);
    }
  }

  static async searchLinkableActivityRecords(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { entity_type, search } = req.query;
      const records = await GovernanceService.searchLinkableRecords(entity_type as any, search as string);
      res.json({ records });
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

  // Policy Governance
  static async listPolicyDrafts(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const drafts = await GovernanceService.listPolicyDrafts();
      res.json({ drafts, policies: drafts });
    } catch (err) {
      next(err);
    }
  }

  static async getPolicyDraftById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const policy = await GovernanceService.getPolicyDraftById(id);
      res.json(policy);
    } catch (err) {
      next(err);
    }
  }

  static async createPolicyDraft(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const payload = { ...req.body };
      if (req.file) {
        payload.file_path = req.file.path;
        payload.file_name = req.file.originalname;
        payload.file_size = req.file.size;
        payload.file_mime_type = req.file.mimetype;
      }
      const policy = await GovernanceService.createPolicyDraft(payload, req.user, req.ip);
      res.status(201).json(policy);
    } catch (err) {
      next(err);
    }
  }

  static async updatePolicyDraft(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const policy = await GovernanceService.updatePolicyDraft(id, req.body, req.user, req.ip);
      res.json(policy);
    } catch (err) {
      next(err);
    }
  }

  static async submitForReview(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const policy = await GovernanceService.submitPolicyForReview(id, req.user, req.ip);
      res.json(policy);
    } catch (err) {
      next(err);
    }
  }

  static async requestChanges(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const { comments } = req.body;
      const policy = await GovernanceService.requestPolicyChanges(id, comments || 'Changes requested', req.user, req.ip);
      res.json(policy);
    } catch (err) {
      next(err);
    }
  }

  static async approvePolicy(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const { comments } = req.body;
      const result = await GovernanceService.approvePolicy(id, comments, req.user, req.ip);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }

  static async rejectPolicy(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const { comments } = req.body;
      const policy = await GovernanceService.rejectPolicy(id, comments || 'Rejected', req.user, req.ip);
      res.json(policy);
    } catch (err) {
      next(err);
    }
  }

  static async startNewRevision(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const { change_summary } = req.body;
      const policy = await GovernanceService.startNewRevision(id, change_summary, req.user, req.ip);
      res.json(policy);
    } catch (err) {
      next(err);
    }
  }

  static async publishPolicyDraft(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const { document_number } = req.body;
      const result = await GovernanceService.approvePolicy(id, `Published as ${document_number || 'active policy'}`, req.user, req.ip);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }

  // Framework Mappings
  static async addMapping(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const { requirement_id, is_ai_suggested, notes } = req.body;
      const mapping = await GovernanceService.addPolicyMapping(id, requirement_id, is_ai_suggested, notes, req.user);
      res.status(201).json(mapping);
    } catch (err) {
      next(err);
    }
  }

  static async updateMappingStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { mappingId } = req.params;
      const { status } = req.body;
      const mapping = await GovernanceService.updateMappingStatus(mappingId, status, req.user);
      res.json(mapping);
    } catch (err) {
      next(err);
    }
  }

  static async deleteMapping(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { mappingId } = req.params;
      await GovernanceService.deletePolicyMapping(mappingId, req.user);
      res.json({ message: 'Mapping removed' });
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

  // AI Assistance Endpoints
  static async aiRewrite(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { text, instruction } = req.body;
      if (!text) {
        res.status(400).json({ error: 'Validation Error', message: 'text is required' });
        return;
      }
      const rewritten = await AiService.rewriteText(text, instruction || 'Make clearer and more authoritative');
      res.json({ result: rewritten });
    } catch (err) {
      next(err);
    }
  }

  static async aiSuggestMissing(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { title, content } = req.body;
      const suggestions = await AiService.suggestMissingSections(title || 'Policy', content || '');
      res.json({ suggestions });
    } catch (err) {
      next(err);
    }
  }

  static async aiSuggestMappings(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { title, content } = req.body;
      const suggestions = await ComplianceService.suggestMappingsForPolicy(title || '', content || '');
      res.json({ suggestions });
    } catch (err) {
      next(err);
    }
  }

  static async aiSummarizeDiff(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { old_content, new_content } = req.body;
      const summary = await AiService.summarizeChanges(old_content || '', new_content || '');
      res.json({ summary });
    } catch (err) {
      next(err);
    }
  }

  static async downloadFile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const policy = await GovernanceService.getPolicyDraftById(id);
      if (!policy.file_path) {
        res.status(404).json({ error: 'Not Found', message: 'No file attached to this policy draft.' });
        return;
      }
      streamFileDownload(res, policy.file_path, policy.file_name || path.basename(policy.file_path), (policy as any).file_mime_type);
    } catch (err) {
      next(err);
    }
  }

  static async previewPolicyFile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const policy = await GovernanceService.getPolicyDraftById(req.params.id);
      if (!policy.file_path) {
        res.status(404).json({ error: 'Not Found', message: 'No file attached to this policy draft.' });
        return;
      }
      const preview = await extractFileContent(policy.file_path, policy.file_mime_type || '', policy.file_name || path.basename(policy.file_path));
      res.json(preview);
    } catch (err) {
      next(err);
    }
  }

  // Download an evidence file attached to an audit finding
  // GET /governance/findings/:findingId/evidence/download
  static async downloadFindingEvidence(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { findingId } = req.params;
      const result = await query<{ evidence_file_path: string; evidence_file_name: string; evidence_mime_type: string }>(
        'SELECT evidence_file_path, evidence_file_name, evidence_mime_type FROM audit_findings WHERE id = $1',
        [findingId]
      );
      if (result.rows.length === 0) {
        res.status(404).json({ error: 'Not Found', message: 'Finding not found.' });
        return;
      }
      const { evidence_file_path, evidence_file_name, evidence_mime_type } = result.rows[0];
      if (!evidence_file_path) {
        res.status(404).json({ error: 'Not Found', message: 'No evidence file attached to this finding.' });
        return;
      }
      streamFileDownload(res, evidence_file_path, evidence_file_name || path.basename(evidence_file_path), evidence_mime_type);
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

  static async deletePolicyDraft(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      await GovernanceService.deletePolicyDraft(id, req.user, req.ip);
      res.json({ message: 'Policy deleted successfully and ID freed' });
    } catch (err) {
      next(err);
    }
  }
}
