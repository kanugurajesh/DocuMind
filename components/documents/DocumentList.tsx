"use client";

import { FileText, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { DocumentListProps } from "@/types";
import { DocumentCard } from "./DocumentCard";
import { SampleDocumentsButton } from "./SampleDocumentsButton";

export function DocumentList({
  documents,
  onDocumentDelete,
  onDocumentReprocess,
  onDocumentSelect,
  onUploadClick,
  onSamplesDone,
  loading = false,
}: DocumentListProps) {
  if (loading) {
    return (
      <div className="space-y-4">
        {[1, 2, 3].map((i) => (
          <Card key={i} className="card-index">
            <CardContent className="p-6">
              <div className="flex items-start space-x-4">
                <div className="p-2 rounded-sm border border-border bg-background">
                  <Skeleton className="h-6 w-6 rounded" />
                </div>
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-5 w-1/2 rounded-lg" />
                  <div className="flex space-x-4">
                    <Skeleton className="h-4 w-20 rounded-md" />
                    <Skeleton className="h-4 w-24 rounded-md" />
                  </div>
                  <Skeleton className="h-4 w-1/3 rounded-md" />
                </div>
                <Skeleton className="h-6 w-16 rounded-full" />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  if (documents.length === 0) {
    return (
      <div className="card-index text-center py-16 px-6">
        <div className="w-16 h-16 mx-auto mb-6 rounded-sm border border-border bg-background flex items-center justify-center">
          <FileText className="h-8 w-8 icon-blue" />
        </div>
        <h3 className="font-display text-xl font-semibold mb-3 text-enhanced">
          The shelf is empty
        </h3>
        <p className="text-muted-enhanced mb-6 max-w-sm mx-auto">
          Upload a document and it'll be indexed, searchable, and ready to
          answer questions within a minute.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <Button onClick={onUploadClick}>
            <Upload />
            Upload a document
          </Button>
          {onSamplesDone && <SampleDocumentsButton onDone={onSamplesDone} />}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {documents.map((document) => (
        <DocumentCard
          key={document.docId}
          document={document}
          onDelete={onDocumentDelete}
          onReprocess={onDocumentReprocess}
          onClick={() => onDocumentSelect?.(document)}
        />
      ))}
    </div>
  );
}
