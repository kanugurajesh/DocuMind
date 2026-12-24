"use client";

import { FlaskConical, Loader2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { addSampleDocuments, UploadLimitError } from "@/lib/sample-documents";
import { showToast } from "@/lib/toast";

interface SampleDocumentsButtonProps {
  // Some files may have been added even when it didn't succeed
  onDone: (succeeded: boolean) => void;
}

export function SampleDocumentsButton({ onDone }: SampleDocumentsButtonProps) {
  const [adding, setAdding] = useState(false);

  const handleClick = async () => {
    setAdding(true);
    let succeeded = false;
    try {
      await addSampleDocuments();
      succeeded = true;
    } catch (error) {
      console.error("Error adding sample documents:", error);
      showToast.error(
        error instanceof UploadLimitError
          ? error.message
          : "Couldn't add all the sample documents",
      );
    }
    setAdding(false);
    onDone(succeeded);
  };

  return (
    <Button variant="outline" onClick={handleClick} disabled={adding}>
      {adding ? <Loader2 className="animate-spin" /> : <FlaskConical />}
      {adding ? "Adding samples…" : "Try with sample documents"}
    </Button>
  );
}
