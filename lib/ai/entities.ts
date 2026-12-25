import { createHash } from "node:crypto";
import {
  createEntityCooccurrenceRelationship,
  createEntityLinks,
  createEntityNode,
  createEntityRelationship,
  getUserEntities,
} from "../db/neo4j";
import { logError, logInfo } from "../log";
import { chatOptions, getChatModel } from "./client";
import { completeChat } from "./complete";
import { findClusterLinks, findResolutionLinks } from "./entity-links";

export interface ExtractedEntity {
  id: string;
  name: string;
  category: "PERSON" | "ORGANIZATION" | "LOCATION" | "DATE" | "MONEY" | "OTHER";
  confidence: number;
  context?: string;
}

export interface EntityExtractionResult {
  entities: ExtractedEntity[];
  relationships: EntityRelationship[];
}

export interface EntityRelationship {
  sourceEntityId: string;
  targetEntityId: string;
  relationType: string;
  confidence: number;
  context?: string;
}

// The same name always gets the same id, so an entity mentioned in several
// chunks or documents is one node in the user's graph instead of many copies
export function entityIdFor(name: string): string {
  const key = name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, " ") // keeps C, C++ and C# apart
    .trim();
  return `entity_${createHash("sha256")
    .update(key || name)
    .digest("hex")
    .slice(0, 24)}`;
}

// Extract entities from text using the chat model, throwing on failure
export async function requestEntities(
  text: string,
): Promise<EntityExtractionResult> {
  const prompt = `
You are an expert entity extraction system. Analyze the following text and extract named entities and their relationships.

Text: "${text}"

Please extract entities and return them in the following JSON format:
{
  "entities": [
    {
      "name": "entity name",
      "category": "PERSON|ORGANIZATION|LOCATION|DATE|MONEY|OTHER",
      "confidence": 0.0-1.0,
      "context": "surrounding context where entity appears"
    }
  ],
  "relationships": [
    {
      "source": "source entity name",
      "target": "target entity name",
      "relationType": "relationship type (e.g., WORKS_AT, LOCATED_IN, RELATED_TO)",
      "confidence": 0.0-1.0,
      "context": "context describing the relationship"
    }
  ]
}

Guidelines:
- Only extract clearly identifiable entities
- Be conservative with confidence scores
- Focus on meaningful relationships
- Use standardized category names
- Provide brief context for each entity/relationship
- Limit to most significant entities (max 10 per text chunk)

Return only valid JSON, no additional text.
    `;

  const { message } = await completeChat({
    model: getChatModel(),
    messages: [
      {
        role: "user",
        content: prompt,
      },
    ],
    ...chatOptions(1500, 0.1), // Low temperature for consistent extraction
    // JSON mode (honoured by Gemini and Ollama) stops the model wrapping the
    // object in prose or Markdown fences, which made JSON.parse fail
    response_format: { type: "json_object" },
  });

  const content = message?.content;
  if (!content) {
    throw new Error("No response from the chat model");
  }

  const result = parseJsonObject(content);

  // Process and validate extracted entities
  const entities: ExtractedEntity[] = (result.entities || [])
    .map((entity: any) => ({
      id: entityIdFor(String(entity.name ?? "")),
      name: String(entity.name ?? "").trim(),
      category: validateCategory(entity.category),
      confidence: Math.max(0, Math.min(1, Number(entity.confidence) || 0.5)),
      context: entity.context?.trim() || undefined,
    }))
    .filter(
      (entity: ExtractedEntity, i: number, all: ExtractedEntity[]) =>
        entity.name.length > 0 &&
        all.findIndex((other) => other.id === entity.id) === i,
    );

  // Process relationships
  const relationships: EntityRelationship[] = (result.relationships || [])
    .map((rel: any) => {
      const sourceEntity = entities.find(
        (e) => e.id === entityIdFor(String(rel.source ?? "")),
      );
      const targetEntity = entities.find(
        (e) => e.id === entityIdFor(String(rel.target ?? "")),
      );

      if (!sourceEntity || !targetEntity || sourceEntity === targetEntity) {
        return null;
      }

      return {
        sourceEntityId: sourceEntity.id,
        targetEntityId: targetEntity.id,
        relationType: rel.relationType?.trim() || "RELATED_TO",
        confidence: Math.max(0, Math.min(1, Number(rel.confidence) || 0.5)),
        context: rel.context?.trim() || undefined,
      };
    })
    .filter(Boolean);

  return { entities, relationships };
}

// Parse a JSON object from model output, tolerating Markdown code fences or
// stray text around it (some local models ignore JSON mode)
export function parseJsonObject(content: string): any {
  try {
    return JSON.parse(content);
  } catch {
    const start = content.indexOf("{");
    const end = content.lastIndexOf("}");
    if (start === -1 || end <= start) throw new Error("No JSON object found");
    try {
      return JSON.parse(content.slice(start, end + 1));
    } catch {
      // The parser's own message quotes the text, and this error gets logged
      throw new Error("The model returned invalid JSON");
    }
  }
}

// Validate entity category
function validateCategory(category: string): ExtractedEntity["category"] {
  const validCategories: ExtractedEntity["category"][] = [
    "PERSON",
    "ORGANIZATION",
    "LOCATION",
    "DATE",
    "MONEY",
    "OTHER",
  ];

  const upperCategory = category?.toUpperCase();
  return validCategories.includes(upperCategory as any)
    ? (upperCategory as ExtractedEntity["category"])
    : "OTHER";
}

// Add the entities of each group of neighbouring chunks to the graph, with one
// LLM call per group. Throws if anything is missing at the end, so the caller
// can try again: nodes and relationships that exist already are reused.
export async function processEntityGroups(
  groups: Array<Array<{ id: string; text: string }>>,
  userId: string,
): Promise<void> {
  // Let every group finish, so none is still writing when it is tried again
  const results = await Promise.allSettled(
    groups.map((group) => processChunkEntities(group, userId)),
  );
  for (const result of results) {
    if (result.status === "rejected") throw result.reason;
  }
}

async function processChunkEntities(
  chunks: Array<{ id: string; text: string }>,
  userId: string,
): Promise<void> {
  const chunkText = chunks.map((chunk) => chunk.text).join(" ");
  if (chunkText.length < 50) return; // too short to name anything useful

  const { entities, relationships } = await requestEntities(chunkText);

  // One bad write shouldn't lose the rest, so report them together at the end
  const errors: unknown[] = [];

  const savedEntities: ExtractedEntity[] = [];
  for (const entity of entities) {
    try {
      // Link the entity to the chunks in the group that name it
      const name = entity.name.toLowerCase();
      const sources = chunks.filter((chunk) =>
        chunk.text.toLowerCase().includes(name),
      );

      await createEntityNode(
        entity.id,
        (sources.length > 0 ? sources : [chunks[0]]).map(({ id }) => id),
        userId,
        entity.name,
        entity.category,
        entity.confidence,
      );
      savedEntities.push(entity);
    } catch (error) {
      errors.push(error);
    }
  }

  // Save the relationships the text states between those entities
  for (const relationship of relationships) {
    try {
      await createEntityRelationship(relationship, userId);
    } catch (error) {
      errors.push(error);
    }
  }

  if (savedEntities.length > 1) {
    await processEntityCooccurrences(savedEntities, userId, chunkText);
  }

  if (errors.length > 0) {
    throw new Error(`${errors.length} graph writes failed`, {
      cause: errors[0],
    });
  }
}

// Process co-occurrence relationships between entities in the same chunk
async function processEntityCooccurrences(
  entities: ExtractedEntity[],
  userId: string,
  chunkText: string,
): Promise<void> {
  try {
    // Create co-occurrence relationships between all entity pairs in the chunk
    for (let i = 0; i < entities.length; i++) {
      for (let j = i + 1; j < entities.length; j++) {
        const entity1 = entities[i];
        const entity2 = entities[j];

        // Calculate confidence based on entity confidence and text proximity
        const baseConfidence = Math.min(entity1.confidence, entity2.confidence);

        // Check if entities appear near each other in the text
        const entity1Index = chunkText
          .toLowerCase()
          .indexOf(entity1.name.toLowerCase());
        const entity2Index = chunkText
          .toLowerCase()
          .indexOf(entity2.name.toLowerCase());

        if (entity1Index !== -1 && entity2Index !== -1) {
          const distance = Math.abs(entity1Index - entity2Index);
          const proximityBonus = Math.max(0, 1 - distance / chunkText.length);
          const confidence = Math.min(1, baseConfidence + proximityBonus * 0.3);

          // Create co-occurrence relationship
          await createEntityCooccurrenceRelationship(
            entity1.id,
            entity2.id,
            userId,
            confidence,
            1, // co-occurrence count
            `Co-occurring in same text chunk`,
          );
        }
      }
    }
  } catch (error) {
    logError("Error processing entity co-occurrences", error);
  }
}

// Link a document's entities to ones the user already has with a similar name
export async function processCrossDocumentEntityResolution(
  _docId: string,
  userId: string,
  newEntities: ExtractedEntity[],
): Promise<void> {
  try {
    const categories = new Set(newEntities.map(({ category }) => category));
    for (const category of categories) {
      const links = findResolutionLinks(
        newEntities.filter((entity) => entity.category === category),
        await getUserEntities(userId, category),
      );
      await createEntityLinks(links, userId);
    }
  } catch (error) {
    logError("Error processing cross-document entity resolution", error);
  }
}

// Link all of a user's entities with related names
export async function processEntityClustering(userId: string): Promise<void> {
  logInfo("Processing semantic entity clustering");

  const categories = [
    "PERSON",
    "ORGANIZATION",
    "LOCATION",
    "DATE",
    "MONEY",
    "OTHER",
  ];
  for (const category of categories) {
    const entities = await getUserEntities(userId, category);
    await createEntityLinks(findClusterLinks(entities, category), userId);
  }
}

export default {
  processEntityGroups,
  processCrossDocumentEntityResolution,
  processEntityClustering,
};
