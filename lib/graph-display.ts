import type { GraphData } from "@/types";

export type GraphNode = GraphData["nodes"][number];
export type GraphEdge = GraphData["edges"][number];

// Each kind of node has its own highlighter
export const NODE_KINDS = {
  document: { label: "Document", color: "--color-card" },
  person: { label: "Person", color: "--color-marker-1" },
  organization: { label: "Organization", color: "--color-marker-2" },
  place: { label: "Place", color: "--color-marker-3" },
  topic: { label: "Topic", color: "--color-marker-4" },
  other: { label: "Other name", color: "--color-marker-5" },
  passage: { label: "Passage", color: "--color-input" },
} as const;

export type NodeKind = keyof typeof NODE_KINDS;

export function nodeKind(node: GraphNode): NodeKind {
  if (node.type === "Document") return "document";
  if (node.type === "Topic") return "topic";
  if (node.type === "Chunk") return "passage";
  if (node.category === "PERSON") return "person";
  if (node.category === "ORGANIZATION") return "organization";
  return node.category === "LOCATION" ? "place" : "other";
}

export function nodeName(node: GraphNode): string {
  if (node.type === "Document") return node.filename || "Document";
  if (node.type === "Chunk") return `Passage ${node.chunkIndex + 1}`;
  return node.name || node.type;
}

const RELATIONS: Record<string, string> = {
  CONTAINS: "contains",
  MENTIONS: "mentions",
  COOCCURS_WITH: "mentioned together",
  SIMILAR_TO: "similar",
  SAME_AS: "the same",
  DOCUMENT_SIMILAR_TO: "similar documents",
  CATEGORIZES: "topic of",
};

// Similarity links show their score, e.g. "similar documents, 74%"
export function edgeLabel(edge: GraphEdge): string {
  const name =
    RELATIONS[edge.type] ?? edge.type.replaceAll("_", " ").toLowerCase();
  const { similarity } = edge as { similarity?: number };
  return edge.type.endsWith("SIMILAR_TO") && similarity
    ? `${name}, ${Math.round(similarity * 100)}%`
    : name;
}

// Keeps the strongest few links between names that appear together. All of
// them would join nearly every name to every other.
export function withoutMesh(edges: GraphEdge[], perNode: number): GraphEdge[] {
  const count = new Map<string, number>();
  const confidence = (edge: GraphEdge) =>
    (edge as { confidence?: number }).confidence ?? 0;
  const together = edges
    .filter((edge) => edge.type === "COOCCURS_WITH")
    .sort((a, b) => confidence(b) - confidence(a))
    .filter(({ startNodeId, endNodeId }) => {
      const start = count.get(startNodeId) ?? 0;
      const end = count.get(endNodeId) ?? 0;
      if (start >= perNode || end >= perNode) return false;
      count.set(startNodeId, start + 1);
      count.set(endNodeId, end + 1);
      return true;
    });
  return [...edges.filter((e) => e.type !== "COOCCURS_WITH"), ...together];
}
