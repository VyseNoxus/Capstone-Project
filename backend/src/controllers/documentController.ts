import { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import { DocumentService } from '../services/documentService';
import { streamFileDownload, detectMimeType, extractFileContent } from '../services/fileStorageService';
import { extractPolicyReviewMetadata } from '../utils/policyReviewExtraction';

export class DocumentController {
  static async getRepositoryBaseline(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { drive_id, root_item_id } = req.query;
      if (!drive_id || !root_item_id) { res.status(400).json({ error: 'Validation Error', message: 'drive_id and root_item_id are required' }); return; }
      res.json(await DocumentService.getRepositoryBaseline(String(drive_id), String(root_item_id)));
    } catch (error) { next(error); }
  }

  static async establishRepositoryBaseline(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { drive_id, root_item_id } = req.body;
      if (!drive_id || !root_item_id) { res.status(400).json({ error: 'Validation Error', message: 'drive_id and root_item_id are required' }); return; }
      await DocumentService.establishRepositoryBaseline(drive_id, root_item_id, req.user, req.ip);
      res.status(204).send();
    } catch (error) { next(error); }
  }

  static async reconcileRepositoryDocument(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      res.json(await DocumentService.reconcileRepositoryDocument(req.body, req.user, req.ip));
    } catch (error) { next(error); }
  }

  static async markMissingRepositoryDocuments(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { drive_id, present_item_ids } = req.body;
      if (!drive_id || !Array.isArray(present_item_ids)) { res.status(400).json({ error: 'Validation Error', message: 'drive_id and present_item_ids are required' }); return; }
      res.json(await DocumentService.markMissingRepositoryDocuments(drive_id, present_item_ids, req.user, req.ip));
    } catch (error) { next(error); }
  }

  static async analyzePolicyPdf(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const file = req.file;
      const isPdf = file?.mimetype === 'application/pdf' || file?.originalname.toLowerCase().endsWith('.pdf');
      const isDocx = file?.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || file?.originalname.toLowerCase().endsWith('.docx');
      if (!file || (!isPdf && !isDocx)) {
        res.status(400).json({ error: 'Validation Error', message: 'A PDF or DOCX file is required for policy analysis.' });
        return;
      }
      let text = '';
      if (isPdf) {
        let pdfParse: any = require('pdf-parse');
        if (pdfParse.default) pdfParse = pdfParse.default;
        const parsed = await pdfParse(file.buffer);
        text = (parsed.text || '').trim();
      } else {
        const mammoth: any = require('mammoth');
        const parsed = await mammoth.extractRawText({ buffer: file.buffer });
        text = (parsed.value || '').trim();
      }
      if (!text) {
        res.json({ ...extractPolicyReviewMetadata(''), warning: `No extractable text was found in this ${isPdf ? 'PDF' : 'DOCX'} file.` });
        return;
      }
      res.json(extractPolicyReviewMetadata(text));
    } catch (error) {
      next(error);
    }
  }

  static async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { search, type, status, department } = req.query;
      const result = await DocumentService.listDocuments({
        search: search as string,
        type: type as string,
        status: status as string,
        department: department as string
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }

  static async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const doc = await DocumentService.getDocumentById(id);
      res.json(doc);
    } catch (err) {
      next(err);
    }
  }

  // GET /documents/next-number?type=policy&department=IT
  static async getNextNumber(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { type, department } = req.query;
      if (!type) {
        res.status(400).json({ error: 'Validation Error', message: 'type is required' });
        return;
      }
      const nextNumber = await DocumentService.generateNextDocumentNumber(
        type as string,
        department as string | undefined
      );
      res.json({ document_number: nextNumber });
    } catch (err) {
      next(err);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const file = req.file;
      const data = req.body;

      if (!data.title || !data.document_type) {
        res.status(400).json({ error: 'Validation Error', message: 'title and document_type are required' });
        return;
      }

      const docData: any = {
        title: data.title,
        document_number: data.document_number || undefined, // auto-generated in service if absent
        document_type: data.document_type,
        department: data.department,
        owner_id: data.owner_id,
        owner_name: data.owner_name,
        version: data.version || '1.0',
        renewal_duration_months: parseInt(data.renewal_duration_months || '12', 10),
        start_date: data.start_date,
        end_date: data.end_date,
        content_summary: data.content_summary,
        file_content_text: data.file_content_text,
        preview_html: data.preview_html || null,
        storage_provider: data.storage_provider,
        repository_site_id: data.repository_site_id,
        repository_drive_id: data.repository_drive_id,
        repository_item_id: data.repository_item_id,
        repository_web_url: data.repository_web_url,
        repository_path: data.repository_path,
        repository_etag: data.repository_etag,
        repository_content_etag: data.repository_content_etag,
        is_repository_baseline: data.is_repository_baseline === 'true',
        review_cycle_value: data.review_cycle_value ? parseInt(data.review_cycle_value, 10) : undefined,
        review_cycle_unit: data.review_cycle_unit,
        review_cycle_text: data.review_cycle_text,
        metadata_status: data.metadata_status
      };

      if (data.file_name) docData.file_name = data.file_name;
      if (data.file_size) docData.file_size = parseInt(data.file_size, 10);
      if (data.file_mime_type) docData.file_mime_type = data.file_mime_type;

      if (file) {
        docData.file_path = file.path;
        docData.file_name = file.originalname;
        docData.file_size = file.size;
        docData.file_mime_type = file.mimetype;
      }

      const doc = await DocumentService.createDocument(docData, req.user, req.ip);
      res.status(201).json(doc);
    } catch (err) {
      next(err);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const file = req.file;
      const data = req.body;

      const updates: any = { ...data };
      if (data.renewal_duration_months) updates.renewal_duration_months = parseInt(data.renewal_duration_months, 10);
      if (data.review_cycle_value) updates.review_cycle_value = parseInt(data.review_cycle_value, 10);
      if (file) {
        updates.file_path = file.path;
        updates.file_name = file.originalname;
        updates.file_size = file.size;
        updates.file_mime_type = file.mimetype;
      }

      const doc = await DocumentService.updateDocument(id, updates, req.user, req.ip);
      res.json(doc);
    } catch (err) {
      next(err);
    }
  }

  static async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      await DocumentService.deleteDocument(id, req.user, req.ip);
      res.json({ message: 'Document deleted successfully' });
    } catch (err) {
      next(err);
    }
  }

  // GET /documents/:id/download — always triggers browser download dialog
  static async downloadFile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const doc = await DocumentService.getDocumentById(id);
      if (!doc.file_path) {
        res.status(404).json({ error: 'Not Found', message: 'No file attached to this document.' });
        return;
      }
      streamFileDownload(res, doc.file_path, doc.file_name || path.basename(doc.file_path), doc.file_mime_type);
    } catch (err) {
      next(err);
    }
  }

  // GET /documents/:id/preview — PDF streams inline; others return HTML content
  static async previewFile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const doc = await DocumentService.getDocumentById(id);

      if (!doc.file_path || !fs.existsSync(doc.file_path)) {
        if ((doc as any).preview_html) {
          res.json({ html: (doc as any).preview_html });
          return;
        }
        res.status(404).json({ error: 'Not Found', message: 'No file found for preview.' });
        return;
      }

      const ext = path.extname(doc.file_name || doc.file_path).toLowerCase();
      const mime = doc.file_mime_type || detectMimeType(doc.file_path, doc.file_name);

      // Return extracted text for PDFs instead of relying on the browser PDF extension,
      // which can render authenticated Blob URLs as a blank iframe.
      let html = (doc as any).preview_html || null;
      let warning: string | undefined;

      if (ext === '.pdf' || mime === 'application/pdf' || !html || html.includes('Uploaded policy document:')) {
        const result = await extractFileContent(doc.file_path, mime, doc.file_name || '');
        html = result.html;
        warning = result.warning;
      }

      res.json({ html: html || null, warning });
    } catch (err) {
      next(err);
    }
  }
}
