"use client";

import { FileSearch, ListTree, Upload, Users } from "lucide-react";
import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { ChatInterfaceProps, Document, SearchResult } from "@/types";
import { ChatInput } from "./ChatInput";
import { ChatMessage } from "./ChatMessage";
import { SourceDialog } from "./SourceDialog";

export function ChatInterface({
  onMessageSend,
  onRetry,
  messages,
  documents,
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
          <EmptyChat documents={documents} onAsk={handleSend} />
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
}

function EmptyChat({ documents, onAsk }: EmptyChatProps) {
  if (!documents) return null; // not loaded

  const latest = documents.find((doc) => doc.processingStatus === "completed");
  if (!latest) {
    const processing = documents.some(
      (doc) => doc.processingStatus !== "failed",
    );
    return (
      <div className="text-center py-10 sm:py-16">
        <h2 className="font-display text-2xl font-semibold mb-3">
          {processing
            ? "Your documents are still being read"
            : "Add a document first"}
        </h2>
        <p className="text-muted-foreground mb-6 max-w-md mx-auto text-balance">
          {processing
            ? "You can ask about them once the dashboard shows them as completed."
            : "Upload a PDF, Word or text file, then come back and ask about it."}
        </p>
        <Button asChild>
          <Link href="/dashboard">
            {!processing && <Upload />}
            {processing ? "Check progress" : "Go to uploads"}
          </Link>
        </Button>
      </div>
    );
  }

  const suggestions = [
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
  ];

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
