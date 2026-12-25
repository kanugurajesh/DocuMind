"use client";

import axios from "axios";
import { Upload } from "lucide-react";
import { useCallback, useState } from "react";
import { type FileRejection, useDropzone } from "react-dropzone";
import { Button } from "@/components/ui/button";
import { showToast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { Document, DocumentUploadProps } from "@/types";

export function DocumentUpload({
  onUploadComplete,
  onUploadError,
  quiet = false,
  maxSizeKB = 4608, // 4.5MB, the most Vercel accepts
  acceptedTypes = [
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "text/plain",
  ],
}: DocumentUploadProps) {
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    [key: string]: number;
  }>({});

  const onDrop = useCallback(
    async (acceptedFiles: File[]) => {
      setUploading(true);

      for (const file of acceptedFiles) {
        let limitReached = false;
        try {
          // Validate file size
          if (file.size > maxSizeKB * 1024) {
            const errorMsg = `File "${file.name}" exceeds ${maxSizeKB / 1024}MB limit`;
            showToast.error(errorMsg);
            onUploadError(errorMsg);
            continue;
          }

          // Validate file type
          if (!acceptedTypes.includes(file.type)) {
            const errorMsg = `File "${file.name}" has unsupported format`;
            showToast.error(errorMsg);
            onUploadError(errorMsg);
            continue;
          }

          // Create form data
          const formData = new FormData();
          formData.append("file", file);

          // Upload file with progress tracking
          const response = await axios.post("/api/upload", formData, {
            headers: {
              "Content-Type": "multipart/form-data",
            },
            onUploadProgress: (progressEvent) => {
              if (progressEvent.total) {
                const progress = Math.round(
                  (progressEvent.loaded * 100) / progressEvent.total,
                );
                setUploadProgress((prev) => ({
                  ...prev,
                  [file.name]: progress,
                }));
              }
            },
          });

          if (response.data.success) {
            // Create a document object from the response
            const document: Partial<Document> = {
              docId: response.data.docId,
              filename: response.data.filename,
              originalName: file.name,
              fileSize: file.size,
              fileType: file.type,
              uploadedAt: new Date(),
              processingStatus: "pending",
            };

            showToast.success(`Added "${file.name}"`);
            onUploadComplete(document as Document);
          } else {
            const errorMsg = response.data.error || "Upload failed";
            showToast.error(`Failed to upload "${file.name}": ${errorMsg}`);
            onUploadError(errorMsg);
          }
        } catch (error: any) {
          // Vercel sends 413 itself when the file and the rest of the request
          // are together over its limit
          const errorMessage =
            error.response?.status === 413
              ? `it exceeds the ${maxSizeKB / 1024}MB limit`
              : error.response?.data?.error || error.message || "Upload failed";
          const fullErrorMsg = `Failed to upload "${file.name}": ${errorMessage}`;
          showToast.error(fullErrorMsg);
          onUploadError(fullErrorMsg);
          limitReached = [403, 429].includes(error.response?.status);
        }

        // Remove from progress tracking
        setUploadProgress((prev) => {
          const newProgress = { ...prev };
          delete newProgress[file.name];
          return newProgress;
        });

        // The remaining files would fail the same way
        if (limitReached) break;
      }

      setUploading(false);
    },
    [acceptedTypes, maxSizeKB, onUploadComplete, onUploadError],
  );

  const onDropRejected = (rejections: FileRejection[]) => {
    const names = rejections.map(({ file }) => `"${file.name}"`).join(", ");
    showToast.error(
      `Can't read ${names}. Use PDF, Word (.docx) or text files.`,
    );
  };

  const { getRootProps, getInputProps, isDragActive, isDragReject, open } =
    useDropzone({
      onDrop,
      onDropRejected,
      noClick: true, // the button opens the file picker
      noKeyboard: true,
      accept: acceptedTypes.reduce(
        (acc, type) => {
          acc[type] = [];
          return acc;
        },
        {} as Record<string, string[]>,
      ),
      disabled: uploading,
    });

  const progressFiles = Object.keys(uploadProgress);

  // react-dropzone keeps isDragReject after the drop
  const rejecting = isDragActive && isDragReject;

  return (
    <div
      {...getRootProps()}
      className={cn(
        "rounded-lg border-2 border-dashed p-5 transition-[background-color,border-color] duration-150 sm:px-6",
        rejecting
          ? "border-destructive bg-destructive-tint"
          : isDragActive
            ? "border-primary bg-white"
            : "border-input",
      )}
    >
      <input {...getInputProps()} aria-label="Files to upload" />

      <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
        <svg
          viewBox="0 0 64 56"
          fill="none"
          strokeWidth="1.75"
          strokeLinejoin="round"
          aria-hidden="true"
          data-open={isDragActive && !rejecting}
          className="fan h-14 w-16 shrink-0 overflow-visible"
        >
          {[0, 1, 2].map((page) => (
            <g key={page}>
              <path
                d="M16 8h22l10 10v32H16Z"
                className="fill-white stroke-foreground"
              />
              <path
                d="M23 27h18M23 34h18M23 41h11"
                className="stroke-input"
                strokeWidth="2.5"
              />
            </g>
          ))}
        </svg>
        <div className="flex-1 basis-56">
          <p className="text-lg font-bold">
            {rejecting
              ? "That file type can't be read"
              : isDragActive
                ? "Let go to add them"
                : "Drop files here"}
          </p>
          <p className="text-muted-foreground">
            PDF, Word (.docx) or text, up to {maxSizeKB / 1024} MB each
          </p>
        </div>
        <Button
          variant={quiet ? "outline" : "default"}
          onClick={open}
          disabled={uploading}
        >
          <Upload />
          {uploading ? "Uploading…" : "Choose files"}
        </Button>
      </div>

      {progressFiles.length > 0 && (
        <ul className="mt-4 space-y-3">
          {progressFiles.map((filename) => (
            <li key={filename} className="enter">
              <div className="mb-1 flex justify-between gap-4">
                <span className="truncate font-medium">{filename}</span>
                <span className="tabular-nums text-muted-foreground">
                  {uploadProgress[filename]}%
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-sm bg-secondary">
                <div
                  className="h-full origin-left bg-marker-1 transition-transform duration-300 ease-out"
                  style={{
                    transform: `scaleX(${uploadProgress[filename] / 100})`,
                  }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
