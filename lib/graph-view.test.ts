import assert from "node:assert/strict";
import { test } from "node:test";
import type { GraphData } from "@/types";
import { buildGraphView } from "./graph-view";

// Document "big" has 6 entities and "small" has 2; both mention "shared"
function sampleGraph(): GraphData {
  const nodes: any[] = [];
  const edges: any[] = [];
  const mention = (chunk: string, entity: string, category = "OTHER") => {
    if (!nodes.some((n) => n.id === entity))
      nodes.push({ id: entity, type: "Entity", name: entity, category });
    edges.push({ type: "MENTIONS", startNodeId: chunk, endNodeId: entity });
  };
  for (const doc of ["big", "small"]) {
    nodes.push({ id: doc, type: "Document", filename: doc });
    for (const n of [1, 2]) {
      nodes.push({ id: `${doc}-c${n}`, type: "Chunk", chunkIndex: n });
      edges.push({
        type: "CONTAINS",
        startNodeId: doc,
        endNodeId: `${doc}-c${n}`,
      });
    }
  }
  for (const n of [1, 2, 3, 4, 5]) mention("big-c1", `b${n}`);
  mention("big-c1", "shared", "PERSON");
  mention("big-c2", "shared", "PERSON");
  mention("small-c1", "s1");
  mention("small-c2", "shared", "PERSON");
  for (const node of nodes) {
    node.connections = edges.filter((e) => e.endNodeId === node.id).length;
  }
  return { nodes, edges };
}
const ids = (graph: GraphData) => graph.nodes.map((n) => n.id);

test("documents stay linked to entities when the limit applies", () => {
  const view = buildGraphView(sampleGraph(), { maxNodes: 5 });
  assert.equal(view.nodes.length, 5);
  assert.ok(!view.nodes.some((n) => n.type === "Chunk"));
  for (const node of view.nodes) {
    assert.ok(
      view.edges.some((e) => [e.startNodeId, e.endNodeId].includes(node.id)),
      `${node.id} is disconnected`,
    );
  }
});

test("the best connected entity is kept and joins both documents", () => {
  const view = buildGraphView(sampleGraph(), { maxNodes: 3 });
  assert.deepEqual(ids(view).sort(), ["big", "shared", "small"]);
  assert.equal(view.edges.length, 2); // one per document, not per chunk
});

test("a long document does not crowd out a short one", () => {
  assert.ok(ids(buildGraphView(sampleGraph(), { maxNodes: 5 })).includes("s1"));
});

test("with chunks shown, every kept entity has a kept chunk", () => {
  const view = buildGraphView(sampleGraph(), {
    maxNodes: 6,
    includeChunks: true,
  });
  assert.ok(view.nodes.length <= 6);
  for (const node of view.nodes.filter((n) => n.type === "Entity")) {
    assert.ok(
      view.edges.some((e) => e.type === "MENTIONS" && e.endNodeId === node.id),
    );
  }
});

// Newest first, as they are loaded. Each document mentions two entities.
function manyDocuments(count: number, topics: string[] = []): GraphData {
  const nodes: any[] = topics.map((id) => ({ id, type: "Topic", name: id }));
  const edges: any[] = [];
  for (let n = 0; n < count; n++) {
    const [doc, chunk] = [`d${n}`, `c${n}`];
    nodes.push({ id: doc, type: "Document" }, { id: chunk, type: "Chunk" });
    edges.push({ type: "CONTAINS", startNodeId: doc, endNodeId: chunk });
    for (const id of [`e${n}-1`, `e${n}-2`]) {
      nodes.push({ id, type: "Entity", category: "OTHER", connections: 1 });
      edges.push({ type: "MENTIONS", startNodeId: chunk, endNodeId: id });
    }
    for (const topic of topics) {
      edges.push({ type: "CATEGORIZES", startNodeId: topic, endNodeId: doc });
    }
  }
  return { nodes, edges };
}
const countTypes = ({ nodes }: GraphData) => ({
  documents: nodes.filter((n) => n.type === "Document").length,
  topics: nodes.filter((n) => n.type === "Topic").length,
  entities: nodes.filter((n) => n.type === "Entity").length,
});

test("many documents leave room for entities", () => {
  const view = buildGraphView(manyDocuments(50), { maxNodes: 50 });
  assert.deepEqual(countTypes(view), {
    documents: 25,
    topics: 0,
    entities: 25,
  });
  assert.equal(view.documentCount, 50);
  assert.ok(ids(view).includes("d0") && !ids(view).includes("d49"), "newest");
});

test("many documents leave room for topics too", () => {
  const view = buildGraphView(manyDocuments(50, ["t1", "t2"]), {
    maxNodes: 50,
  });
  assert.deepEqual(countTypes(view), {
    documents: 23,
    topics: 2,
    entities: 25,
  });
});

test("documents fill the space that entities don't need", () => {
  const graph = manyDocuments(50, ["t1"]);
  const view = buildGraphView(graph, { maxNodes: 50, entityTypes: ["DATE"] });
  assert.deepEqual(countTypes(view), { documents: 49, topics: 1, entities: 0 });
});

test("entity type filter keeps documents and matching entities", () => {
  const view = buildGraphView(sampleGraph(), { entityTypes: ["PERSON"] });
  assert.deepEqual(ids(view).sort(), ["big", "shared", "small"]);
});
