import React from 'react';
import { Modal } from './Modal';
import { FileText, Download, ExternalLink } from 'lucide-react';

interface FilePreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  documentNumber?: string;
  fileName?: string;
  contentText?: string;
  filePath?: string;
  downloadUrl?: string;
}

export const FilePreviewModal: React.FC<FilePreviewModalProps> = ({
  isOpen,
  onClose,
  title,
  documentNumber,
  fileName,
  contentText,
  filePath,
  downloadUrl
}) => {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Document Preview: ${title}`}
      subtitle={documentNumber ? `Identifier: ${documentNumber}` : undefined}
      maxWidth="4xl"
      footer={
        <div className="flex items-center justify-between w-full">
          <div className="text-xs text-grc-400 font-mono">
            {fileName ? `File: ${fileName}` : 'Rendered Document Content'}
          </div>
          <div className="flex items-center gap-2">
            {downloadUrl && (
              <a
                href={downloadUrl}
                download={fileName || 'document'}
                className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-sm"
              >
                <Download className="w-3.5 h-3.5" /> Download File
              </a>
            )}
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-grc-800 hover:bg-grc-700 text-grc-200 text-xs font-semibold transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {contentText ? (
          <div className="p-5 rounded-xl bg-grc-950 border border-grc-800 font-mono text-xs text-grc-200 whitespace-pre-wrap leading-relaxed max-h-[60vh] overflow-y-auto">
            {contentText}
          </div>
        ) : (
          <div className="py-12 text-center text-grc-400">
            <FileText className="w-12 h-12 text-grc-500 mx-auto mb-3 opacity-60" />
            <p className="text-sm font-medium text-white">No raw text preview extracted.</p>
            <p className="text-xs text-grc-400 mt-1">
              {fileName ? `Attached file: ${fileName}` : 'Use the download button to inspect binary attachment.'}
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
};
