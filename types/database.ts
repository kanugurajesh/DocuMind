// MongoDB Document Schema
export interface Document {
  _id?: string;
  docId: string;
  filename: string;
  originalName: string;
  blobUrl: string;
  userId: string;
  uploadedAt: Date;
  fileSize: number;
  fileType: string;
  processingStatus: "pending" | "processing" | "completed" | "failed";
  errorMessage?: string;
  graphIncomplete?: boolean; // some entities could not be extracted
  updatedAt?: Date;
  runCheckedAt?: Date; // when its run was last seen to exist
  metadata?: {
    title?: string;
    author?: string;
    subject?: string;
    pageCount?: number;
    wordCount?: number;
  };
}

// Qdrant Vector Schema
export interface VectorChunk {
  id: string;
  vector: number[];
  payload: {
    docId: string;
    userId: string;
    chunkIndex: number;
    text: string;
    startPosition: number;
    endPosition: number;
    metadata?: Record<string, any>;
  };
}

// Neo4j Node Types
export interface DocumentNode {
  id: string;
  docId: string;
  userId: string;
  filename: string;
  type: "Document";
}

export interface ChunkNode {
  id: string;
  chunkId: string;
  docId: string;
  userId: string;
  text: string;
  chunkIndex: number;
  type: "Chunk";
}

export interface EntityNode {
  id: string;
  entityId: string;
  name: string;
  type: "Entity";
  category: "PERSON" | "ORGANIZATION" | "LOCATION" | "DATE" | "MONEY" | "OTHER";
  userId: string;
  confidence: number;
  mentions: number;
}

export interface TopicNode {
  id: string;
  topicId: string;
  name: string;
  type: "Topic";
  description: string;
  keywords: string[];
  userId: string;
  confidence: number;
}

// Neo4j Relationship Types
export interface Relationship {
  id: string;
  type:
    | "CONTAINS"
    | "MENTIONS"
    | "RELATED_TO"
    | "COOCCURS_WITH"
    | "SIMILAR_TO"
    | "SAME_AS"
    | "DOCUMENT_SIMILAR_TO"
    | "CATEGORIZES"
    | "PROFESSIONAL_SIMILARITY"
    | "INDUSTRY_SIMILARITY"
    | "GEOGRAPHIC_CONTAINMENT";
  startNodeId: string;
  endNodeId: string;
  properties?: {
    confidence?: number;
    weight?: number;
    context?: string;
    count?: number;
    similarity?: number;
    relevance?: number;
  };
}

// Graph Structure for Visualization
export interface GraphData {
  nodes: Array<DocumentNode | ChunkNode | EntityNode | TopicNode>;
  edges: Relationship[];
  documentCount?: number; // including those left out by the node limit
}

// Search Results
export interface SearchResult {
  chunkId: string;
  chunkIndex: number;
  docId: string;
  text: string;
  content?: string;
  documentTitle?: string;
  createdAt?: string;
  score: number;
  document: {
    filename: string;
    uploadedAt: Date;
  };
}

// Chat/Q&A Types
export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
  sources?: SearchResult[];
  searches?: string[];
  status?: "pending" | "error"; // unset once answered
  request?: { query: string; docIds?: string[] }; // what to send on retry
}

export interface ChatResponse {
  answer: string;
  sources: SearchResult[];
  confidence: number;
  searches?: string[]; // extra searches the agent ran, in order
}
