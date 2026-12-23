"use client";

import { Bot, Loader2, RotateCcw, Search, User } from "lucide-react";
import { memo, useMemo, useState } from "react";
import Markdown, { type Components } from "react-markdown";
import { Button } from "@/components/ui/button";
import { linkCitations } from "@/lib/citations";
import type { ChatMessageProps, SearchResult } from "@/types";

const formatTimestamp = (timestamp: Date) =>
  new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));

export const ChatMessage = memo(function ChatMessage({
  message,
  onSourceClick,
  onRetry,
}: ChatMessageProps) {
  if (message.role === "user") {
    return (
      <div className="flex gap-3 justify-end animate-fadeIn">
        <div className="min-w-0 max-w-3xl p-4 bg-primary text-primary-foreground">
          <div className="whitespace-pre-wrap break-words text-sm leading-relaxed">
            {message.content}
          </div>
          <div className="text-xs mt-3 font-mono text-primary-foreground/70 text-right">
            {formatTimestamp(message.timestamp)}
          </div>
        </div>
        <div className="hidden sm:flex shrink-0 w-9 h-9 rounded-sm border border-border bg-secondary items-center justify-center">
          <User className="h-4 w-4 text-secondary-foreground" />
        </div>
      </div>
    );
  }

  const pending = message.status === "pending";
  const searches = message.searches ?? [];

  return (
    <div className="flex gap-3 justify-start animate-fadeIn">
      <div className="hidden sm:flex shrink-0 w-9 h-9 rounded-sm border border-border bg-primary items-center justify-center">
        <Bot className="h-4 w-4 text-primary-foreground" />
      </div>

      <div
        className="min-w-0 max-w-3xl p-4 card-index text-foreground"
        aria-live="polite"
        aria-busy={pending}
      >
        {message.status === "error" ? (
          <div className="space-y-3">
            <p className="text-sm leading-relaxed text-destructive">
              {message.content}
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onRetry?.(message.id)}
            >
              <RotateCcw />
              Try again
            </Button>
          </div>
        ) : (
          <>
            {searches.length > 0 && (
              <div className={message.content || pending ? "mb-4" : ""}>
                <span className="catalog-number">ALSO SEARCHED FOR</span>
                <ol className="mt-2 flex flex-wrap gap-2">
                  {searches.map((search, index) => (
                    <li
                      // biome-ignore lint/suspicious/noArrayIndexKey: append-only list that can repeat a search
                      key={index}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs border border-border bg-background animate-fadeIn"
                    >
                      <Search className="h-3 w-3 shrink-0 text-muted-foreground" />
                      {search}
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {message.content ? (
              <Answer
                text={message.content}
                sources={pending ? undefined : message.sources}
                onSourceClick={onSourceClick}
              />
            ) : (
              pending && (
                <p className="flex items-center gap-3 text-sm font-medium">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {searches.length > 0
                    ? "Following up on what it found…"
                    : "Searching your documents…"}
                </p>
              )
            )}
          </>
        )}

        {!pending && (
          <div className="text-xs mt-3 font-mono text-muted-foreground">
            {formatTimestamp(message.timestamp)}
          </div>
        )}
      </div>
    </div>
  );
});

interface AnswerProps {
  text: string;
  sources?: SearchResult[]; // missing while the answer is being written
  onSourceClick: (source: SearchResult) => void;
}

function Answer({ text, sources, onSourceClick }: AnswerProps) {
  const [showOthers, setShowOthers] = useState(false);
  const { markdown, cited } = linkCitations(
    text,
    sources ? sources.length : Number.POSITIVE_INFINITY,
  );

  const components = useMemo<Components>(
    () => ({
      a: ({ href, children }) => {
        const citation = href?.match(/^#source-(\d+)$/);
        if (!citation) {
          return (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-ledger"
            >
              {children}
            </a>
          );
        }
        const source = sources?.[Number(citation[1]) - 1];
        return (
          <button
            type="button"
            disabled={!source}
            onClick={() => source && onSourceClick(source)}
            title={source?.document.filename}
            className="px-1.5 font-mono text-xs border border-border bg-secondary text-secondary-foreground enabled:cursor-pointer enabled:hover:border-ledger focus-ring-enhanced transition-colors"
          >
            {children}
          </button>
        );
      },
    }),
    [sources, onSourceClick],
  );

  const numbered = (sources ?? []).map((source, index) => ({
    source,
    number: index + 1,
  }));
  const used = numbered.filter(({ number }) => cited.includes(number));
  const others = numbered.filter(({ number }) => !cited.includes(number));

  return (
    <>
      <div className="break-words text-sm leading-relaxed space-y-3 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-5 [&_ol]:pl-5 [&_li]:mt-1 [&_code]:font-mono [&_pre]:overflow-x-auto">
        {/* Images are dropped: a document could otherwise make the model
            embed one that calls out to another site */}
        <Markdown disallowedElements={["img"]} components={components}>
          {markdown}
        </Markdown>
      </div>

      {numbered.length > 0 && (
        <div className="mt-4 pt-3 border-t border-border space-y-2">
          {used.length > 0 && (
            <>
              <span className="catalog-number block">SOURCES</span>
              {used.map(({ source, number }) => (
                <SourceRow
                  key={source.chunkId}
                  source={source}
                  number={number}
                  onClick={onSourceClick}
                />
              ))}
            </>
          )}
          {others.length > 0 && (
            <button
              type="button"
              onClick={() => setShowOthers(!showOthers)}
              aria-expanded={showOthers}
              className="block py-1 text-xs text-muted-foreground underline decoration-ledger hover:text-foreground cursor-pointer focus-ring-enhanced"
            >
              {showOthers ? "Hide" : "Show"} {others.length}{" "}
              {used.length > 0 ? "other " : ""}
              {others.length === 1 ? "passage" : "passages"} it read
              {used.length > 0 ? "" : ", none cited"}
            </button>
          )}
          {showOthers &&
            others.map(({ source, number }) => (
              <SourceRow
                key={source.chunkId}
                source={source}
                number={number}
                onClick={onSourceClick}
              />
            ))}
        </div>
      )}
    </>
  );
}

interface SourceRowProps {
  source: SearchResult;
  number: number;
  onClick: (source: SearchResult) => void;
}

function SourceRow({ source, number, onClick }: SourceRowProps) {
  return (
    <button
      type="button"
      onClick={() => onClick(source)}
      className="flex w-full gap-3 border border-border bg-background p-3 text-left text-sm cursor-pointer hover:border-ledger focus-ring-enhanced transition-colors"
    >
      <span className="font-mono text-xs leading-5 text-muted-foreground">
        [{number}]
      </span>
      <span className="min-w-0">
        <span className="block font-medium break-words">
          {source.document.filename}
        </span>
        <span className="line-clamp-2 text-muted-foreground leading-relaxed">
          {source.text}
        </span>
      </span>
    </button>
  );
}
