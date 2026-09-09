import { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import { DocumentService } from '../services/documentService';
import { streamFileDownload, streamFileInline, detectMimeType } from '../services/fileStorageService';

export class DocumentController {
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

      if (!data.title || !data.document_type || !data.start_date || !data.end_date) {
        res.status(400).json({ error: 'Validation Error', message: 'title, document_type, start_date, and end_date are required' });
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
        preview_html: data.preview_html || null
      };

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

      if (ext === '.pdf' || mime === 'application/pdf') {
        // Stream PDF inline for browser's built-in PDF viewer
        streamFileInline(res, doc.file_path, doc.file_name || 'document.pdf', mime);
        return;
      }

      // For DOCX/TXT/MD: return previewHtml if already extracted; otherwise re-extract
      let html = (doc as any).preview_html || null;
      let warning: string | undefined;

      if (!html) {
        const { extractFileContent } = await import('../services/fileStorageService');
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
