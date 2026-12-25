"use client";

import { RotateCcw, Search } from "lucide-react";
import {
  type ComponentProps,
  createContext,
  memo,
  useContext,
  useMemo,
  useState,
} from "react";
import Markdown, { type Components } from "react-markdown";
import { Reading } from "@/components/brand/reading";
import { Button } from "@/components/ui/button";
import { linkCitations } from "@/lib/citations";
import { markerStyle } from "@/lib/markers";
import { citingText, markPassage } from "@/lib/passage";
import type { ChatMessageProps, OpenSource, SearchResult } from "@/types";

export const ChatMessage = memo(function ChatMessage({
  message,
  onSourceClick,
  openSource,
  onRetry,
}: ChatMessageProps) {
  if (message.role === "user") {
    return (
      <h2
        data-question=""
        className="enter whitespace-pre-wrap break-words pt-4 text-2xl font-bold leading-snug first:pt-0 sm:text-3xl"
      >
        {message.content}
      </h2>
    );
  }

  const pending = message.status === "pending";
  const searches = message.searches ?? [];

  if (message.status === "error") {
    return (
      <div
        role="alert"
        className="enter flex flex-wrap items-center gap-4 rounded-lg bg-destructive-tint px-5 py-4 text-destructive"
      >
        <p className="flex-1 basis-64 font-medium">{message.content}</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => onRetry?.(message.id)}
        >
          <RotateCcw />
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div
      className="page enter @container p-5 sm:p-8"
      aria-live="polite"
      aria-busy={pending}
    >
      {searches.length > 0 && (
        <ul className="mb-4 space-y-1 text-muted-foreground">
          {searches.map((search, index) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: append-only list that can repeat a search
              key={index}
              className="enter flex items-start gap-2"
            >
              <Search aria-hidden="true" className="mt-1 size-4 shrink-0" />
              Also searched for “{search}”
            </li>
          ))}
        </ul>
      )}

      {message.content ? (
        <Answer
          messageId={message.id}
          text={message.content}
          sources={pending ? undefined : message.sources}
          onSourceClick={onSourceClick}
          openSource={openSource}
        />
      ) : (
        pending && (
          <Reading
            label={
              searches.length > 0
                ? "Following up on what it found…"
                : "Reading your documents…"
            }
          />
        )
      )}
    </div>
  );
});

// The id of the open source. A context, because the numbers in the text would
// be replaced by new ones, and lose focus, if they were rendered with it.
const OpenId = createContext<string | undefined>(undefined);

interface CitationProps extends ComponentProps<"button"> {
  position: number;
  source?: SearchResult;
}

function Citation({ position, source, ...props }: CitationProps) {
  const openId = useContext(OpenId);
  return (
    <button
      type="button"
      disabled={!source}
      aria-label={`Source ${position}${source ? `, ${source.document.filename}` : ""}`}
      aria-pressed={source !== undefined && source.chunkId === openId}
      title={source?.document.filename}
      className="cite"
      style={markerStyle(position)}
      {...props}
    >
      {position}
    </button>
  );
}

interface AnswerProps {
  messageId: string;
  text: string;
  sources?: SearchResult[]; // missing while the answer is being written
  onSourceClick: (source: OpenSource) => void;
  openSource: OpenSource | null;
}

function Answer({
  messageId,
  text,
  sources,
  onSourceClick,
  openSource,
}: AnswerProps) {
  const [showOthers, setShowOthers] = useState(false);
  const { markdown, order } = useMemo(() => {
    const { markdown } = linkCitations(
      text,
      sources ? sources.length : Number.POSITIVE_INFINITY,
    );
    // Numbered as they come up, so that a source keeps its number and colour
    // while the rest of the answer is written
    const found = markdown.matchAll(/\(#source-(\d+)\)/g);
    return { markdown, order: [...new Set([...found].map(([, n]) => +n))] };
  }, [text, sources]);
  const openId = openSource?.source.chunkId;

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
              className="link"
            >
              {children}
            </a>
          );
        }
        const position = order.indexOf(Number(citation[1])) + 1;
        const source = sources?.[Number(citation[1]) - 1];
        return (
          <Citation
            position={position}
            source={source}
            onClick={() =>
              source &&
              onSourceClick({
                source,
                position,
                messageId,
                claim: citingText(markdown, Number(citation[1])),
              })
            }
          />
        );
      },
    }),
    [markdown, order, sources, onSourceClick, messageId],
  );

  const used = sources
    ? order.flatMap((number) => sources[number - 1] ?? [])
    : [];
  const others = (sources ?? []).filter((source) => !used.includes(source));

  const row = (source: SearchResult, index: number, cited: boolean) => {
    const position = cited ? index + 1 : used.length + index + 1;
    const claim = cited ? citingText(markdown, order[index]) : "";
    return (
      <SourceRow
        key={source.chunkId}
        source={source}
        preview={
          markPassage(source.text, claim).find((part) => part.marked)?.text ??
          source.text
        }
        position={position}
        cited={cited}
        open={source.chunkId === openId}
        onClick={() => onSourceClick({ source, position, messageId, claim })}
      />
    );
  };

  return (
    // Its sources are beside the answer where there is room, or under it
    <div className="@4xl:grid @4xl:grid-cols-[minmax(0,1fr)_21rem] @4xl:gap-10">
      <div className="max-w-[78ch] space-y-4 break-words text-lg leading-relaxed [&_:is(h1,h2,h3)]:text-xl [&_:is(h1,h2,h3)]:font-bold [&_code]:text-[0.92em] [&_li]:mt-1.5 [&_ol]:list-decimal [&_ol]:pl-6 [&_pre]:overflow-x-auto [&_ul]:list-disc [&_ul]:pl-6">
        {/* Images are dropped: a document could otherwise make the model
            embed one that calls out to another site */}
        <OpenId value={openId}>
          <Markdown disallowedElements={["img"]} components={components}>
            {markdown}
          </Markdown>
        </OpenId>
      </div>

      {used.length + others.length > 0 && (
        <div className="enter -mx-3 mt-6 border-t border-border pt-3 @4xl:mx-0 @4xl:mt-0 @4xl:border-l @4xl:border-t-0 @4xl:pl-4 @4xl:pt-0">
          {used.length > 0 && (
            <ul>{used.map((source, index) => row(source, index, true))}</ul>
          )}
          {others.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowOthers(!showOthers)}
              aria-expanded={showOthers}
              className="font-medium text-muted-foreground"
            >
              {showOthers ? "Hide" : "Show"} {others.length}{" "}
              {used.length > 0 ? "other " : ""}
              {others.length === 1 ? "passage" : "passages"} it read
              {used.length > 0 ? "" : ", none cited"}
            </Button>
          )}
          {showOthers && (
            <ul className="enter">
              {others.map((source, index) => row(source, index, false))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

interface SourceRowProps {
  source: SearchResult;
  preview: string;
  position: number;
  cited: boolean;
  open: boolean;
  onClick: () => void;
}

function SourceRow({
  source,
  preview,
  position,
  cited,
  open,
  onClick,
}: SourceRowProps) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-pressed={open}
        className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-accent aria-pressed:bg-accent"
      >
        <span
          className="cite mt-0.5 shrink-0"
          style={cited ? markerStyle(position) : undefined}
        >
          {position}
        </span>
        <span className="min-w-0">
          <span className="block break-words font-semibold">
            {source.document.filename}
          </span>
          <span className="line-clamp-2 font-serif text-[0.9375rem] text-muted-foreground">
            {preview}
          </span>
        </span>
      </button>
    </li>
  );
}
