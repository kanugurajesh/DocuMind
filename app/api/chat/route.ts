import { NextResponse } from "next/server";
import { generateChatResponse } from "@/lib/ai/chat";
import { trackUsage } from "@/lib/ai-usage";
import { validateUserAccess, withAuth } from "@/lib/api/auth-middleware";
import {
  createForbiddenError,
  createValidationError,
  handleApiError,
} from "@/lib/api/error-handling";
import { type ChatEvent, MAX_QUESTION_LENGTH } from "@/lib/chat-events";
import { limitRequests } from "@/lib/limits";
import type { ChatRequest } from "@/types";

// POST /api/chat - Answer a question, streaming progress as ChatEvent lines
export const POST = withAuth(async ({ userId, request }) => {
  try {
    const body: ChatRequest = await request.json();

    // Validate request
    if (!body.query?.trim()) {
      return createValidationError("Query is required");
    }
    if (body.query.trim().length > MAX_QUESTION_LENGTH) {
      return createValidationError(
        `Questions can be up to ${MAX_QUESTION_LENGTH} characters`,
      );
    }

    // Ensure user can only query their own documents
    const accessError = validateUserAccess(body.userId, userId);
    if (accessError) {
      return createForbiddenError();
    }

    const limited =
      (await limitRequests("chat", userId)) ??
      (await limitRequests("dailyQuestions", userId));
    if (limited) return limited;

    const context = {
      query: body.query.trim(),
      userId,
      // Capped: every result is stuffed into the LLM prompt as context
      maxResults: Math.min(Math.max(Number(body.maxResults) || 10, 1), 50),
      docIds: body.docIds,
    };

    const encoder = new TextEncoder();
    let closed = false; // the browser left; writing would throw
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: ChatEvent) => {
          if (closed) return;
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        };
        try {
          const response = await trackUsage(userId, "chat", () =>
            generateChatResponse(context, {
              onSearch: (query) => send({ type: "search", query }),
              onDraft: (text) => send({ type: "draft", text }),
            }),
          );
          send({ type: "done", response });
        } catch {
          // Already logged. The status line has been sent, so say it in-band.
          send({ type: "error" });
        }
        if (!closed) controller.close();
      },
      cancel() {
        closed = true;
      },
    });

    return new NextResponse(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        // no-transform stops compression from holding pieces back
        "Cache-Control": "no-store, no-transform",
      },
    });
  } catch (error) {
    return handleApiError(error, "Chat API");
  }
});

// GET /api/chat - Get chat history (placeholder for future implementation)
export const GET = withAuth<any>(async ({ userId: _userId }) => {
  try {
    // TODO: Implement chat history retrieval
    // For now, return empty history
    return NextResponse.json({
      success: true,
      data: {
        messages: [],
        total: 0,
      },
    });
  } catch (error) {
    return handleApiError(error, "Get chat history");
  }
});
