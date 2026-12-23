"use client";

import { Send, X } from "lucide-react";
import { type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";
import { MAX_QUESTION_LENGTH } from "@/lib/chat-events";
import type { ChatInputProps } from "@/types";

const MAX_HEIGHT = 100;

export function ChatInput({
  onSend,
  disabled = false,
  placeholder = "Ask a question…",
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
    <div>
      <div className="relative bg-background rounded-sm border border-input focus-within:border-ring transition-colors">
        <textarea
          ref={textareaRef}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label="Your question"
          aria-invalid={tooLong}
          rows={1}
          className="block w-full resize-none bg-transparent px-3 py-2.5 pr-20 text-foreground placeholder-muted-foreground focus:outline-none text-sm leading-normal"
        />
        <div className="absolute right-2 bottom-1.5 flex items-center space-x-1">
          {message && (
            <button
              type="button"
              onClick={() => {
                setMessage("");
                textareaRef.current?.focus();
              }}
              className="p-2 rounded-sm text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors"
              aria-label="Clear question"
              title="Clear question"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!canSend}
            className="p-2 rounded-sm transition-colors bg-primary text-primary-foreground hover:bg-primary/85 disabled:bg-muted disabled:text-muted-foreground disabled:cursor-not-allowed"
            aria-label="Send question"
            title={disabled ? "Waiting for the answer…" : "Send (Enter)"}
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex items-start justify-between gap-4 mt-2 px-1 text-xs text-muted-foreground">
        <span>Each question is answered on its own, without earlier ones.</span>
        <span
          className={`shrink-0 font-mono ${tooLong ? "text-destructive font-semibold" : ""}`}
        >
          {question.length}/{MAX_QUESTION_LENGTH}
        </span>
      </div>
    </div>
  );
}
