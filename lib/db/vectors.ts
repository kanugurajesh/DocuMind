import { atlasStore } from "./atlas-vectors";
import { qdrantStore } from "./qdrant";

// Where chunk text and embeddings are kept: Qdrant, or MongoDB Atlas when
// VECTOR_STORE=atlas. The rest of the app only uses this file.

export interface VectorPoint {
  id: string;
  vector: number[];
  payload: { docId: string; userId: string } & Record<string, unknown>;
}

export interface VectorMatch {
  id: string | number;
  score: number; // cosine similarity, from -1 to 1
  payload?: Record<string, unknown> | null;
}

export interface VectorOwner {
  docId: string;
  userId: string;
  vectors: number;
}

export interface VectorStore {
  // Create what the store needs. Safe to repeat.
  initialize(): Promise<void>;
  // Throws when the store can't be used
  check(): Promise<unknown>;
  search(
    queryVector: number[],
    userId: string,
    limit?: number,
    scoreThreshold?: number,
    docIds?: string[],
  ): Promise<VectorMatch[]>;
  // Every chunk of a document in reading order, with its stored vector
  getDocumentChunks(
    docId: string,
    userId: string,
  ): Promise<Array<{ text: string; vector: number[] }>>;
  insert(points: VectorPoint[]): Promise<void>;
  // Both throw unless the vectors are gone
  deleteByDocId(docId: string, userId: string): Promise<void>;
  deleteByUser(userId: string): Promise<void>;
  // Every document that has vectors, of all users. For maintenance only.
  getOwners(): Promise<VectorOwner[]>;
}

export function usesAtlas(): boolean {
  const store = process.env.VECTOR_STORE || "qdrant";
  if (store !== "qdrant" && store !== "atlas") {
    throw new Error('VECTOR_STORE must be "qdrant" or "atlas"');
  }
  return store === "atlas";
}

const getStore = () => (usesAtlas() ? atlasStore : qdrantStore);

export const initializeVectorStore: VectorStore["initialize"] = async () =>
  getStore().initialize();
export const checkVectorStore: VectorStore["check"] = async () =>
  getStore().check();
export const searchVectors: VectorStore["search"] = async (...args) =>
  getStore().search(...args);
export const getDocumentChunks: VectorStore["getDocumentChunks"] = async (
  ...args
) => getStore().getDocumentChunks(...args);
export const insertVectors: VectorStore["insert"] = async (points) =>
  getStore().insert(points);
export const deleteVectorsByDocId: VectorStore["deleteByDocId"] = async (
  ...args
) => getStore().deleteByDocId(...args);
export const deleteUserVectors: VectorStore["deleteByUser"] = async (userId) =>
  getStore().deleteByUser(userId);
export const getVectorOwners: VectorStore["getOwners"] = async () =>
  getStore().getOwners();
