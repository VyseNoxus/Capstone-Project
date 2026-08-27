import { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import { DocumentService } from '../services/documentService';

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

  static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const file = req.file;
      const data = req.body;

      if (!data.title || !data.document_number || !data.document_type || !data.start_date || !data.end_date) {
        res.status(400).json({ error: 'Validation Error', message: 'title, document_number, document_type, start_date, and end_date are required' });
        return;
      }

      const docData: any = {
        title: data.title,
        document_number: data.document_number,
        document_type: data.document_type,
        department: data.department,
        owner_id: data.owner_id,
        owner_name: data.owner_name,
        version: data.version || '1.0',
        renewal_duration_months: parseInt(data.renewal_duration_months || '12', 10),
        start_date: data.start_date,
        end_date: data.end_date,
        content_summary: data.content_summary,
        file_content_text: data.file_content_text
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

  static async downloadFile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const doc = await DocumentService.getDocumentById(id);
      if (!doc.file_path || !fs.existsSync(doc.file_path)) {
        res.status(404).json({ error: 'Not Found', message: 'Uploaded file not found on disk' });
        return;
      }
      res.download(doc.file_path, doc.file_name || path.basename(doc.file_path));
    } catch (err) {
      next(err);
    }
  }
}
