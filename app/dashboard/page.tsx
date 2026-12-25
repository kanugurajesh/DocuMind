"use client";

import axios from "axios";
import { MessageSquareText, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ReadingPage } from "@/components/brand/reading";
import { DocumentList } from "@/components/documents/DocumentList";
import { DocumentUpload } from "@/components/documents/DocumentUpload";
import { SampleDocumentsButton } from "@/components/documents/SampleDocumentsButton";
import { AppLayout } from "@/components/layout/app-layout";
import { PaperScene } from "@/components/motion/paper-scene";
import { SmoothScroll } from "@/components/motion/smooth-scroll";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { useAuthUser } from "@/lib/auth/client";
import { showToast } from "@/lib/toast";
import { isBeingProcessed } from "@/lib/utils";
import type { Document } from "@/types";

const PER_PAGE = 10;

export default function DashboardPage() {
  const { user, isLoaded } = useAuthUser();
  const userId = user?.id;
  const router = useRouter();
  const [documents, setDocuments] = useState<Document[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  const fetchDocuments = useCallback(async (showLoadingState = true) => {
    try {
      if (showLoadingState) {
        setLoading(true);
      }
      // The API paginates (default 10/page), but this page paginates, searches
      // and counts client-side, so it needs every document — walk all pages.
      const allDocuments: Document[] = [];
      let page = 1;
      let hasNext = true;
      while (hasNext) {
        const response = await axios.get("/api/documents", {
          params: { page, limit: 100 },
        });
        if (!response.data.success) {
          throw new Error(response.data.error || "Failed to load documents");
        }
        allDocuments.push(...(response.data.documents || []));
        hasNext = Boolean(response.data.pagination?.hasNext);
        page++;
      }
      setDocuments(allDocuments);
      setError(null);
    } catch (error: any) {
      console.error("Error fetching documents:", error);
      setError(
        "Your documents couldn't be loaded. Refresh the page to try again.",
      );
    } finally {
      if (showLoadingState) {
        setLoading(false);
      }
    }
  }, []);

  // Fetch user's documents
  useEffect(() => {
    if (userId) fetchDocuments();
  }, [userId, fetchDocuments]);

  // Poll for document status updates when there are pending/processing documents
  useEffect(() => {
    if (!documents.some(isBeingProcessed)) return;

    const pollInterval = setInterval(() => {
      fetchDocuments(false); // Don't show loading state during polling
    }, 3000); // Poll every 3 seconds

    return () => clearInterval(pollInterval);
  }, [documents, fetchDocuments]);

  const handleUploadComplete = (document: Document) => {
    setDocuments((prev) => [document, ...prev]);
    setError(null);
  };

  const handleUploadError = (error: string) => {
    setError(error);
  };

  const handleDocumentDelete = async (docId: string) => {
    const deletingDocument = documents.find((doc) => doc.docId === docId);
    const documentName = deletingDocument?.originalName || "document";

    try {
      const response = await axios.delete(`/api/documents?docId=${docId}`);
      if (response.data.success) {
        setDocuments((prev) => prev.filter((doc) => doc.docId !== docId));
        showToast.success(`Deleted "${documentName}"`);
      } else {
        const errorMsg = response.data.error || "Failed to delete document";
        setError(errorMsg);
      }
    } catch (error: any) {
      console.error("Error deleting document:", error);
      const errorMsg =
        error.response?.data?.error || "Failed to delete document";
      setError(errorMsg);
    }
  };

  const handleDocumentReprocess = async (docId: string) => {
    try {
      await axios.post(`/api/documents/${docId}/reprocess`);
      // Shown as pending at once, which also starts the status checks
      setDocuments((prev) =>
        prev.map((doc) =>
          doc.docId === docId
            ? {
                ...doc,
                processingStatus: "pending",
                errorMessage: undefined,
                graphIncomplete: undefined,
              }
            : doc,
        ),
      );
    } catch (error: any) {
      showToast.error(
        error.response?.data?.error || "Failed to process the document again",
      );
    }
  };

  if (!isLoaded || !user) {
    return (
      <AppLayout>
        <ReadingPage label="Opening your documents…" />
      </AppLayout>
    );
  }

  const term = search.trim().toLowerCase();
  const matches = documents.filter((doc) =>
    (doc.originalName || doc.filename).toLowerCase().includes(term),
  );
  const totalPages = Math.max(1, Math.ceil(matches.length / PER_PAGE));
  const page = Math.min(currentPage, totalPages); // after a deletion
  const shown = matches.slice((page - 1) * PER_PAGE, page * PER_PAGE);

  const reading = documents.filter(isBeingProcessed).length;
  const words = documents.reduce(
    (sum, doc) => sum + (doc.metadata?.wordCount || 0),
    0,
  );

  return (
    <AppLayout>
      <SmoothScroll />
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-4xl font-bold sm:text-5xl">Documents</h1>
            {documents.length > 0 && (
              <p className="mt-2 text-lg text-muted-foreground">
                {documents.length === 1
                  ? "1 document"
                  : `${documents.length} documents`}
                {words > 0 && `, ${words.toLocaleString()} words`}
                {reading > 0 && `. ${reading} still being read`}
              </p>
            )}
          </div>
          {documents.length > reading && (
            <Button asChild size="lg">
              <Link href="/chat">
                <MessageSquareText />
                Ask a question
              </Link>
            </Button>
          )}
        </div>

        {error && <Alert message={error} onDismiss={() => setError(null)} />}

        <DocumentUpload
          onUploadComplete={handleUploadComplete}
          onUploadError={handleUploadError}
          quiet={documents.length > 0}
        />

        {loading ? (
          <ReadingPage label="Opening your documents…" />
        ) : documents.length === 0 ? (
          !error && (
            <div className="enter grid items-center gap-6 py-6 md:grid-cols-2">
              <div>
                <h2 className="mb-3 text-3xl font-bold">Nothing here yet</h2>
                <p className="mb-6 max-w-md text-lg text-muted-foreground">
                  Add a file above, or start with four short made-up documents
                  to see how answers and their sources work.
                </p>
                <SampleDocumentsButton
                  onDone={(succeeded) =>
                    succeeded ? router.push("/chat") : fetchDocuments(false)
                  }
                />
              </div>
              <PaperScene arrangement="few" className="h-96 bg-background" />
            </div>
          )
        ) : (
          <div className="space-y-4">
            {(documents.length > 5 || search) && (
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  type="search"
                  aria-label="Find a document by name"
                  placeholder="Find a document by name"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setCurrentPage(1);
                  }}
                  className="field pl-10"
                />
              </div>
            )}

            {shown.length > 0 ? (
              <DocumentList
                documents={shown}
                onDocumentDelete={handleDocumentDelete}
                onDocumentReprocess={handleDocumentReprocess}
              />
            ) : (
              <p className="py-10 text-center text-lg text-muted-foreground">
                No document has "{search.trim()}" in its name.
              </p>
            )}

            <Pagination
              currentPage={page}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
            />
          </div>
        )}
      </div>
    </AppLayout>
  );
}
