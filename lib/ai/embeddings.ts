import { logError } from "../log";
import {
  getEmbeddingClient,
  getEmbeddingModel,
  getEmbeddingProvider,
} from "./client";
import { recordEmbeddingUsage } from "./usage";

type EmbeddingTask = "document" | "query";

// nomic-embed-text is trained with task prefixes: stored passages and search
// queries are meant to be embedded differently. EMBEDDING_TASK_PREFIXES turns
// this on; vectors made with and without prefixes should not be mixed.
function withTaskPrefix(text: string, task: EmbeddingTask): string {
  const trimmed = text.trim();
  if (
    process.env.EMBEDDING_TASK_PREFIXES !== "true" ||
    !getEmbeddingModel().startsWith("nomic-embed-text")
  ) {
    return trimmed;
  }
  return `${task === "query" ? "search_query" : "search_document"}: ${trimmed}`;
}

async function embedBatch(
  texts: string[],
  task: EmbeddingTask,
): Promise<number[][]> {
  const expected = Number(process.env.EMBEDDING_DIMENSIONS) || undefined;
  const model = getEmbeddingModel();
  const input = texts.map((text) => withTaskPrefix(text, task));
  const response = await getEmbeddingClient().embeddings.create({
    model,
    input,
    // The SDK otherwise asks for base64 and decodes whatever comes back, which
    // corrupts vectors from compatible servers that ignore the parameter
    encoding_format: "float",
    // Gemini defaults to 3072 dimensions but can return shorter vectors
    ...(getEmbeddingProvider() === "gemini" && expected
      ? { dimensions: expected }
      : {}),
  });

  recordEmbeddingUsage(model, input, response.usage);

  const embeddings = response.data.map((item) => item.embedding);
  if (embeddings.length !== texts.length) {
    throw new Error(
      `Expected ${texts.length} embeddings but received ${embeddings.length}`,
    );
  }
  const actual = embeddings[0]?.length;
  if (expected && actual !== expected) {
    throw new Error(
      `${model} returned ${actual}-dimension vectors but EMBEDDING_DIMENSIONS is ${expected}`,
    );
  }
  return embeddings;
}

// Generate embeddings for text
export async function generateEmbedding(
  text: string,
  task: EmbeddingTask = "document",
): Promise<number[]> {
  try {
    const [embedding] = await embedBatch([text], task);
    return embedding;
  } catch (error) {
    logError("Error generating embedding", error);
    throw new Error("Failed to generate embedding", { cause: error });
  }
}

// Generate embeddings for multiple texts in batch
export async function generateEmbeddings(
  texts: string[],
  task: EmbeddingTask = "document",
): Promise<number[][]> {
  try {
    // Embedding APIs have input limits, so we need to batch the requests
    const batchSize = 100;
    const embeddings: number[][] = [];

    for (let i = 0; i < texts.length; i += batchSize) {
      embeddings.push(
        ...(await embedBatch(texts.slice(i, i + batchSize), task)),
      );

      // Small delay between batches to respect rate limits
      if (i + batchSize < texts.length) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }

    return embeddings;
  } catch (error) {
    logError("Error generating embeddings", error);
    throw new Error("Failed to generate embeddings", { cause: error });
  }
}

// Generate embedding for search queries
export async function generateQueryEmbedding(query: string): Promise<number[]> {
  return generateEmbedding(query, "query");
}

// Calculate cosine similarity between two vectors
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new Error("Vectors must have the same length");
  }

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  const magnitude = Math.sqrt(normA) * Math.sqrt(normB);

  if (magnitude === 0) {
    return 0;
  }

  return dotProduct / magnitude;
}

export default {
  generateEmbedding,
  generateEmbeddings,
  generateQueryEmbedding,
  cosineSimilarity,
};
