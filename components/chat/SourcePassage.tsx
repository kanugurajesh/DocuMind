"use client";

import { X } from "lucide-react";
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { markerStyle } from "@/lib/markers";
import { markPassage } from "@/lib/passage";
import type { OpenSource } from "@/types";

const WIDE = "(min-width: 1024px)";

function useIsWide() {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(WIDE);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
}

interface SourcePassageProps {
  open: OpenSource | null;
  onClose: () => void;
}

// The passage behind a citation: beside the answer, or over it on small screens
export function SourcePassage({ open, onClose }: SourcePassageProps) {
  const isWide = useIsWide();

  // The dialog of small screens does this by itself
  useEffect(() => {
    if (!open || !isWide) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, isWide, onClose]);

  if (!isWide) {
    return (
      <Dialog open={open !== null} onOpenChange={(next) => !next && onClose()}>
        {open && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{open.source.document.filename}</DialogTitle>
              <DialogDescription>
                Passage {open.source.chunkIndex + 1}
              </DialogDescription>
            </DialogHeader>
            <Passage open={open} />
          </DialogContent>
        )}
      </Dialog>
    );
  }

  if (!open) return null;

  return (
    <aside
      aria-label="Source"
      className="flex w-[clamp(22rem,34vw,34rem)] shrink-0 flex-col overflow-hidden py-6 pl-2 pr-6"
    >
      <div
        key={`${open.messageId}-${open.source.chunkId}`}
        className="page slide-in flex min-h-0 flex-col"
      >
        <div className="flex items-start gap-3 p-6 pb-4">
          <span
            className="cite mt-0.5 text-base"
            style={markerStyle(open.position)}
          >
            {open.position}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-lg font-bold leading-snug">
              {open.source.document.filename}
            </h2>
            <p className="text-muted-foreground">
              Passage {open.source.chunkIndex + 1}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={onClose}
            title="Close (Esc)"
          >
            <X />
            Close
          </Button>
        </div>
        <div className="min-h-0 overflow-y-auto px-6 pb-8">
          <Passage open={open} />
        </div>
      </div>
    </aside>
  );
}

function Passage({ open }: { open: OpenSource }) {
  const { source, position, claim } = open;
  const quoteRef = useRef<HTMLQuoteElement>(null);
  const parts = useMemo(
    () => markPassage(source.text, claim),
    [source.text, claim],
  );

  // Bring the marked sentence into view
  // biome-ignore lint/correctness/useExhaustiveDependencies: another passage has other marks
  useEffect(() => {
    quoteRef.current
      ?.querySelector("mark")
      ?.scrollIntoView({ block: "nearest" });
  }, [parts]);

  // A passage is cut to a number of words, often in the middle of a sentence
  const text = source.text.trim();
  const starts = /^[\p{Lu}\p{N}"“'‘(]/u.test(text);
  const ends = /[.!?:"”'’)]$/.test(text);

  return (
    <blockquote
      ref={quoteRef}
      className="whitespace-pre-wrap break-words font-serif text-[1.0625rem] leading-[1.75]"
    >
      {!starts && "… "}
      {parts.map((part, index) =>
        part.marked ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one passage keep their order
          <Fragment key={index}>
            <mark className="mark mark-sweep" style={markerStyle(position)}>
              {part.text.trimEnd()}
            </mark>
            {part.text.slice(part.text.trimEnd().length)}
          </Fragment>
        ) : (
          part.text
        ),
      )}
      {!ends && " …"}
    </blockquote>
  );
}
