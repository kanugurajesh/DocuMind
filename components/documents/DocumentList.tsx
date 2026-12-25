"use client";

import type { DocumentListProps } from "@/types";
import { DocumentRow } from "./DocumentRow";

export function DocumentList({
  documents,
  onDocumentDelete,
  onDocumentReprocess,
}: DocumentListProps) {
  return (
    <ul className="page divide-y divide-border">
      {documents.map((document) => (
        <DocumentRow
          key={document.docId}
          document={document}
          onDelete={onDocumentDelete}
          onReprocess={onDocumentReprocess}
        />
      ))}
    </ul>
  );
}
