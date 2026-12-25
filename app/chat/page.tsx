"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { v4 as uuidv4 } from "uuid";
import { ReadingPage } from "@/components/brand/reading";
import { ChatInterface } from "@/components/chat/ChatInterface";
import { AppLayout } from "@/components/layout/app-layout";
import { SignInRequired } from "@/components/layout/sign-in-required";
import { useAuthUser } from "@/lib/auth/client";
import {
  askDocuments,
  RateLimitedError,
  SessionEndedError,
} from "@/lib/chat-stream";
import { isBeingProcessed } from "@/lib/utils";
import type { ChatMessage, Document } from "@/types";

export default function ChatPage() {
  const { user, isLoaded } = useAuthUser();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [documents, setDocuments] = useState<Document[] | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const userId = user?.id;
  const loading = messages.some((message) => message.status === "pending");

  // Only used by the empty chat, which works without them if this fails
  const loadDocuments = useCallback(async () => {
    try {
      const response = await fetch("/api/documents?limit=100");
      if (!response.ok) throw new Error(`Status ${response.status}`);
      setDocuments((await response.json()).documents);
    } catch (error) {
      console.error("Error loading documents:", error);
    }
  }, []);

  useEffect(() => {
    if (userId) loadDocuments();
  }, [userId, loadDocuments]);

  // Keep checking on documents that are still being read
  const waiting =
    messages.length === 0 && (documents ?? []).some(isBeingProcessed);
  useEffect(() => {
    if (!waiting) return;
    const interval = setInterval(loadDocuments, 3000);
    return () => clearInterval(interval);
  }, [waiting, loadDocuments]);

  useEffect(() => () => requestRef.current?.abort(), []);

  // Fill in the assistant message `id` as its answer arrives
  const answer = useCallback(
    async (id: string, request: NonNullable<ChatMessage["request"]>) => {
      if (!userId) return;
      const update = (change: (message: ChatMessage) => Partial<ChatMessage>) =>
        setMessages((prev) =>
          prev.map((message) =>
            message.id === id ? { ...message, ...change(message) } : message,
          ),
        );

      const controller = new AbortController();
      requestRef.current = controller;
      try {
        const response = await askDocuments(
          { ...request, userId, maxResults: 10 },
          controller.signal,
          (event) =>
            update(({ searches = [] }) =>
              event.type === "search"
                ? { searches: [...searches, event.query] }
                : { content: event.text },
            ),
        );
        update(() => ({
          status: undefined,
          content: response.answer,
          sources: response.sources,
          searches: response.searches,
          timestamp: new Date(),
        }));
      } catch (error) {
        if (controller.signal.aborted) return; // chat cleared or page left
        console.error("Chat error:", error);
        update(() => ({
          status: "error",
          content:
            error instanceof SessionEndedError
              ? "Your session has ended. Sign in again, then retry."
              : error instanceof RateLimitedError
                ? error.message
                : "Something went wrong while answering this question.",
          searches: undefined,
          timestamp: new Date(),
        }));
      }
    },
    [userId],
  );

  const handleMessageSend = (query: string, docIds?: string[]) => {
    const id = uuidv4();
    const request = { query, docIds };
    setMessages((prev) => [
      ...prev,
      { id: uuidv4(), role: "user", content: query, timestamp: new Date() },
      {
        id,
        role: "assistant",
        content: "",
        timestamp: new Date(),
        status: "pending",
        request,
      },
    ]);
    answer(id, request);
  };

  const handleRetry = (id: string) => {
    const request = messages.find((message) => message.id === id)?.request;
    if (!request || loading) return;
    setMessages((prev) =>
      prev.map((message) =>
        message.id === id
          ? { ...message, status: "pending", content: "" }
          : message,
      ),
    );
    answer(id, request);
  };

  const clearChat = () => {
    requestRef.current?.abort();
    setMessages([]);
  };

  if (!isLoaded) {
    return (
      <AppLayout>
        <ReadingPage label="Getting ready…" />
      </AppLayout>
    );
  }

  if (!user) {
    return (
      <AppLayout>
        <SignInRequired reason="Sign in to ask questions about your documents." />
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <ChatInterface
        onMessageSend={handleMessageSend}
        onRetry={handleRetry}
        onClear={clearChat}
        messages={messages}
        documents={documents}
        onSamplesDone={loadDocuments}
        loading={loading}
      />
    </AppLayout>
  );
}
