"use client";

import axios from "axios";
import { Download, Info, MoreVertical, RotateCw, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Reading } from "@/components/brand/reading";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { showToast } from "@/lib/toast";
import {
  cn,
  formatDate,
  formatFileSize,
  getFileKind,
  isBeingProcessed,
} from "@/lib/utils";
import type { DocumentRowProps } from "@/types";

export function DocumentRow({
  document,
  onDelete,
  onReprocess,
}: DocumentRowProps) {
  const [dialog, setDialog] = useState<"details" | "delete" | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isReprocessing, setIsReprocessing] = useState(false);

  const name = document.originalName || document.filename;
  const { pageCount, wordCount, title, author } = document.metadata ?? {};
  const reading = isBeingProcessed(document);
  const wasReading = useRef(reading);
  const [justRead, setJustRead] = useState(false);
  const failed = document.processingStatus === "failed";
  const incomplete =
    document.processingStatus === "completed" && document.graphIncomplete;

  // Goes over the name once when the document has been read
  useEffect(() => {
    if (wasReading.current && document.processingStatus === "completed") {
      setJustRead(true);
    }
    wasReading.current = reading;
  }, [reading, document.processingStatus]);

  const handleReprocess = async () => {
    setIsReprocessing(true);
    await onReprocess(document.docId);
    setIsReprocessing(false);
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    await onDelete(document.docId);
    setIsDeleting(false);
    setDialog(null);
  };

  const handleDownload = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    try {
      const { data } = await axios.get(
        `/api/documents/${document.docId}/download`,
      );
      if (!data.success) throw new Error(data.error);
      const link = globalThis.document.createElement("a");
      link.href = data.downloadUrl;
      link.download = data.filename;
      link.target = "_blank";
      link.click();
    } catch (error) {
      console.error("Download error:", error);
      showToast.error(`Couldn't download "${name}". Try again.`);
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <li className="flex items-start gap-4 bg-card p-4 first:rounded-t-page last:rounded-b-page sm:px-6">
      <FileKind kind={getFileKind(document.fileType)} />

      <div className="min-w-0 flex-1">
        <h3 className="break-words text-lg font-semibold leading-snug tracking-normal">
          <span
            className={cn(
              justRead && "mark mark-sweep [--marker:var(--color-marker-4)]",
            )}
          >
            {name}
          </span>
        </h3>
        {reading ? (
          <Reading
            className="mt-1.5"
            label={
              document.processingStatus === "pending"
                ? "Waiting to be read"
                : "Reading…"
            }
          />
        ) : (
          <p className="flex flex-wrap gap-x-4 text-muted-foreground">
            {pageCount && <span>{plural(pageCount, "page")}</span>}
            {wordCount && <span>{plural(wordCount, "word")}</span>}
            <span>{formatFileSize(document.fileSize)}</span>
            <span>Added {formatDate(document.uploadedAt)}</span>
          </p>
        )}

        {(failed || incomplete) && (
          <div
            className={cn(
              "mt-3 flex flex-wrap items-center gap-3 rounded-lg py-2 pl-4 pr-2",
              failed ? "bg-destructive-tint text-destructive" : "bg-muted",
            )}
          >
            <p className="flex-1 basis-56">
              {failed
                ? document.errorMessage || "This document couldn't be read."
                : "You can ask about this document, but parts of it are missing from the graph."}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={handleReprocess}
              disabled={isReprocessing}
            >
              <RotateCw />
              {isReprocessing ? "Starting…" : "Try again"}
            </Button>
          </div>
        )}
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Options for ${name}`}
          >
            <MoreVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => setDialog("details")}>
            <Info className="mr-2.5 size-4" />
            Details
          </DropdownMenuItem>
          <DropdownMenuItem onClick={handleDownload} disabled={isDownloading}>
            <Download className="mr-2.5 size-4" />
            Download
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => setDialog("delete")}
            className="text-destructive focus:bg-destructive-tint focus:text-destructive"
          >
            <Trash2 className="mr-2.5 size-4" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog
        open={dialog === "details"}
        onOpenChange={(open) => !open && setDialog(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{name}</DialogTitle>
            <DialogDescription className="sr-only">
              Details of this document
            </DialogDescription>
          </DialogHeader>
          <dl className="divide-y divide-border">
            {title && <Detail term="Title">{title}</Detail>}
            {author && <Detail term="Author">{author}</Detail>}
            <Detail term="Type">{getFileKind(document.fileType)}</Detail>
            <Detail term="Size">{formatFileSize(document.fileSize)}</Detail>
            {pageCount && (
              <Detail term="Pages">{pageCount.toLocaleString()}</Detail>
            )}
            {wordCount && (
              <Detail term="Words">{wordCount.toLocaleString()}</Detail>
            )}
            <Detail term="Added">{formatDate(document.uploadedAt)}</Detail>
          </dl>
          <DialogFooter>
            <Button onClick={handleDownload} disabled={isDownloading}>
              <Download />
              Download
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialog === "delete"}
        onOpenChange={(open) => !open && !isDeleting && setDialog(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete "{name}"?</DialogTitle>
            <DialogDescription>
              The file, its passages and its links in the graph will be gone.
              This can't be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDialog(null)}
              disabled={isDeleting}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={isDeleting}
            >
              {isDeleting ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </li>
  );
}

const plural = (count: number, noun: string) =>
  `${count.toLocaleString()} ${noun}${count === 1 ? "" : "s"}`;

function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-6 py-2.5">
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="min-w-0 break-words text-right font-medium">{children}</dd>
    </div>
  );
}

function FileKind({ kind }: { kind: string }) {
  return (
    <svg viewBox="0 0 40 48" aria-hidden="true" className="h-12 w-10 shrink-0">
      <path
        d="M2 1h25l12 12v32a2 2 0 0 1-2 2H2a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1Z"
        className="fill-muted stroke-input"
      />
      <path d="M27 1v11a1 1 0 0 0 1 1h11" className="fill-none stroke-input" />
      <text
        x="20"
        y="35"
        textAnchor="middle"
        className="fill-foreground text-[11px] font-bold"
      >
        {kind}
      </text>
    </svg>
  );
}
