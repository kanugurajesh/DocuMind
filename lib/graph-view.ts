import type { GraphData, Relationship } from "@/types";

export interface GraphViewOptions {
  entityTypes?: string[];
  maxNodes?: number;
  includeChunks?: boolean;
}

// Every entity once, given each document's entities with the best first.
// Documents take turns, so that a long one can't crowd out a short one.
export function* takeTurns(queues: string[][]): Generator<string> {
  const taken = new Set<string>();
  for (let turn = 0; queues.some((queue) => turn < queue.length); turn++) {
    for (const queue of queues) {
      const entityId = queue[turn];
      if (!entityId || taken.has(entityId)) continue;
      taken.add(entityId);
      yield entityId;
    }
  }
}

// Pick the part of a user's graph to draw. Chunks are normally folded into
// direct document→entity links; doing that before the node limit matters,
// because otherwise the limit drops the chunks and leaves documents
// disconnected from everything they mention.
export function buildGraphView(
  graph: GraphData,
  { entityTypes, maxNodes = Infinity, includeChunks = false }: GraphViewOptions,
): GraphData {
  const documents = graph.nodes.filter((node) => node.type === "Document");
  const topics = graph.nodes.filter((node) => node.type === "Topic");
  const chunks = graph.nodes.filter((node) => node.type === "Chunk");
  const entities = graph.nodes.filter(
    (node) =>
      node.type === "Entity" &&
      (!entityTypes?.length || entityTypes.includes(node.category)),
  );

  // Counted by the database, since only some of the links are loaded
  const connections = (node: GraphData["nodes"][number]) =>
    (node as { connections?: number }).connections ?? 0;

  const docOfChunk = new Map<string, string>();
  for (const edge of graph.edges) {
    if (edge.type === "CONTAINS")
      docOfChunk.set(edge.endNodeId, edge.startNodeId);
  }

  const chunksOfEntity = new Map<string, string[]>();
  const docLinks = new Map<string, Relationship>();
  const entitiesOfDoc = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    if (edge.type !== "MENTIONS") continue;
    const { startNodeId: chunkId, endNodeId: entityId } = edge;
    const docId = docOfChunk.get(chunkId);
    if (!docId) continue;
    chunksOfEntity.set(entityId, [
      ...(chunksOfEntity.get(entityId) ?? []),
      chunkId,
    ]);
    const id = `${docId}--${entityId}`;
    docLinks.set(id, {
      id,
      type: "MENTIONS",
      startNodeId: docId,
      endNodeId: entityId,
    });
    entitiesOfDoc.set(
      docId,
      (entitiesOfDoc.get(docId) ?? new Set()).add(entityId),
    );
  }

  // At most half of the nodes are documents and topics, or a user with many
  // documents would see no entities. The first documents are the newest.
  const half = Math.ceil(maxNodes / 2);
  const kept = new Set(
    documents
      .slice(0, Math.max(half - topics.length, 1))
      .map((node) => node.id),
  );
  const keepTopics = (limit: number) => {
    for (const {
      startNodeId: topicId,
      endNodeId: docId,
      type,
    } of graph.edges) {
      if (kept.size >= limit) break;
      if (type === "CATEGORIZES" && kept.has(docId)) kept.add(topicId);
    }
  };
  keepTopics(half);

  // Most connected entities first
  const ranked = entities
    .sort((a, b) => connections(b) - connections(a))
    .map((node) => node.id);
  const queues = documents
    .filter((doc) => kept.has(doc.id))
    .map((doc) => ranked.filter((id) => entitiesOfDoc.get(doc.id)?.has(id)));
  for (const entityId of takeTurns(queues)) {
    // An entity is only worth drawing along with a chunk that links to it
    const needed = [entityId];
    if (includeChunks) {
      const linked = chunksOfEntity.get(entityId) ?? [];
      if (!linked.some((id) => kept.has(id))) needed.push(linked[0]);
    }
    if (kept.size + needed.length > maxNodes) continue;
    for (const id of needed) kept.add(id);
  }
  // Space the entities didn't need
  for (const doc of documents) {
    if (kept.size >= maxNodes) break;
    kept.add(doc.id);
  }
  keepTopics(maxNodes);
  if (includeChunks) {
    for (const chunk of chunks) {
      if (kept.size >= maxNodes) break;
      kept.add(chunk.id);
    }
  }

  const edges = includeChunks
    ? graph.edges
    : [
        ...graph.edges.filter(
          (edge) => edge.type !== "CONTAINS" && edge.type !== "MENTIONS",
        ),
        ...docLinks.values(),
      ];

  return {
    nodes: graph.nodes.filter((node) => kept.has(node.id)),
    edges: edges.filter(
      (edge) => kept.has(edge.startNodeId) && kept.has(edge.endNodeId),
    ),
    documentCount: documents.length,
  };
}
