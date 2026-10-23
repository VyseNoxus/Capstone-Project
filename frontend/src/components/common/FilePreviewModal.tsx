import React, { useState, useEffect, useCallback } from 'react';
import DOMPurify from 'dompurify';
import { Modal } from './Modal';
import { FileText, Download, AlertTriangle, Loader, FileImage, Eye, EyeOff } from 'lucide-react';
import { downloadAuthenticatedFile } from '../../services/api';

interface FilePreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  documentNumber?: string;
  fileName?: string;
  /** Pre-stored HTML string for DOCX/TXT/MD (from backend preview_html column) */
  previewHtml?: string | null;
  /** Plain text fallback */
  contentText?: string | null;
  /** API URL for dynamically fetching preview (GET → {html, warning}) */
  previewApiUrl?: string;
  /** URL for /download endpoint (streams file with Content-Disposition: attachment) */
  downloadUrl?: string;
  /** If true, the backend /preview streams the file inline (e.g. PDF) */
  isPdf?: boolean;
  /** Direct inline URL for embedding PDF in <iframe> */
  pdfInlineUrl?: string;
  /** Optional repository-aware download action. */
  onDownload?: () => Promise<void>;
}

function getExt(fileName?: string): string {
  if (!fileName) return '';
  return (fileName.split('.').pop() || '').toLowerCase();
}

function isPlaceholderContent(contentText?: string | null): boolean {
  return Boolean(contentText && /^Uploaded policy document:\s*/i.test(contentText.trim()));
}

export const FilePreviewModal: React.FC<FilePreviewModalProps> = ({
  isOpen,
  onClose,
  title,
  documentNumber,
  fileName,
  previewHtml,
  contentText,
  previewApiUrl,
  downloadUrl,
  isPdf,
  pdfInlineUrl,
  onDownload,
}) => {
  const [fetchedHtml, setFetchedHtml] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const ext = getExt(fileName);
  const hasUsableContentText = Boolean(contentText && !isPlaceholderContent(contentText));

  const fetchPreview = useCallback(async () => {
    if (!previewApiUrl || previewHtml || hasUsableContentText) return;
    setLoading(true);
    setWarning(null);
    try {
      const token = localStorage.getItem('grc_token') || sessionStorage.getItem('grc_token') || '';
      const res = await fetch(previewApiUrl, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setWarning(data.message || 'Failed to load preview.');
        return;
      }
      const data = await res.json();
      setFetchedHtml(data.html || null);
      if (data.warning) setWarning(data.warning);
    } catch {
      setWarning('Network error while loading preview.');
    } finally {
      setLoading(false);
    }
  }, [previewApiUrl, previewHtml, hasUsableContentText]);

  useEffect(() => {
    if (isOpen) {
      setFetchedHtml(null);
      setWarning(null);
      if (!previewHtml && !hasUsableContentText && previewApiUrl) {
        fetchPreview();
      }
    }
  }, [isOpen, previewHtml, hasUsableContentText, previewApiUrl, fetchPreview]);

  const htmlContent = previewHtml || fetchedHtml;
  const isPdfFile = isPdf || ext === 'pdf';

  const footer = (
    <div className="flex items-center justify-between w-full">
      <div className="text-xs theme-text-muted font-mono truncate max-w-xs">
        {fileName || 'Document Preview'}
      </div>
      <div className="flex items-center gap-2">
        {(downloadUrl || onDownload) && (
          <a
            href={downloadUrl || '#'}
            className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm"
            onClick={(e) => {
              // Local documents use the GRC API; repository documents provide their own action.
              e.preventDefault();
              const download = onDownload ? onDownload() : downloadAuthenticatedFile(downloadUrl!, fileName || 'document');
              download
                .catch((err: Error) => alert(err.message));
            }}
          >
            <Download className="w-3.5 h-3.5" /> Download
          </a>
        )}
        <button
          onClick={onClose}
          className="px-4 py-2 rounded-xl theme-bg-card hover:theme-bg-hover theme-text-secondary text-xs font-semibold transition-colors border theme-border"
        >
          Close
        </button>
      </div>
    </div>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Preview: ${title}`}
      subtitle={documentNumber ? `Document No. ${documentNumber}` : undefined}
      maxWidth="5xl"
      footer={footer}
    >
      <div className="space-y-3">
        {/* Warning banner */}
        {warning && (
          <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{warning}</span>
          </div>
        )}

        {/* Loading state */}
        {loading && (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <Loader className="w-8 h-8 text-brand-500 animate-spin" />
            <p className="text-sm theme-text-secondary">Extracting document content…</p>
          </div>
        )}

        {/* ── PDF: render authenticated extracted text in-app ─────────── */}
        {!loading && isPdfFile && htmlContent && (
          <div
            className="doc-preview-content max-h-[70vh] overflow-y-auto rounded-xl border theme-border p-5 theme-bg-primary"
            dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(htmlContent) }}
          />
        )}

        {!loading && isPdfFile && !htmlContent && pdfInlineUrl && (
          <PdfViewer url={pdfInlineUrl} fileName={fileName} />
        )}

        {/* ── HTML rendered content (DOCX / TXT / MD) ─────────────────── */}
        {!loading && !isPdfFile && htmlContent && (
          <div
            className="doc-preview-content max-h-[70vh] overflow-y-auto rounded-xl border theme-border p-5 theme-bg-primary"
            dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(htmlContent) }}
          />
        )}

        {/* ── Plain text fallback ──────────────────────────────────────── */}
        {!loading && !isPdfFile && !htmlContent && hasUsableContentText && (
          <div className="max-h-[70vh] overflow-y-auto rounded-xl theme-bg-primary border theme-border p-5 font-mono text-xs theme-text-primary whitespace-pre-wrap leading-relaxed">
            {contentText}
          </div>
        )}

        {/* ── No content available ─────────────────────────────────────── */}
        {!loading && !htmlContent && !hasUsableContentText && !pdfInlineUrl && (
          <div className="py-14 text-center">
            <FileText className="w-14 h-14 text-grc-600 mx-auto mb-4 opacity-50" />
            <p className="text-sm font-medium theme-text-primary">
              {fileName ? 'In-app preview not available for this file type.' : 'No file attached.'}
            </p>
            <p className="text-xs theme-text-muted mt-1">
              {downloadUrl ? 'Use the Download button to open the file.' : 'No file has been uploaded for this document.'}
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
};

// ─── Embedded PDF Viewer ────────────────────────────────────────────────────
interface PdfViewerProps { url: string; fileName?: string }

const PdfViewer: React.FC<PdfViewerProps> = ({ url, fileName }) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError(null);

    const token = localStorage.getItem('grc_token') || sessionStorage.getItem('grc_token') || '';
    fetch(url, { headers: { Authorization: `Bearer ${token}` } })
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.blob();
      })
      .then(blob => {
        if (!mounted) return;
        const pdfBlob = blob.type === 'application/pdf'
          ? blob
          : new Blob([blob], { type: 'application/pdf' });
        const objUrl = URL.createObjectURL(pdfBlob);
        setObjectUrl(objUrl);
        setLoading(false);
      })
      .catch(err => {
        if (!mounted) return;
        setError(`Failed to load PDF: ${err.message}`);
        setLoading(false);
      });

    return () => {
      mounted = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-16 gap-3">
        <Loader className="w-8 h-8 text-brand-500 animate-spin" />
        <p className="text-sm theme-text-secondary">Loading PDF…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-start gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-xs">
        <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
        <span>{error}</span>
      </div>
    );
  }

  return (
    <iframe
      src={objectUrl!}
      title={fileName || 'PDF Viewer'}
      className="w-full rounded-xl border theme-border"
      style={{ height: '72vh', minHeight: '500px' }}
    />
  );
};
