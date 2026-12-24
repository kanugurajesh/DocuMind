import neo4j, { type Driver, type Integer, type Session } from "neo4j-driver";
import { type GraphViewOptions, takeTurns } from "../graph-view";

let driver: Driver | null = null;

export function getNeo4jDriver(): Driver {
  if (!driver) {
    const mode = process.env.NEO4J_MODE ?? "cloud";

    if (mode === "local") {
      driver = neo4j.driver(
        "bolt://localhost:7687",
        neo4j.auth.basic("neo4j", process.env.NEO4J_LOCAL_PASSWORD ?? "neo4j"),
        { encrypted: false },
      );
    } else {
      const uri = process.env.NEO4J_URI;
      const username = process.env.NEO4J_USERNAME;
      const password = process.env.NEO4J_PASSWORD;
      if (!uri || !username || !password) {
        throw new Error(
          "NEO4J_URI, NEO4J_USERNAME, and NEO4J_PASSWORD are required for cloud mode",
        );
      }
      driver = neo4j.driver(uri, neo4j.auth.basic(username, password));
    }
  }

  return driver;
}

export function getSession(): Session {
  const driver = getNeo4jDriver();
  return driver.session();
}

// Initialize Neo4j constraints and indexes
export async function initializeNeo4jConstraints() {
  const session = getSession();

  try {
    // Create constraints for unique identifiers
    const constraints = [
      "CREATE CONSTRAINT document_docid_userid IF NOT EXISTS FOR (d:Document) REQUIRE (d.docId, d.userId) IS UNIQUE",
      "CREATE CONSTRAINT chunk_chunkid_userid IF NOT EXISTS FOR (c:Chunk) REQUIRE (c.chunkId, c.userId) IS UNIQUE",
      "CREATE CONSTRAINT entity_entityid_userid IF NOT EXISTS FOR (e:Entity) REQUIRE (e.entityId, e.userId) IS UNIQUE",
    ];

    for (const constraint of constraints) {
      await session.run(constraint);
    }

    // Create indexes for performance
    const indexes = [
      "CREATE INDEX document_userid IF NOT EXISTS FOR (d:Document) ON (d.userId)",
      "CREATE INDEX chunk_userid IF NOT EXISTS FOR (c:Chunk) ON (c.userId)",
      "CREATE INDEX entity_userid IF NOT EXISTS FOR (e:Entity) ON (e.userId)",
      "CREATE INDEX entity_category IF NOT EXISTS FOR (e:Entity) ON (e.category)",
    ];

    for (const index of indexes) {
      await session.run(index);
    }

    console.log("Neo4j constraints and indexes initialized");
  } catch (error) {
    console.error("Error initializing Neo4j constraints:", error);
    throw error;
  } finally {
    await session.close();
  }
}

let constraintsReady: Promise<void> | null = null;

// Create constraints and indexes once per process; retried if it fails
export function ensureNeo4jConstraints(): Promise<void> {
  constraintsReady ??= initializeNeo4jConstraints().catch((error) => {
    constraintsReady = null;
    throw error;
  });
  return constraintsReady;
}

// Create document node
export async function createDocumentNode(
  docId: string,
  userId: string,
  filename: string,
) {
  const session = getSession();

  try {
    const result = await session.run(
      `
      MERGE (d:Document {docId: $docId, userId: $userId})
      SET d.filename = $filename, d.createdAt = datetime()
      RETURN d
      `,
      { docId, userId, filename },
    );

    return result.records[0]?.get("d");
  } catch (error) {
    console.error("Error creating document node:", error);
    throw error;
  } finally {
    await session.close();
  }
}

// Create chunk node and link to document
export async function createChunkNode(
  chunkId: string,
  docId: string,
  userId: string,
  text: string,
  chunkIndex: number,
) {
  const session = getSession();

  try {
    const result = await session.run(
      `
      MATCH (d:Document {docId: $docId, userId: $userId})
      CREATE (c:Chunk {chunkId: $chunkId, userId: $userId, text: $text, chunkIndex: $chunkIndex, createdAt: datetime()})
      CREATE (d)-[:CONTAINS]->(c)
      RETURN c
      `,
      { chunkId, docId, userId, text, chunkIndex },
    );

    return result.records[0]?.get("c");
  } catch (error) {
    console.error("Error creating chunk node:", error);
    throw error;
  } finally {
    await session.close();
  }
}

// Create many chunk nodes for one document in a single round trip
export async function createChunkNodes(
  docId: string,
  userId: string,
  chunks: Array<{ chunkId: string; text: string; chunkIndex: number }>,
) {
  if (chunks.length === 0) return;

  const session = getSession();

  try {
    await session.run(
      `
      MATCH (d:Document {docId: $docId, userId: $userId})
      UNWIND $chunks AS chunk
      CREATE (c:Chunk {chunkId: chunk.chunkId, userId: $userId, text: chunk.text, chunkIndex: chunk.chunkIndex, createdAt: datetime()})
      CREATE (d)-[:CONTAINS]->(c)
      `,
      { docId, userId, chunks },
    );
  } catch (error) {
    console.error("Error creating chunk nodes:", error);
    throw error;
  } finally {
    await session.close();
  }
}

// Get the text of a document's chunks from one index to another, both included
export async function getDocumentChunkTexts(
  docId: string,
  userId: string,
  first: number,
  last: number,
): Promise<Array<{ id: string; text: string }>> {
  const session = getSession();

  try {
    const result = await session.run(
      `
      MATCH (:Document {docId: $docId, userId: $userId})-[:CONTAINS]->(c:Chunk {userId: $userId})
      WHERE c.chunkIndex >= $first AND c.chunkIndex <= $last
      RETURN c.chunkId AS id, c.text AS text
      ORDER BY c.chunkIndex
      `,
      { docId, userId, first, last },
    );

    return result.records.map((record) => ({
      id: record.get("id"),
      text: record.get("text"),
    }));
  } finally {
    await session.close();
  }
}

// Get the entities a document mentions
export async function getDocumentEntities(docId: string, userId: string) {
  const session = getSession();

  try {
    const result = await session.run(
      `
      MATCH (:Document {docId: $docId, userId: $userId})-[:CONTAINS]->(:Chunk {userId: $userId})-[:MENTIONS]->(e:Entity {userId: $userId})
      RETURN DISTINCT e.entityId AS id, e.name AS name, e.category AS category, e.confidence AS confidence
      `,
      { docId, userId },
    );

    return result.records.map((record) => ({
      id: record.get("id"),
      name: record.get("name"),
      category: record.get("category"),
      confidence: record.get("confidence"),
    }));
  } finally {
    await session.close();
  }
}

// Create an entity, or reuse the one with the same id, and link it to chunks.
// Entities are shared, so parallel writes can deadlock; executeWrite retries.
export async function createEntityNode(
  entityId: string,
  chunkIds: string[],
  userId: string,
  name: string,
  category: string,
  confidence: number,
) {
  const session = getSession();

  try {
    const result = await session.executeWrite((tx) =>
      tx.run(
        `
      MERGE (e:Entity {entityId: $entityId, userId: $userId})
      ON CREATE SET e.name = $name, e.category = $category, e.confidence = $confidence
      ON MATCH SET e.category = CASE WHEN e.category = 'OTHER' THEN $category ELSE e.category END,
                   e.confidence = CASE WHEN $confidence > e.confidence THEN $confidence ELSE e.confidence END
      SET e.updatedAt = datetime()
      WITH e
      MATCH (c:Chunk {userId: $userId})
      WHERE c.chunkId IN $chunkIds
      MERGE (c)-[:MENTIONS]->(e)
      RETURN DISTINCT e
      `,
        { entityId, chunkIds, userId, name, category, confidence },
      ),
    );

    return result.records[0]?.get("e");
  } catch (error) {
    console.error("Error creating entity node:", error);
    throw error;
  } finally {
    await session.close();
  }
}

// Get the part of a user's graph that buildGraphView can choose from. A large
// graph has far more entities and chunks than can be drawn, so they are ranked
// in the database and only the best are loaded.
export async function getUserGraphData(
  userId: string,
  docIds: string[] | undefined,
  { entityTypes, maxNodes, includeChunks }: Required<GraphViewOptions>,
) {
  const session = getSession();

  // Fetched as a handful of flat queries rather than one big chain of
  // OPTIONAL MATCHes: the chained form produced a row per
  // document×chunk×entity×topic combination and re-ran every relationship
  // comprehension on each row, which made this endpoint take tens of seconds.
  // Relationships are matched directed so each one is returned exactly once.
  const nodes = new Map<string, any>();
  const edges = new Map<string, any>();

  const addNode = (type: string, idKey: string, properties: any) => {
    const id = properties[idKey];
    nodes.set(id, { id, type, ...properties });
  };
  const addEdge = (edge: {
    type: string;
    startNodeId: string;
    endNodeId: string;
    [key: string]: unknown;
  }) => {
    edges.set(`${edge.type}:${edge.startNodeId}:${edge.endNodeId}`, edge);
  };

  try {
    const documentResult = await session.run(
      `
      MATCH (d:Document {userId: $userId})
      WHERE $docIds IS NULL OR d.docId IN $docIds
      RETURN d
      ORDER BY d.createdAt DESC, d.docId
      `,
      { userId, docIds: docIds && docIds.length > 0 ? docIds : null },
    );

    for (const record of documentResult.records) {
      addNode("Document", "docId", record.get("d").properties);
    }

    const selectedDocIds = Array.from(nodes.keys());
    if (selectedDocIds.length === 0) {
      return { nodes: [], edges: [] };
    }

    // Each document's most connected entities. No more than maxNodes of them
    // can be drawn, whichever documents they come from.
    const rankedResult = await session.run(
      `
      MATCH (d:Document {userId: $userId})-[:CONTAINS]->(c:Chunk {userId: $userId})-[:MENTIONS]->(e:Entity {userId: $userId})
      WHERE d.docId IN $docIds AND ($entityTypes IS NULL OR e.category IN $entityTypes)
      WITH e, collect(DISTINCT d.docId) AS docIds, count(c) AS mentions
      WITH e.entityId AS entityId, docIds, mentions + COUNT { (e)--(:Entity) } AS connections
      ORDER BY connections DESC, entityId
      UNWIND docIds AS docId
      RETURN docId, collect([entityId, connections])[..$maxNodes] AS entities
      `,
      {
        userId,
        docIds: selectedDocIds,
        entityTypes: entityTypes.length > 0 ? entityTypes : null,
        maxNodes: neo4j.int(maxNodes),
      },
    );
    const rankedByDoc = new Map<string, string[]>();
    const connections = new Map<string, number>();
    for (const record of rankedResult.records) {
      const entities: Array<[string, Integer]> = record.get("entities");
      rankedByDoc.set(
        record.get("docId"),
        entities.map(([entityId]) => entityId),
      );
      for (const [entityId, count] of entities) {
        connections.set(entityId, count.toNumber());
      }
    }
    const entityIds = new Set<string>();
    for (const id of takeTurns(
      selectedDocIds.map((docId) => rankedByDoc.get(docId) ?? []),
    )) {
      if (entityIds.size >= maxNodes) break;
      entityIds.add(id);
    }

    // One chunk stands for all of a document's mentions of an entity
    const mentionResult = await session.run(
      `
      UNWIND $entityIds AS entityId
      MATCH (e:Entity {entityId: entityId, userId: $userId})
      MATCH (d:Document {userId: $userId})-[:CONTAINS]->(c:Chunk {userId: $userId})-[:MENTIONS]->(e)
      WHERE d.docId IN $docIds
      WITH e, d.docId AS docId, min([c.chunkIndex, c.chunkId])[1] AS chunkId
      RETURN e, collect([docId, chunkId]) AS mentions
      `,
      { userId, docIds: selectedDocIds, entityIds: Array.from(entityIds) },
    );

    const chunkIds = new Set<string>();
    for (const record of mentionResult.records) {
      const entity = record.get("e").properties;
      addNode("Entity", "entityId", {
        ...entity,
        connections: connections.get(entity.entityId),
      });
      for (const [docId, chunkId] of record.get("mentions")) {
        chunkIds.add(chunkId);
        addEdge({ type: "CONTAINS", startNodeId: docId, endNodeId: chunkId });
        addEdge({
          type: "MENTIONS",
          startNodeId: chunkId,
          endNodeId: entity.entityId,
        });
      }
    }

    if (includeChunks) {
      // Those chunks, and others to fill the space that is left
      const chunkResult = await session.run(
        `
        MATCH (d:Document {userId: $userId})-[:CONTAINS]->(c:Chunk {userId: $userId})
        WHERE d.docId IN $docIds
        WITH d, c, c.chunkId IN $chunkIds AS needed
        ORDER BY needed DESC, d.docId, c.chunkIndex
        LIMIT $limit
        OPTIONAL MATCH (c)-[:MENTIONS]->(e:Entity {userId: $userId})
        WHERE e.entityId IN $entityIds
        RETURN d.docId AS docId, c, collect(e.entityId) AS entityIds
        `,
        {
          userId,
          docIds: selectedDocIds,
          chunkIds: Array.from(chunkIds),
          entityIds: Array.from(entityIds),
          limit: neo4j.int(chunkIds.size + maxNodes),
        },
      );
      for (const record of chunkResult.records) {
        const chunk = record.get("c").properties;
        addNode("Chunk", "chunkId", chunk);
        addEdge({
          type: "CONTAINS",
          startNodeId: record.get("docId"),
          endNodeId: chunk.chunkId,
        });
        for (const entityId of record.get("entityIds")) {
          addEdge({
            type: "MENTIONS",
            startNodeId: chunk.chunkId,
            endNodeId: entityId,
          });
        }
      }
    }

    if (entityIds.size > 0) {
      // WORKS_AT and LOCATED_IN are left out: they are guessed from
      // co-occurrence alone, so showing them would state unverified facts
      const entityRelResult = await session.run(
        `
        MATCH (e1:Entity {userId: $userId})-[r:COOCCURS_WITH|SIMILAR_TO|SAME_AS|PROFESSIONAL_SIMILARITY|INDUSTRY_SIMILARITY|GEOGRAPHIC_CONTAINMENT]->(e2:Entity {userId: $userId})
        WHERE e1.entityId IN $entityIds AND e2.entityId IN $entityIds
          AND (
            (type(r) = 'COOCCURS_WITH' AND r.confidence > 0.3)
            OR (type(r) = 'SIMILAR_TO' AND r.similarity > 0.5)
            OR NOT type(r) IN ['COOCCURS_WITH', 'SIMILAR_TO']
          )
        RETURN e1.entityId AS startNodeId, e2.entityId AS endNodeId, type(r) AS type,
               r.confidence AS confidence, r.count AS count, r.similarity AS similarity
        `,
        { userId, entityIds: Array.from(entityIds) },
      );

      for (const record of entityRelResult.records) {
        const type = record.get("type");
        const base = {
          type,
          startNodeId: record.get("startNodeId"),
          endNodeId: record.get("endNodeId"),
        };
        if (type === "COOCCURS_WITH") {
          addEdge({
            ...base,
            confidence: record.get("confidence"),
            count: record.get("count"),
          });
        } else if (type === "SAME_AS") {
          addEdge({ ...base, confidence: record.get("confidence") });
        } else {
          addEdge({ ...base, similarity: record.get("similarity") });
        }
      }
    }

    const docSimilarityResult = await session.run(
      `
      MATCH (d1:Document {userId: $userId})-[r:SIMILAR_TO]->(d2:Document {userId: $userId})
      WHERE d1.docId IN $docIds AND d2.docId IN $docIds
      RETURN d1.docId AS startNodeId, d2.docId AS endNodeId, r.similarity AS similarity
      `,
      { userId, docIds: selectedDocIds },
    );

    for (const record of docSimilarityResult.records) {
      addEdge({
        type: "DOCUMENT_SIMILAR_TO",
        startNodeId: record.get("startNodeId"),
        endNodeId: record.get("endNodeId"),
        similarity: record.get("similarity"),
      });
    }

    const topicResult = await session.run(
      `
      MATCH (t:Topic {userId: $userId})-[r:CATEGORIZES]->(d:Document {userId: $userId})
      WHERE d.docId IN $docIds
      RETURN t, d.docId AS docId, r.relevance AS relevance
      `,
      { userId, docIds: selectedDocIds },
    );

    for (const record of topicResult.records) {
      const topic = record.get("t").properties;
      addNode("Topic", "topicId", topic);
      addEdge({
        type: "CATEGORIZES",
        startNodeId: topic.topicId,
        endNodeId: record.get("docId"),
        relevance: record.get("relevance"),
      });
    }

    return {
      nodes: Array.from(nodes.values()),
      edges: Array.from(edges.values()),
    };
  } catch (error) {
    console.error("Error getting user graph data:", error);
    throw error;
  } finally {
    await session.close();
  }
}

// Delete document and all related nodes
export async function deleteDocumentGraph(docId: string, userId: string) {
  const session = getSession();

  try {
    await session.run(
      `
      MATCH (d:Document {docId: $docId, userId: $userId})
      DETACH DELETE d
      `,
      { docId, userId },
    );

    // Clean up orphaned chunks, entities and topics
    await session.run(
      `
      MATCH (c:Chunk {userId: $userId})
      WHERE NOT ()-[:CONTAINS]->(c)
      DETACH DELETE c
      `,
      { userId },
    );

    await session.run(
      `
      MATCH (e:Entity {userId: $userId})
      WHERE NOT ()-[:MENTIONS]->(e)
      DETACH DELETE e
      `,
      { userId },
    );

    await session.run(
      `
      MATCH (t:Topic {userId: $userId})
      WHERE NOT (t)-[:CATEGORIZES]->()
      DETACH DELETE t
      `,
      { userId },
    );
  } catch (error) {
    console.error("Error deleting document graph:", error);
    throw error;
  } finally {
    await session.close();
  }
}

// Delete everything in a user's graph
export async function deleteUserGraph(userId: string) {
  const session = getSession();

  try {
    for (const label of ["Document", "Chunk", "Entity", "Topic"]) {
      let deleted: number;
      do {
        // In batches, so a large graph doesn't exceed the memory limit of one
        // transaction
        const result = await session.run(
          `
          MATCH (n:${label} {userId: $userId})
          WITH n LIMIT 5000
          DETACH DELETE n
          `,
          { userId },
        );
        deleted = result.summary.counters.updates().nodesDeleted;
      } while (deleted > 0);
    }
  } catch (error) {
    console.error("Error deleting user graph:", error);
    throw error;
  } finally {
    await session.close();
  }
}

// Create entity co-occurrence relationship
export async function createEntityCooccurrenceRelationship(
  sourceEntityId: string,
  targetEntityId: string,
  userId: string,
  confidence: number,
  cooccurrenceCount: number = 1,
  context?: string,
) {
  const session = getSession();

  try {
    const result = await session.executeWrite((tx) =>
      tx.run(
        `
      MATCH (e1:Entity {entityId: $sourceEntityId, userId: $userId})
      MATCH (e2:Entity {entityId: $targetEntityId, userId: $userId})
      WHERE e1 <> e2
      MERGE (e1)-[r:COOCCURS_WITH]-(e2)
      SET r.confidence = $confidence,
          r.count = COALESCE(r.count, 0) + $cooccurrenceCount,
          r.context = $context,
          r.updatedAt = datetime()
      RETURN r
      `,
        {
          sourceEntityId,
          targetEntityId,
          userId,
          confidence,
          cooccurrenceCount,
          context,
        },
      ),
    );

    return result.records[0]?.get("r");
  } catch (error) {
    console.error("Error creating entity co-occurrence relationship:", error);
    throw error;
  } finally {
    await session.close();
  }
}

// Save a relationship the text states, e.g. (Ada)-[RELATED_TO {relation:
// "WORKS_AT"}]->(Acme). The wording is a property because the model picks it.
export async function createEntityRelationship(
  relationship: {
    sourceEntityId: string;
    targetEntityId: string;
    relationType: string;
    confidence: number;
    context?: string;
  },
  userId: string,
) {
  const session = getSession();

  try {
    await session.executeWrite((tx) =>
      tx.run(
        `
        MATCH (e1:Entity {entityId: $sourceEntityId, userId: $userId})
        MATCH (e2:Entity {entityId: $targetEntityId, userId: $userId})
        MERGE (e1)-[r:RELATED_TO {relation: $relationType}]->(e2)
        SET r.confidence = $confidence, r.context = $context, r.updatedAt = datetime()
        `,
        { ...relationship, context: relationship.context ?? null, userId },
      ),
    );
  } finally {
    await session.close();
  }
}

// Create semantic similarity relationship between entities
export async function createEntitySimilarityRelationship(
  sourceEntityId: string,
  targetEntityId: string,
  userId: string,
  similarityScore: number,
  relationshipType: string = "SIMILAR_TO",
) {
  const session = getSession();

  try {
    const result = await session.run(
      `
      MATCH (e1:Entity {entityId: $sourceEntityId, userId: $userId})
      MATCH (e2:Entity {entityId: $targetEntityId, userId: $userId})
      WHERE e1 <> e2
      MERGE (e1)-[r:${relationshipType}]-(e2)
      SET r.similarity = $similarityScore,
          r.updatedAt = datetime()
      RETURN r
      `,
      { sourceEntityId, targetEntityId, userId, similarityScore },
    );

    return result.records[0]?.get("r");
  } catch (error) {
    console.error("Error creating entity similarity relationship:", error);
    throw error;
  } finally {
    await session.close();
  }
}

// Create cross-document entity resolution relationship
export async function createEntityResolutionRelationship(
  primaryEntityId: string,
  duplicateEntityId: string,
  userId: string,
  confidence: number,
) {
  const session = getSession();

  try {
    const result = await session.run(
      `
      MATCH (e1:Entity {entityId: $primaryEntityId, userId: $userId})
      MATCH (e2:Entity {entityId: $duplicateEntityId, userId: $userId})
      WHERE e1 <> e2
      MERGE (e2)-[r:SAME_AS]->(e1)
      SET r.confidence = $confidence,
          r.createdAt = datetime()
      RETURN r
      `,
      { primaryEntityId, duplicateEntityId, userId, confidence },
    );

    return result.records[0]?.get("r");
  } catch (error) {
    console.error("Error creating entity resolution relationship:", error);
    throw error;
  } finally {
    await session.close();
  }
}

// Get all user's entities for cross-document resolution
export async function getUserEntities(userId: string, category?: string) {
  const session = getSession();

  try {
    let query = `
      MATCH (e:Entity {userId: $userId})
    `;

    const params: any = { userId };

    if (category) {
      query += ` WHERE e.category = $category`;
      params.category = category;
    }

    query += `
      RETURN e.entityId as id, e.name as name, e.category as category, e.confidence as confidence
      ORDER BY e.name
    `;

    const result = await session.run(query, params);

    return result.records.map((record) => ({
      id: record.get("id"),
      name: record.get("name"),
      category: record.get("category"),
      confidence: record.get("confidence"),
    }));
  } catch (error) {
    console.error("Error getting user entities:", error);
    throw error;
  } finally {
    await session.close();
  }
}

// Create document similarity relationship
export async function createDocumentSimilarityRelationship(
  sourceDocId: string,
  targetDocId: string,
  userId: string,
  similarityScore: number,
  relationshipType: string = "SIMILAR_TO",
) {
  const session = getSession();

  try {
    const result = await session.run(
      `
      MATCH (d1:Document {docId: $sourceDocId, userId: $userId})
      MATCH (d2:Document {docId: $targetDocId, userId: $userId})
      WHERE d1 <> d2
      MERGE (d1)-[r:${relationshipType}]-(d2)
      SET r.similarity = $similarityScore,
          r.updatedAt = datetime()
      RETURN r
      `,
      { sourceDocId, targetDocId, userId, similarityScore },
    );

    return result.records[0]?.get("r");
  } catch (error) {
    console.error("Error creating document similarity relationship:", error);
    throw error;
  } finally {
    await session.close();
  }
}

// Get all user's documents for similarity analysis
export async function getUserDocuments(userId: string) {
  const session = getSession();

  try {
    const result = await session.run(
      `
      MATCH (d:Document {userId: $userId})
      RETURN d.docId as docId, d.filename as filename
      ORDER BY d.filename
      `,
      { userId },
    );

    return result.records.map((record) => ({
      docId: record.get("docId"),
      filename: record.get("filename"),
    }));
  } catch (error) {
    console.error("Error getting user documents:", error);
    throw error;
  } finally {
    await session.close();
  }
}

// Create topic node. Does nothing for a user with no documents left, so that
// topic modeling can't add topics back while an account is being deleted.
export async function createTopicNode(
  topicId: string,
  userId: string,
  name: string,
  description: string,
  keywords: string[],
  confidence: number,
) {
  const session = getSession();

  try {
    const result = await session.run(
      `
      MATCH (d:Document {userId: $userId})
      WITH d LIMIT 1
      MERGE (t:Topic {topicId: $topicId, userId: $userId})
      SET t.name = $name,
          t.description = $description,
          t.keywords = $keywords,
          t.confidence = $confidence,
          t.createdAt = datetime()
      RETURN t
      `,
      { topicId, userId, name, description, keywords, confidence },
    );

    return result.records[0]?.get("t");
  } catch (error) {
    console.error("Error creating topic node:", error);
    throw error;
  } finally {
    await session.close();
  }
}

// Create topic-document relationship
export async function createTopicDocumentRelationship(
  topicId: string,
  docId: string,
  userId: string,
  relevance: number,
) {
  const session = getSession();

  try {
    const result = await session.run(
      `
      MATCH (t:Topic {topicId: $topicId, userId: $userId})
      MATCH (d:Document {docId: $docId, userId: $userId})
      MERGE (t)-[r:CATEGORIZES]->(d)
      SET r.relevance = $relevance,
          r.updatedAt = datetime()
      RETURN r
      `,
      { topicId, docId, userId, relevance },
    );

    return result.records[0]?.get("r");
  } catch (error) {
    console.error("Error creating topic-document relationship:", error);
    throw error;
  } finally {
    await session.close();
  }
}

// Delete all of a user's topics
export async function deleteUserTopics(userId: string) {
  const session = getSession();

  try {
    await session.run("MATCH (t:Topic {userId: $userId}) DETACH DELETE t", {
      userId,
    });
  } finally {
    await session.close();
  }
}

// Get entities that co-occur with a specific entity
export async function getEntityCooccurrences(
  entityId: string,
  userId: string,
  limit: number = 10,
) {
  const session = getSession();

  try {
    const result = await session.run(
      `
      MATCH (e:Entity {entityId: $entityId, userId: $userId})-[r:COOCCURS_WITH]-(related:Entity {userId: $userId})
      RETURN related, r.confidence as confidence, r.count as count
      ORDER BY r.count DESC, r.confidence DESC
      LIMIT $limit
      `,
      // The driver sends plain JS numbers as floats, which LIMIT rejects
      { entityId, userId, limit: neo4j.int(limit) },
    );

    return result.records.map((record) => ({
      entity: record.get("related").properties,
      confidence: record.get("confidence"),
      count: record.get("count"),
    }));
  } catch (error) {
    console.error("Error getting entity co-occurrences:", error);
    throw error;
  } finally {
    await session.close();
  }
}

// Close driver connection
export async function closeNeo4jConnection() {
  if (driver) {
    await driver.close();
    driver = null;
  }
}

export default {
  getNeo4jDriver,
  getSession,
  initializeNeo4jConstraints,
  createDocumentNode,
  createChunkNode,
  createEntityNode,
  createEntityRelationship,
  createEntityCooccurrenceRelationship,
  createEntitySimilarityRelationship,
  createEntityResolutionRelationship,
  createDocumentSimilarityRelationship,
  createTopicNode,
  createTopicDocumentRelationship,
  deleteUserTopics,
  getUserEntities,
  getUserDocuments,
  getEntityCooccurrences,
  getUserGraphData,
  deleteDocumentGraph,
  closeNeo4jConnection,
};
