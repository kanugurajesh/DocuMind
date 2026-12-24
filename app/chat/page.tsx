"use client";

import { ArrowLeft, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { v4 as uuidv4 } from "uuid";
import { ChatInterface } from "@/components/chat/ChatInterface";
import { AppLayout } from "@/components/layout/app-layout";
import { Button } from "@/components/ui/button";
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
        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
        </div>
      </AppLayout>
    );
  }

  if (!user) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="card-index p-8 text-center max-w-md mx-auto">
            <h1 className="font-display text-2xl font-semibold mb-4 text-foreground">
              Sign in required
            </h1>
            <p className="text-muted-foreground mb-6">
              Sign in to reach the chat interface and ask questions of your
              documents.
            </p>
            <Button asChild>
              <Link href="/sign-in">Sign in</Link>
            </Button>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      {/* Fills the space under the 4rem header, so the input stays in view */}
      <div className="container mx-auto px-4 py-4 h-[calc(100dvh-4rem-1px)] flex flex-col">
        <div className="flex items-center justify-between gap-4 mb-4">
          <div>
            <p className="catalog-number mb-1">READING ROOM</p>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold mb-1 text-foreground">
              Document Chat
            </h1>
            <p className="hidden sm:block text-muted-foreground">
              Ask a question in plain language and get an answer with its source
              attached.
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={clearChat}
              disabled={messages.length === 0}
            >
              <Trash2 />
              Clear chat
            </Button>

            <Button
              variant="outline"
              size="sm"
              asChild
              className="hidden sm:inline-flex"
            >
              <Link href="/dashboard">
                <ArrowLeft />
                Dashboard
              </Link>
            </Button>
          </div>
        </div>

        <div className="flex-1 min-h-0">
          <ChatInterface
            onMessageSend={handleMessageSend}
            onRetry={handleRetry}
            messages={messages}
            documents={documents}
            onSamplesDone={loadDocuments}
            loading={loading}
          />
        </div>
      </div>
    </AppLayout>
  );
}
