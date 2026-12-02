import { Download, FileText, X } from 'lucide-react';
import React from 'react';

interface ProjectPdfPreviewModalProps {
  title: string;
  fileName: string;
  blobUrl: string;
  onDownload: () => void;
  onClose: () => void;
}

export const ProjectPdfPreviewModal: React.FC<ProjectPdfPreviewModalProps> = ({
  title,
  fileName,
  blobUrl,
  onDownload,
  onClose,
}) => {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-3 sm:p-5">
      <div className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl dark:border-[#1E3349] dark:bg-[#121E2C]">
        <div className="flex items-center justify-between gap-3 border-b border-[#E2E8F0] px-4 py-3 dark:border-[#1E3349]">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#16273A] text-[#C99B56] dark:bg-[#C99B56] dark:text-[#16273A]">
              <FileText className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#16273A] dark:text-white">{title}</div>
              <div className="truncate text-[11px] text-[#737373]">{fileName}</div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onDownload}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#C99B56] px-3 py-1.5 text-xs font-semibold text-[#16273A] hover:bg-[#B88B43]"
            >
              <Download className="h-3.5 w-3.5" /> Download PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-[#737373] hover:bg-[#F8FAFC] hover:text-[#16273A] dark:hover:bg-[#1A2C40] dark:hover:text-white"
              aria-label="Close PDF preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="flex-1 bg-[#F8FAFC] dark:bg-[#0C141E]">
          <iframe
            src={blobUrl}
            title={fileName}
            className="h-full w-full border-0"
          />
        </div>
      </div>
    </div>
  );
};
