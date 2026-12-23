"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { SearchResult } from "@/types";

interface SourceDialogProps {
  source: SearchResult | null;
  onClose: () => void;
}

// The full passage behind a citation
export function SourceDialog({ source, onClose }: SourceDialogProps) {
  return (
    <Dialog open={source !== null} onOpenChange={(open) => !open && onClose()}>
      {source && (
        <DialogContent className="w-[calc(100%-2rem)] max-w-xl">
          <DialogHeader className="text-left pr-8">
            <DialogTitle className="leading-snug break-words">
              {source.document.filename}
            </DialogTitle>
            <DialogDescription className="catalog-number">
              PASSAGE {source.chunkIndex + 1}
            </DialogDescription>
          </DialogHeader>
          <blockquote className="max-h-[60vh] overflow-y-auto custom-scrollbar border-l-2 border-ledger pl-4 text-sm leading-relaxed whitespace-pre-wrap break-words">
            {source.text}
          </blockquote>
        </DialogContent>
      )}
    </Dialog>
  );
}
