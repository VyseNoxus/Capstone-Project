import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { NextFunction, Request, Response } from 'express';
import { fileSecurityScanner } from '../services/fileSecurityScanner';

const uploadsDir = process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads');
const maxFileSize = 50 * 1024 * 1024;
const allowedExtensions = new Set(['.pdf', '.docx', '.doc', '.xlsx', '.txt', '.md', '.csv', '.png', '.jpg', '.jpeg']);
const allowedMimeTypes = new Set([
  'application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain', 'text/markdown', 'text/csv', 'image/png', 'image/jpeg', 'application/octet-stream',
]);

if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname);
    const baseName = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
    cb(null, `${baseName}-${uniqueSuffix}${ext}`);
  }
});

const fileFilter: multer.Options['fileFilter'] = (_req, file, cb) => {
  const extension = path.extname(file.originalname).toLowerCase();
  if (!allowedExtensions.has(extension) || !allowedMimeTypes.has(file.mimetype)) {
    return cb(new multer.MulterError('LIMIT_UNEXPECTED_FILE', 'file'));
  }
  cb(null, true);
};

export const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: maxFileSize
  }
});

export const memoryUpload = multer({ storage: multer.memoryStorage(), fileFilter, limits: { fileSize: maxFileSize } });

const signatureMatches = (file: Express.Multer.File): boolean => {
  const buffer = file.buffer || fs.readFileSync(file.path);
  const extension = path.extname(file.originalname).toLowerCase();
  const startsWith = (value: number[]) => buffer.subarray(0, value.length).equals(Buffer.from(value));
  if (extension === '.pdf') return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  if (extension === '.png') return startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (['.jpg', '.jpeg'].includes(extension)) return startsWith([0xff, 0xd8, 0xff]);
  if (['.docx', '.xlsx'].includes(extension)) {
    const isZip = startsWith([0x50, 0x4b, 0x03, 0x04]);
    const marker = extension === '.docx' ? 'word/' : 'xl/';
    return isZip && buffer.includes(Buffer.from(marker));
  }
  if (['.doc'].includes(extension)) return startsWith([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  return ['.txt', '.md', '.csv'].includes(extension) && !buffer.subarray(0, 1024).includes(Buffer.from([0x00]));
};

export const validateUploadedFile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const file = req.file;
  if (!file) return next();
  try {
    if (file.size === 0 || file.size > maxFileSize || !signatureMatches(file)) {
      if (file.path) fs.unlinkSync(file.path);
      res.status(400).json({ error: 'Validation Error', message: 'The uploaded file is empty, unsupported, or does not match its declared type.' });
      return;
    }
    if (file.path) await fileSecurityScanner.scan(file.path);
    next();
  } catch (error) {
    if (file.path && fs.existsSync(file.path)) fs.unlinkSync(file.path);
    next(error);
  }
};

export { uploadsDir };
