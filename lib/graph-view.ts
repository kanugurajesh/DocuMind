import type { GraphData, Relationship } from "@/types";

export interface GraphViewOptions {
  entityTypes?: string[];
  maxNodes?: number;
  includeChunks?: boolean;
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

  const docOfChunk = new Map<string, string>();
  const degree = new Map<string, number>();
  for (const edge of graph.edges) {
    if (edge.type === "CONTAINS")
      docOfChunk.set(edge.endNodeId, edge.startNodeId);
    for (const id of [edge.startNodeId, edge.endNodeId]) {
      degree.set(id, (degree.get(id) ?? 0) + 1);
    }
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

  const kept = new Set(
    [...documents, ...topics].slice(0, maxNodes).map((node) => node.id),
  );

  // Most connected entities first, taking turns between documents so that a
  // long document can't crowd out a short one
  const ranked = entities
    .map((node) => node.id)
    .sort((a, b) => (degree.get(b) ?? 0) - (degree.get(a) ?? 0));
  const queues = documents.map((doc) =>
    ranked.filter((id) => entitiesOfDoc.get(doc.id)?.has(id)),
  );
  for (let turn = 0; queues.some((queue) => turn < queue.length); turn++) {
    for (const queue of queues) {
      const entityId = queue[turn];
      if (!entityId || kept.has(entityId)) continue;
      // An entity is only worth drawing along with a chunk that links to it
      const needed = [entityId];
      if (includeChunks) {
        const linked = chunksOfEntity.get(entityId) ?? [];
        if (!linked.some((id) => kept.has(id))) needed.push(linked[0]);
      }
      if (kept.size + needed.length > maxNodes) continue;
      for (const id of needed) kept.add(id);
    }
  }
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
  };
}
