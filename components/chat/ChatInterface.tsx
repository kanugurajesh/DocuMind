"use client";

import Link from "next/link";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Reading } from "@/components/brand/reading";
import { SampleDocumentsButton } from "@/components/documents/SampleDocumentsButton";
import { Button } from "@/components/ui/button";
import { SAMPLE_FILES, SAMPLE_QUESTION } from "@/lib/sample-documents";
import { cn, isBeingProcessed } from "@/lib/utils";
import type { ChatInterfaceProps, Document, OpenSource } from "@/types";
import { ChatInput } from "./ChatInput";
import { ChatMessage } from "./ChatMessage";
import { SourcePassage } from "./SourcePassage";

export function ChatInterface({
  onMessageSend,
  onRetry,
  onClear,
  messages,
  documents,
  onSamplesDone,
  loading = false,
}: ChatInterfaceProps) {
  const [openSource, setOpenSource] = useState<OpenSource | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  const empty = messages.length === 0;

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

  const handleClear = () => {
    setOpenSource(null);
    onClear();
  };

  const closeSource = useCallback(() => setOpenSource(null), []);

  return (
    // Fills the space under the 4rem header, so the input stays in view
    <div
      className={cn(
        "mx-auto grid h-[calc(100dvh-4rem)] w-full max-w-screen-2xl px-4 sm:px-6",
        !empty && "lg:grid-cols-[minmax(0,1fr)_minmax(20rem,28rem)] lg:gap-12",
      )}
    >
      <div className="mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col">
        <h1 className="sr-only">Ask your documents</h1>
        <div
          ref={listRef}
          onScroll={handleScroll}
          className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4 py-8"
        >
          {empty ? (
            <EmptyChat
              documents={documents}
              onAsk={handleSend}
              onSamplesDone={onSamplesDone}
            />
          ) : (
            <div className="space-y-6">
              {messages.map((message) => (
                <ChatMessage
                  key={message.id}
                  message={message}
                  onSourceClick={setOpenSource}
                  openSource={
                    openSource?.messageId === message.id ? openSource : null
                  }
                  onRetry={message.status === "error" ? onRetry : undefined}
                />
              ))}
            </div>
          )}
        </div>

        <ChatInput
          onSend={handleSend}
          onClear={empty ? undefined : handleClear}
          disabled={loading}
          placeholder={
            empty ? "Ask about your documents" : "Ask another question"
          }
        />
      </div>

      {!empty && <SourcePassage open={openSource} onClose={closeSource} />}
    </div>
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
      <div className="enter py-8 sm:py-16" aria-live="polite">
        <h2 className="mb-4 text-3xl font-bold sm:text-4xl">
          Reading your documents
        </h2>
        <Reading
          className="mb-4 text-lg"
          label={`${ready.length} of ${documents.length} ready`}
        />
        <p className="mb-6 max-w-lg text-lg text-muted-foreground">
          Questions you could ask will appear here. This usually takes under a
          minute.
        </p>
        <Button variant="outline" asChild>
          <Link href="/dashboard">See your documents</Link>
        </Button>
      </div>
    );
  }

  if (ready.length === 0) {
    return (
      <div className="enter py-8 sm:py-16">
        <h2 className="mb-3 text-3xl font-bold sm:text-4xl">
          Add a document first
        </h2>
        <p className="mb-6 max-w-lg text-lg text-muted-foreground">
          Upload a PDF, Word or text file, or try it with four short made-up
          ones.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button asChild>
            <Link href="/dashboard">Add a document</Link>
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
  const suggestions: Array<{ question: string; docIds?: string[] }> = [
    ...(hasSamples ? [{ question: SAMPLE_QUESTION }] : []),
    {
      question: `Summarize the key points of ${latest.originalName}`,
      docIds: [latest.docId],
    },
    { question: "Which people and organizations are mentioned, and why?" },
    { question: "What are the main topics in my documents?" },
  ].slice(0, 3);

  return (
    <div className="enter py-8 sm:py-16">
      <h2 className="mb-3 text-4xl font-bold sm:text-5xl">
        What do you want to know?
      </h2>
      <p className="mb-10 max-w-xl text-lg text-muted-foreground">
        Answers come only from your documents, and each one shows the passages
        it rests on.
      </p>
      <ul className="page divide-y divide-border">
        {suggestions.map(({ question, docIds }) => (
          <li key={question}>
            <button
              type="button"
              onClick={() => onAsk(question, docIds)}
              className="w-full break-words px-5 py-4 text-left text-lg font-medium transition-colors hover:bg-marker-1 sm:px-6"
            >
              {question}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
