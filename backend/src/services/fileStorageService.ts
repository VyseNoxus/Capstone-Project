import fs from 'fs';
import path from 'path';
import { Response } from 'express';

// ============================================================================
// Shared File Storage Service
// Single source of truth for all file operations across modules.
// ============================================================================

const ALLOWED_EXTENSIONS = ['.pdf', '.docx', '.doc', '.xlsx', '.xls', '.txt', '.md', '.csv', '.png', '.jpg', '.jpeg'];
const ALLOWED_MIME_PREFIXES = ['application/', 'text/', 'image/'];

// ---------------------------------------------------------------------------
// MIME type detection
// ---------------------------------------------------------------------------
export function detectMimeType(filePath: string, originalName?: string): string {
  const ext = path.extname(originalName || filePath).toLowerCase();
  const mimeMap: Record<string, string> = {
    '.pdf':  'application/pdf',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.doc':  'application/msword',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.xls':  'application/vnd.ms-excel',
    '.txt':  'text/plain',
    '.md':   'text/markdown',
    '.csv':  'text/csv',
    '.png':  'image/png',
    '.jpg':  'image/jpeg',
    '.jpeg': 'image/jpeg',
  };
  return mimeMap[ext] || 'application/octet-stream';
}

// ---------------------------------------------------------------------------
// Security: validate file extension and sanitise filename
// ---------------------------------------------------------------------------
export function validateAndSanitiseFile(originalName: string): { valid: boolean; reason?: string; safeName: string } {
  const ext = path.extname(originalName).toLowerCase();
  const baseName = path.basename(originalName, ext).replace(/[^a-zA-Z0-9_\-. ]/g, '_').substring(0, 200);
  const safeName = `${baseName}${ext}`;

  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    return { valid: false, reason: `File type '${ext}' is not allowed. Permitted: ${ALLOWED_EXTENSIONS.join(', ')}`, safeName };
  }
  return { valid: true, safeName };
}

// ---------------------------------------------------------------------------
// Extract text and HTML content from an uploaded file
// Returns: { text: string, html: string | null, warning?: string }
// ---------------------------------------------------------------------------
export async function extractFileContent(
  filePath: string,
  mimeType: string,
  originalName: string
): Promise<{ text: string; html: string | null; warning?: string }> {
  const ext = path.extname(originalName).toLowerCase();

  try {
    // ---- PDF ---------------------------------------------------------------
    if (ext === '.pdf' || mimeType === 'application/pdf') {
      let pdfParse: any;
      try {
        pdfParse = require('pdf-parse');
        if (typeof pdfParse === 'object' && pdfParse.default) {
          pdfParse = pdfParse.default;
        }
      } catch {
        return { text: '', html: null, warning: 'pdf-parse library unavailable; cannot extract PDF text.' };
      }

      const dataBuffer = fs.readFileSync(filePath);
      let pdfData: any;
      try {
        pdfData = await pdfParse(dataBuffer);
      } catch (parseErr: any) {
        return { text: '', html: null, warning: `PDF parsing failed: ${parseErr.message}` };
      }

      const text = (pdfData.text || '').trim();
      // Detect scanned/image PDF (very low text density)
      if (text.length < 50) {
        return {
          text,
          html: null,
          warning: 'This appears to be a scanned or image-based PDF. OCR is required for full text extraction.',
        };
      }
      // Simple HTML rendering of PDF text
      const html = `<div class="pdf-text-preview"><pre style="white-space:pre-wrap;font-family:inherit;">${escapeHtml(text)}</pre></div>`;
      return { text, html };
    }

    // ---- DOCX --------------------------------------------------------------
    if (ext === '.docx' || mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      let mammoth: any;
      try {
        mammoth = require('mammoth');
      } catch {
        return { text: '', html: null, warning: 'mammoth library unavailable; cannot render DOCX content.' };
      }
      const result = await mammoth.convertToHtml({ path: filePath });
      const html = result.value || '';
      // Extract plain text from HTML
      const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      return { text, html };
    }

    // ---- TXT / Markdown / CSV ----------------------------------------------
    if (['.txt', '.md', '.csv'].includes(ext) || mimeType.startsWith('text/')) {
      const text = fs.readFileSync(filePath, 'utf8');
      let html: string;
      if (ext === '.md') {
        // Basic markdown → HTML (bold, headings, lists)
        html = basicMarkdownToHtml(text);
      } else {
        html = `<pre style="white-space:pre-wrap;font-family:monospace;font-size:0.85rem;">${escapeHtml(text)}</pre>`;
      }
      return { text, html };
    }

    // ---- Unsupported binary ------------------------------------------------
    return { text: '', html: null, warning: `Preview not available for file type '${ext}'.` };
  } catch (err: any) {
    console.error('[FileStorageService] extractFileContent error:', err);
    return { text: '', html: null, warning: `Content extraction failed: ${err.message}` };
  }
}

// ---------------------------------------------------------------------------
// Stream a file download response with correct headers
// ---------------------------------------------------------------------------
export function streamFileDownload(
  res: Response,
  filePath: string,
  originalName: string,
  mimeType?: string
): void {
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Not Found', message: 'File not found on storage.' });
    return;
  }

  const mime = mimeType || detectMimeType(filePath, originalName);
  // Sanitise filename for Content-Disposition header
  const safeName = path.basename(originalName).replace(/[^\w.\-]/g, '_');

  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const stream = fs.createReadStream(filePath);
  stream.on('error', (err) => {
    console.error('[FileStorageService] Stream error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Stream Error', message: 'Failed to stream file.' });
    }
  });
  stream.pipe(res);
}

// ---------------------------------------------------------------------------
// Stream a file inline (for PDF preview in browser)
// ---------------------------------------------------------------------------
export function streamFileInline(
  res: Response,
  filePath: string,
  originalName: string,
  mimeType?: string
): void {
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Not Found', message: 'File not found on storage.' });
    return;
  }
  const mime = mimeType || detectMimeType(filePath, originalName);
  const safeName = path.basename(originalName).replace(/[^\w.\-]/g, '_');

  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.status(500).json({ error: 'Stream Error', message: 'Failed to stream file.' });
    }
  });
  stream.pipe(res);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function basicMarkdownToHtml(md: string): string {
  return md
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/^- (.+)$/gm, '<li>$1</li>')
    .replace(/(<li>.*<\/li>\n?)+/g, (match) => `<ul>${match}</ul>`)
    .replace(/\n\n/g, '</p><p>')
    .replace(/^(?!<[a-z])(.+)$/gm, '<p>$1</p>');
}
