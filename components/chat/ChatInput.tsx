"use client";

import { ArrowUp } from "lucide-react";
import { type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { MAX_QUESTION_LENGTH } from "@/lib/chat-events";
import { cn } from "@/lib/utils";
import type { ChatInputProps } from "@/types";

const MAX_HEIGHT = 160;

export function ChatInput({
  onSend,
  onClear,
  disabled = false,
  placeholder = "Ask a question",
}: ChatInputProps) {
  const [message, setMessage] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const question = message.trim();
  const tooLong = question.length > MAX_QUESTION_LENGTH;
  const canSend = question.length > 0 && !tooLong && !disabled;

  // Grow with the text, and shrink back once it is sent or cleared
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the text changes
  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, MAX_HEIGHT)}px`;
  }, [message]);

  const handleSubmit = () => {
    if (!canSend) return;
    onSend(question);
    setMessage("");
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // isComposing: Enter is picking a word in an input method editor
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="pb-4">
      <div className="flex items-end gap-2 rounded-xl bg-card p-2 shadow-lifted outline-2 outline-transparent transition-[outline-color] focus-within:outline-ring">
        <textarea
          ref={textareaRef}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label="Your question"
          aria-invalid={tooLong}
          rows={1}
          className="block min-h-10 w-full resize-none bg-transparent px-3 py-1.5 text-lg leading-normal outline-none placeholder:text-muted-foreground"
        />
        <Button
          size="icon"
          onClick={handleSubmit}
          disabled={!canSend}
          aria-label="Ask"
          title={disabled ? "Waiting for the answer" : "Ask (Enter)"}
          className="shrink-0"
        >
          <ArrowUp />
        </Button>
      </div>

      <div className="mt-2 flex min-h-9 items-center justify-between gap-4 px-2 text-sm text-muted-foreground">
        <span>Each question is answered on its own, without earlier ones.</span>
        {question.length > MAX_QUESTION_LENGTH * 0.8 ? (
          <span
            className={cn(
              "shrink-0 tabular-nums",
              tooLong && "font-semibold text-destructive",
            )}
          >
            {question.length} of {MAX_QUESTION_LENGTH}
          </span>
        ) : (
          onClear && (
            <Button
              variant="ghost"
              size="sm"
              onClick={onClear}
              className="font-medium text-muted-foreground"
            >
              Clear chat
            </Button>
          )
        )}
      </div>
    </div>
  );
}
