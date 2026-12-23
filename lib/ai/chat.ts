import type { ChatResponse, SearchResult } from "@/types";
import { getDocumentsCollection } from "../db/mongodb";
import { searchVectors } from "../db/qdrant";
import { type AgentProgress, answerWithAgent } from "./agent";
import { generateGroundedAnswer } from "./answer";
import { getChatProvider } from "./client";
import { generateQueryEmbedding } from "./embeddings";

// Passages per follow-up search, as evaluated in eval/agent.ts
const AGENT_SEARCH_RESULTS = 5;

export interface ChatContext {
  query: string;
  userId: string;
  maxResults?: number;
  minScore?: number;
  docIds?: string[];
}

// Main chat function that combines search and LLM reasoning
export async function generateChatResponse(
  context: ChatContext,
  progress?: AgentProgress,
): Promise<ChatResponse> {
  try {
    // Step 1: Generate embedding for the user query
    const queryEmbedding = await generateQueryEmbedding(context.query);

    // Step 2: Search for relevant chunks using semantic similarity
    const searchResults = await performSemanticSearch({
      queryEmbedding,
      userId: context.userId,
      maxResults: context.maxResults || 10,
      minScore: context.minScore || 0.2,
      docIds: context.docIds,
    });

    if (searchResults.length === 0) {
      return {
        answer:
          "I couldn't find any relevant information in your documents to answer this question. Try asking about topics covered in your uploaded documents.",
        sources: [],
        confidence: 0,
      };
    }

    // Step 3: Answer. With Gemini the model may search again first, which helps
    // when a question chains several facts (see eval/README.md). Ollama answers
    // from the first search: longer prompts overflow its default context window.
    if (getChatProvider() === "gemini") {
      return await generateAgentAnswer(context, searchResults, progress);
    }

    const llmResponse = await generateAnswerWithContext(
      context.query,
      searchResults,
      progress?.onDraft,
    );

    return {
      answer: llmResponse.answer,
      sources: searchResults,
      confidence: llmResponse.confidence,
    };
  } catch (error) {
    console.error("Error generating chat response:", error);
    throw new Error("Failed to generate response");
  }
}

// Perform semantic search across user's documents
async function performSemanticSearch({
  queryEmbedding,
  userId,
  maxResults,
  minScore,
  docIds,
}: {
  queryEmbedding: number[];
  userId: string;
  maxResults: number;
  minScore: number;
  docIds?: string[];
}): Promise<SearchResult[]> {
  try {
    // Search vectors in Qdrant
    const qdrantResults = await searchVectors(
      queryEmbedding,
      userId,
      maxResults,
      minScore,
      docIds,
    );

    // Get document metadata from MongoDB
    const documentsCollection = await getDocumentsCollection();
    const docMap = new Map();

    // Build document map for quick lookup
    if (qdrantResults.length > 0) {
      const uniqueDocIds = [
        ...new Set(qdrantResults.map((r) => r.payload?.docId).filter(Boolean)),
      ];

      const documents = await documentsCollection
        .find({
          docId: { $in: uniqueDocIds },
          userId,
        })
        .toArray();

      documents.forEach((doc) => {
        docMap.set(doc.docId, {
          filename: doc.filename,
          uploadedAt: doc.uploadedAt,
        });
      });
    }

    // Transform results to SearchResult format
    const searchResults = qdrantResults.flatMap((result, index) => {
      const payload = result.payload || {};
      const docInfo = docMap.get(payload.docId);
      // No record means the document was deleted, so its text must not be used
      if (!docInfo) return [];

      return {
        chunkId: result.id?.toString() || `result_${index}`,
        // `??`, not `||`: chunk 0 is a valid index
        chunkIndex: (payload.chunkIndex as number) ?? index,
        docId: (payload.docId as string) || "",
        text: (payload.text as string) || "",
        score: result.score || 0,
        document: docInfo,
      };
    });

    return searchResults;
  } catch (error) {
    // No collection yet means nothing has been uploaded. Anything else is an
    // outage, which must not be reported as "not in your documents".
    if ((error as { status?: number })?.status === 404) return [];
    throw error;
  }
}

// Let the model run further searches, limited to the same user and documents
async function generateAgentAnswer(
  context: ChatContext,
  firstResults: SearchResult[],
  progress?: AgentProgress,
): Promise<ChatResponse> {
  // The agent only sees filename and text; keep the full results to show later
  const found = new Map<string, SearchResult>();
  const toSources = (results: SearchResult[]) =>
    results.map((result) => {
      const source = { filename: result.document.filename, text: result.text };
      const key = JSON.stringify(source);
      if (!found.has(key)) found.set(key, result);
      return source;
    });

  const { answer, sources, steps } = await answerWithAgent(
    context.query,
    {
      search: async (query) =>
        toSources(
          await performSemanticSearch({
            queryEmbedding: await generateQueryEmbedding(query),
            userId: context.userId,
            maxResults: AGENT_SEARCH_RESULTS,
            minScore: context.minScore || 0.2,
            docIds: context.docIds,
          }),
        ),
    },
    toSources(firstResults),
    progress,
  );

  return {
    answer,
    // Citation order, so [Source 3] in the answer is the third reference
    sources: sources.flatMap(
      ({ filename, text }) =>
        found.get(JSON.stringify({ filename, text })) ?? [],
    ),
    confidence: calculateConfidence(answer, firstResults),
    searches: steps.map((step) => step.input),
  };
}

// Confidence from search scores and answer length
function calculateConfidence(answer: string, results: SearchResult[]): number {
  const avgScore =
    results.reduce((sum, result) => sum + result.score, 0) / results.length;
  return Math.min(avgScore * 0.8 + (answer.length > 50 ? 0.2 : 0), 1.0);
}

// Generate answer using LLM with retrieved context
async function generateAnswerWithContext(
  query: string,
  searchResults: SearchResult[],
  onDraft?: AgentProgress["onDraft"],
): Promise<{ answer: string; confidence: number }> {
  try {
    const { answer } = await generateGroundedAnswer(
      query,
      searchResults.map((result) => ({
        filename: result.document.filename,
        text: result.text,
      })),
      onDraft,
    );

    return { answer, confidence: calculateConfidence(answer, searchResults) };
  } catch (error) {
    console.error("Error generating answer with context:", error);
    throw error;
  }
}

// Search documents without generating a chat response
export async function performDocumentSearch({
  query,
  userId,
  maxResults = 20,
  minScore = 0.2,
  docIds,
}: {
  query: string;
  userId: string;
  maxResults?: number;
  minScore?: number;
  docIds?: string[];
}): Promise<SearchResult[]> {
  try {
    const queryEmbedding = await generateQueryEmbedding(query);

    return await performSemanticSearch({
      queryEmbedding,
      userId,
      maxResults,
      minScore,
      docIds,
    });
  } catch (error) {
    console.error("Error performing document search:", error);
    return [];
  }
}

export default {
  generateChatResponse,
  performDocumentSearch,
};
