"use client";

import {
  FileSearch,
  ListTree,
  Loader2,
  Upload,
  Users,
  Waypoints,
} from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { SampleDocumentsButton } from "@/components/documents/SampleDocumentsButton";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SAMPLE_FILES, SAMPLE_QUESTION } from "@/lib/sample-documents";
import { isBeingProcessed } from "@/lib/utils";
import type { ChatInterfaceProps, Document, SearchResult } from "@/types";
import { ChatInput } from "./ChatInput";
import { ChatMessage } from "./ChatMessage";
import { SourceDialog } from "./SourceDialog";

export function ChatInterface({
  onMessageSend,
  onRetry,
  messages,
  documents,
  onSamplesDone,
  loading = false,
}: ChatInterfaceProps) {
  const [openSource, setOpenSource] = useState<SearchResult | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);

  // Follow the answer as it is written, unless the reader has scrolled up
  const handleScroll = () => {
    const list = listRef.current;
    if (!list) return;
    followRef.current =
      list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  };

  // Once it is finished, stay put: the sources added below it would otherwise
  // push the answer out of view
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list && followRef.current && messages.at(-1)?.status === "pending") {
      list.scrollTop = list.scrollHeight;
    }
  }, [messages]);

  const handleSend = (message: string, docIds?: string[]) => {
    followRef.current = true;
    onMessageSend(message, docIds);
  };

  return (
    <Card className="flex flex-col h-full card-index overflow-hidden">
      <div
        ref={listRef}
        onScroll={handleScroll}
        className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-6 custom-scrollbar"
      >
        {messages.length === 0 ? (
          <EmptyChat
            documents={documents}
            onAsk={handleSend}
            onSamplesDone={onSamplesDone}
          />
        ) : (
          messages.map((message) => (
            <ChatMessage
              key={message.id}
              message={message}
              onSourceClick={setOpenSource}
              onRetry={message.status === "error" ? onRetry : undefined}
            />
          ))
        )}
      </div>

      <div className="border-t border-border bg-secondary/30 p-3">
        <ChatInput
          onSend={handleSend}
          disabled={loading}
          placeholder={
            messages.length === 0
              ? "Ask about your documents…"
              : "Ask another question…"
          }
        />
      </div>

      <SourceDialog source={openSource} onClose={() => setOpenSource(null)} />
    </Card>
  );
}

interface EmptyChatProps {
  documents: Document[] | null;
  onAsk: (question: string, docIds?: string[]) => void;
  onSamplesDone: () => void;
}

function EmptyChat({ documents, onAsk, onSamplesDone }: EmptyChatProps) {
  if (!documents) return null; // not loaded

  const ready = documents.filter((doc) => doc.processingStatus === "completed");
  const isSample = (doc: Document) => SAMPLE_FILES.includes(doc.originalName);

  // The sample question needs several files, so wait for the whole set
  if (
    documents.some(
      (doc) => isBeingProcessed(doc) && (ready.length === 0 || isSample(doc)),
    )
  ) {
    return (
      <div className="text-center py-10 sm:py-16" aria-live="polite">
        <Loader2 className="h-6 w-6 mx-auto mb-5 animate-spin text-muted-foreground" />
        <h2 className="font-display text-2xl font-semibold mb-3">
          Reading your documents
        </h2>
        <p className="text-muted-foreground mb-6 max-w-md mx-auto text-balance">
          {ready.length} of {documents.length} ready. Suggested questions will
          appear here when it's done.
        </p>
        <Button variant="outline" asChild>
          <Link href="/dashboard">See progress</Link>
        </Button>
      </div>
    );
  }

  if (ready.length === 0) {
    return (
      <div className="text-center py-10 sm:py-16">
        <h2 className="font-display text-2xl font-semibold mb-3">
          Add a document first
        </h2>
        <p className="text-muted-foreground mb-6 max-w-md mx-auto text-balance">
          Upload a PDF, Word or text file, or try it with four short made-up
          ones.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <Button asChild>
            <Link href="/dashboard">
              <Upload />
              Go to uploads
            </Link>
          </Button>
          <SampleDocumentsButton onDone={onSamplesDone} />
        </div>
      </div>
    );
  }

  const [latest] = ready;
  const hasSamples = SAMPLE_FILES.every((name) =>
    ready.some((doc) => doc.originalName === name),
  );
  const suggestions = [
    ...(hasSamples ? [{ icon: Waypoints, question: SAMPLE_QUESTION }] : []),
    {
      icon: FileSearch,
      question: `Summarize the key points of ${latest.originalName}`,
      docIds: [latest.docId],
    },
    {
      icon: Users,
      question: "Which people and organizations are mentioned, and why?",
    },
    {
      icon: ListTree,
      question: "What are the main topics in my documents?",
    },
  ].slice(0, 3);

  return (
    <div className="max-w-lg mx-auto py-6 sm:py-12">
      <h2 className="font-display text-2xl font-semibold mb-3">
        What do you want to know?
      </h2>
      <p className="text-muted-foreground mb-8">
        Answers come only from your documents, and every source can be opened at
        the exact passage.
      </p>
      <p className="catalog-number mb-3">TRY ASKING</p>
      <div className="space-y-3">
        {suggestions.map(({ icon: Icon, question, docIds }) => (
          <button
            key={question}
            type="button"
            onClick={() => onAsk(question, docIds)}
            className="flex w-full items-start gap-3 border border-border bg-background p-4 text-left text-sm cursor-pointer hover:border-ledger focus-ring-enhanced transition-colors"
          >
            <Icon className="h-4 w-4 icon-blue mt-0.5 shrink-0" />
            <span className="min-w-0 break-words">{question}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
