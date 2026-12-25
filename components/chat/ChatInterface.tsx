"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import Link from "next/link";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Reading } from "@/components/brand/reading";
import { SampleDocumentsButton } from "@/components/documents/SampleDocumentsButton";
import { PaperScene } from "@/components/motion/paper-scene";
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
  const [away, setAway] = useState({ fromTop: false, fromEnd: false });
  const listRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  const anchorRef = useRef<{ element: Element; top: number } | null>(null);
  const empty = messages.length === 0;
  const pending = messages.at(-1)?.status === "pending";

  const scrollTo = useCallback((top: number) => {
    listRef.current?.scrollTo({
      top,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }, []);

  // Down to the end of the last answer, but never past its question
  const scrollToEnd = useCallback(() => {
    const list = listRef.current;
    const question = [...(list?.querySelectorAll("[data-question]") ?? [])].at(
      -1,
    );
    if (!list || !question) return;
    const top =
      question.getBoundingClientRect().top -
      list.getBoundingClientRect().top +
      list.scrollTop;
    scrollTo(Math.min(top - 24, list.scrollHeight - list.clientHeight));
  }, [scrollTo]);

  const checkPosition = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const below = list.scrollHeight - list.scrollTop - list.clientHeight;
    if (below < 30) followRef.current = true; // back at the end
    const next = { fromTop: list.scrollTop > 200, fromEnd: below > 200 };
    setAway((now) =>
      now.fromTop === next.fromTop && now.fromEnd === next.fromEnd ? now : next,
    );
  }, []);

  // Follow the answer while it is written, and once more when its sources
  // appear, until the reader scrolls up
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the conversation grows
  useEffect(() => {
    if (!followRef.current) return;
    if (pending) scrollTo(listRef.current?.scrollHeight ?? 0);
    else scrollToEnd();
  }, [messages, pending, scrollTo, scrollToEnd]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the content is another one once there are messages
  useEffect(() => {
    if (!contentRef.current) return;
    const observer = new ResizeObserver(checkPosition);
    observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, [checkPosition, empty]);

  // The answers get narrower or wider when a source opens or closes. Keep the
  // number that was clicked where it is.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when a source opens or closes
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    anchorRef.current = null;
    if (!anchor || !listRef.current) return;
    listRef.current.scrollTop +=
      anchor.element.getBoundingClientRect().top - anchor.top;
  }, [openSource]);

  const showSource = useCallback((source: OpenSource | null) => {
    const element = listRef.current?.querySelector(
      source ? "button:focus" : "[aria-pressed=true]",
    );
    anchorRef.current = element
      ? { element, top: element.getBoundingClientRect().top }
      : null;
    followRef.current = false;
    // Choosing the open source again closes it
    setOpenSource((open) =>
      source &&
      open?.messageId === source.messageId &&
      open.source.chunkId === source.source.chunkId
        ? null
        : source,
    );
  }, []);
  const closeSource = useCallback(() => showSource(null), [showSource]);

  const handleSend = (message: string, docIds?: string[]) => {
    followRef.current = true;
    onMessageSend(message, docIds);
  };

  const handleClear = () => {
    setOpenSource(null);
    onClear();
  };

  return (
    // Fills the space under the 4rem header, so the input stays in view
    <div className="flex h-[calc(100dvh-4rem)]">
      <div className="relative flex min-w-0 flex-1 flex-col">
        <h1 className="sr-only">Ask your documents</h1>
        {/* Scrolls over the full width, so its scrollbar is at the edge */}
        <div
          ref={listRef}
          onScroll={checkPosition}
          onWheel={(event) => {
            if (event.deltaY < 0) followRef.current = false;
          }}
          onTouchMove={() => {
            followRef.current = false;
          }}
          className="min-h-0 flex-1 overflow-y-auto px-4 py-8 sm:px-8"
        >
          <div ref={contentRef} className="mx-auto max-w-[84rem]">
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
                    onSourceClick={showSource}
                    openSource={
                      openSource?.messageId === message.id ? openSource : null
                    }
                    onRetry={message.status === "error" ? onRetry : undefined}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="relative px-4 sm:px-8">
          {!empty && (
            <div className="pointer-events-none absolute inset-x-4 bottom-full mx-auto flex max-w-[84rem] justify-end gap-2 pb-3 sm:inset-x-8">
              <JumpButton
                shown={away.fromTop}
                label="To the first question"
                onClick={() => {
                  followRef.current = false;
                  scrollTo(0);
                }}
              >
                <ArrowUp />
              </JumpButton>
              <JumpButton
                shown={away.fromEnd}
                label="To the end"
                onClick={() => {
                  followRef.current = true;
                  scrollTo(listRef.current?.scrollHeight ?? 0);
                }}
              >
                <ArrowDown />
              </JumpButton>
            </div>
          )}
          <div className="mx-auto max-w-[84rem]">
            <ChatInput
              onSend={handleSend}
              onClear={empty ? undefined : handleClear}
              disabled={loading}
              placeholder={
                empty ? "Ask about your documents" : "Ask another question"
              }
            />
          </div>
        </div>
      </div>

      <SourcePassage open={openSource} onClose={closeSource} />
    </div>
  );
}

interface JumpButtonProps {
  shown: boolean;
  label: string;
  onClick: () => void;
  children: ReactNode;
}

function JumpButton({ shown, label, onClick, children }: JumpButtonProps) {
  return (
    <Button
      size="icon"
      onClick={onClick}
      aria-label={label}
      title={label}
      inert={!shown}
      className={cn(
        "rounded-full bg-foreground shadow-lifted transition-[opacity,scale,background-color] hover:bg-primary",
        shown ? "pointer-events-auto" : "scale-75 opacity-0",
      )}
    >
      {children}
    </Button>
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
      <EmptyLayout>
        <h2 className="mb-4 text-3xl font-bold sm:text-4xl">
          Reading your documents
        </h2>
        <Reading
          className="mb-4 text-lg"
          label={`${ready.length} of ${documents.length} ready`}
        />
        <p className="mb-6 max-w-lg text-lg text-muted-foreground">
          Questions you could ask will appear here. This usually takes a minute
          or two.
        </p>
        <Button variant="outline" asChild>
          <Link href="/dashboard">See your documents</Link>
        </Button>
      </EmptyLayout>
    );
  }

  if (ready.length === 0) {
    return (
      <EmptyLayout>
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
      </EmptyLayout>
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
    <EmptyLayout>
      <h2 className="mb-3 text-4xl font-bold sm:text-6xl">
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
    </EmptyLayout>
  );
}

function EmptyLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid items-center gap-12 lg:min-h-[calc(100dvh-17rem)] lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
      <div className="enter py-8" aria-live="polite">
        {children}
      </div>
      <PaperScene
        arrangement="few"
        className="h-full min-h-96 bg-background max-lg:hidden"
      />
    </div>
  );
}
