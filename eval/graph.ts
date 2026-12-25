// The knowledge graph the app would build in Neo4j, held in memory. Uses the
// app's own extraction prompt, chunk grouping and entity ids.

import type { EntityFacts } from "../lib/ai/agent";
import { getChatModel } from "../lib/ai/client";
import {
  type EntityExtractionResult,
  entityIdFor,
  requestEntities,
} from "../lib/ai/entities";
import { containsName } from "../lib/ai/entity-links";
import { groupChunks } from "../lib/ai/processing";
import {
  Cache,
  type IndexedChunk,
  mapConcurrent,
  waitOutRateLimit,
} from "./harness";

interface GraphEntity {
  name: string;
  chunks: Set<IndexedChunk>;
  relationships: { text: string; chunk: IndexedChunk }[];
  neighbours: Map<string, number>;
}

export interface EvalGraph {
  entities: Map<string, GraphEntity>;
  calls: number;
  failures: number;
  relationships: number;
}

export async function buildGraph(
  index: IndexedChunk[],
  fresh: boolean,
): Promise<EvalGraph> {
  const cache = new Cache<
    Pick<EntityExtractionResult, "entities" | "relationships">
  >(`entities-${getChatModel()}`, fresh);
  const byDocument = new Map<string, IndexedChunk[]>();
  for (const chunk of index) {
    byDocument.set(chunk.docId, [
      ...(byDocument.get(chunk.docId) ?? []),
      chunk,
    ]);
  }
  const groups = [...byDocument.values()]
    .flatMap((chunks) => groupChunks(chunks))
    .filter((group) => group.map((c) => c.text).join(" ").length >= 50);

  const graph: EvalGraph = {
    entities: new Map(),
    calls: groups.length,
    failures: 0,
    relationships: 0,
  };
  const results = await mapConcurrent(groups, 8, async (group) => {
    const text = group.map((chunk) => chunk.text).join(" ");
    const key = Cache.key(text);
    const cached = cache.get(key);
    if (cached) return cached;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const result = await waitOutRateLimit(() => requestEntities(text));
        cache.set(key, result);
        return result;
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error; // cut-off JSON
      }
    }
    graph.failures += 1; // the app also carries on without these entities
    return { entities: [], relationships: [] };
  });

  groups.forEach((group, i) => {
    const { entities, relationships } = results[i];
    const chunksNaming = (name: string) => {
      const naming = group.filter((chunk) =>
        chunk.text.toLowerCase().includes(name.toLowerCase()),
      );
      return naming.length > 0 ? naming : [group[0]];
    };
    for (const { id, name } of entities) {
      const entity = graph.entities.get(id) ?? {
        name,
        chunks: new Set(),
        relationships: [],
        neighbours: new Map(),
      };
      graph.entities.set(id, entity);
      for (const chunk of chunksNaming(name)) entity.chunks.add(chunk);
      for (const other of entities) {
        if (other.id === id) continue;
        entity.neighbours.set(
          other.id,
          (entity.neighbours.get(other.id) ?? 0) + 1,
        );
      }
    }
    for (const relation of relationships) {
      const source = graph.entities.get(relation.sourceEntityId);
      const target = graph.entities.get(relation.targetEntityId);
      if (!source || !target) continue;
      graph.relationships += 1;
      const text = `${source.name} ${relation.relationType} ${target.name}${relation.context ? ` (${relation.context})` : ""}`;
      for (const end of [source, target]) {
        end.relationships.push({ text, chunk: chunksNaming(end.name)[0] });
      }
    }
  });
  return graph;
}

// `rank` orders an entity's passages by relevance to the user's question, so
// a name that appears everywhere still returns useful passages
export function lookupEntity(
  graph: EvalGraph,
  name: string,
  rank: (chunks: IndexedChunk[]) => IndexedChunk[],
): EntityFacts | null {
  const entity =
    graph.entities.get(entityIdFor(name)) ??
    [...graph.entities.values()]
      .filter((candidate) => containsName(candidate.name, name))
      .sort((a, b) => b.chunks.size - a.chunks.size)[0];
  if (!entity) return null;
  return {
    name: entity.name,
    relationships: [
      ...new Set(entity.relationships.map(({ text }) => text)),
    ].slice(0, 15),
    relatedNames: [...entity.neighbours.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([id]) => graph.entities.get(id)?.name ?? "")
      .filter(Boolean),
    passages: rank([...entity.chunks])
      .slice(0, 5)
      .map(({ filename, text }) => ({ filename, text })),
  };
}
