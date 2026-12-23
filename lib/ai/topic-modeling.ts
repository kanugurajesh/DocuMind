import { v4 as uuidv4 } from "uuid";
import {
  createTopicDocumentRelationship,
  createTopicNode,
  deleteUserTopics,
  getUserDocuments,
} from "../db/neo4j";
import { getDocumentChunks } from "../db/qdrant";
import { chatOptions, getChatClient, getChatModel } from "./client";

const EXCERPT_CHARS = 1500;

export interface ExtractedTopic {
  id: string;
  name: string;
  description: string;
  keywords: string[];
  confidence: number;
}

export interface TopicModelingResult {
  topics: ExtractedTopic[];
  documentTopics: Array<{
    docId: string;
    topicId: string;
    relevance: number;
  }>;
}

// Extract topics from a collection of document texts
export async function extractTopicsFromDocuments(
  userId: string,
  maxTopics: number = 10,
): Promise<TopicModelingResult> {
  try {
    const documents = await getUserDocuments(userId);

    if (documents.length === 0) {
      return { topics: [], documentTopics: [] };
    }

    const documentTexts = new Map<string, string>();

    for (const doc of documents) {
      try {
        const chunks = await getDocumentChunks(doc.docId, userId);
        documentTexts.set(
          doc.docId,
          [doc.filename, ...chunks.map((chunk) => chunk.text)].join("\n"),
        );
      } catch (error) {
        console.error(
          `Error fetching document content for ${doc.docId}:`,
          error,
        );
      }
    }

    if (documentTexts.size === 0) {
      return { topics: [], documentTopics: [] };
    }

    // The opening of a document is enough to tell what it is about, and keeps
    // the prompt small; topics are then matched against the full text
    const topics = await extractTopicsUsingLLM(
      Array.from(documentTexts.values(), (text) =>
        text.slice(0, EXCERPT_CHARS),
      ),
      maxTopics,
    );

    // Assign documents to topics
    const documentTopics = await assignDocumentsToTopics(documentTexts, topics);

    return { topics, documentTopics };
  } catch (error) {
    console.error("Error extracting topics from documents:", error);
    return { topics: [], documentTopics: [] };
  }
}

// Extract topics using the chat model
async function extractTopicsUsingLLM(
  documentTexts: string[],
  maxTopics: number,
): Promise<ExtractedTopic[]> {
  try {
    const prompt = `
You are an expert topic modeling system. Analyze the following document excerpts (each starts with its filename) and identify the main topics the documents cover.

Documents:
${documentTexts.map((text, i) => `[Document ${i + 1}]\n${text}`).join("\n\n")}

Please identify up to ${maxTopics} distinct topics that these documents cover. Return your analysis in the following JSON format:

{
  "topics": [
    {
      "name": "Topic Name",
      "description": "Brief description of what this topic covers",
      "keywords": ["keyword1", "keyword2", "keyword3"],
      "confidence": 0.0-1.0
    }
  ]
}

Guidelines:
- Create broad, meaningful topic categories
- Each topic should be distinct and non-overlapping
- Include 3-5 keywords per topic, using single words or short phrases that appear in the documents
- Confidence should reflect how well-defined the topic is
- Focus on themes, subjects, or content areas
- Return only valid JSON, no additional text

Topic examples: "Technology & Software", "Business & Finance", "Research & Academic", "Legal Documents", "Marketing & Communications", etc.
    `;

    const response = await getChatClient().chat.completions.create({
      model: getChatModel(),
      messages: [
        {
          role: "user",
          content: prompt,
        },
      ],
      ...chatOptions(1500, 0.3),
    });

    const content = response.choices[0]?.message?.content;
    if (!content) {
      throw new Error("No response from the chat model");
    }

    try {
      // Clean content by removing markdown code blocks if present
      const cleanContent = content
        .replace(/^```json\s*/, "")
        .replace(/\s*```$/, "")
        .trim();
      const result = JSON.parse(cleanContent);

      const topics: ExtractedTopic[] = (result.topics || [])
        .map((topic: any) => ({
          id: uuidv4(),
          name: topic.name?.trim() || "Untitled Topic",
          description: topic.description?.trim() || "",
          keywords: Array.isArray(topic.keywords)
            ? topic.keywords.slice(0, 10)
            : [],
          confidence: Math.max(0, Math.min(1, Number(topic.confidence) || 0.5)),
        }))
        .filter((topic: ExtractedTopic) => topic.name !== "Untitled Topic");

      return topics;
    } catch (parseError) {
      console.error("Error parsing topic extraction JSON:", parseError);
      return [];
    }
  } catch (error) {
    console.error("Error extracting topics with LLM:", error);
    return [];
  }
}

// Assign documents to topics based on content similarity
async function assignDocumentsToTopics(
  documentTexts: Map<string, string>,
  topics: ExtractedTopic[],
): Promise<Array<{ docId: string; topicId: string; relevance: number }>> {
  const assignments: Array<{
    docId: string;
    topicId: string;
    relevance: number;
  }> = [];

  for (const [docId, docText] of documentTexts) {
    for (const topic of topics) {
      const relevance = calculateTopicRelevance(docText, topic);

      // Only create assignments for reasonably relevant topics
      if (relevance > 0.3) {
        assignments.push({
          docId,
          topicId: topic.id,
          relevance,
        });
      }
    }
  }

  return assignments;
}

// Calculate how relevant a document is to a specific topic
function calculateTopicRelevance(
  documentText: string,
  topic: ExtractedTopic,
): number {
  const docLower = documentText.toLowerCase();
  const topicNameLower = topic.name.toLowerCase();
  const topicDescLower = topic.description.toLowerCase();

  let relevance = 0;

  // Check if topic name appears in document
  if (docLower.includes(topicNameLower)) {
    relevance += 0.5;
  }

  // Check keyword matches
  let keywordMatches = 0;
  for (const keyword of topic.keywords) {
    if (docLower.includes(keyword.toLowerCase())) {
      keywordMatches++;
    }
  }

  if (topic.keywords.length > 0) {
    relevance += (keywordMatches / topic.keywords.length) * 0.4;
  }

  // Check topic description similarity
  const descWords = topicDescLower.split(/\s+/);
  let descMatches = 0;
  for (const word of descWords) {
    if (word.length > 3 && docLower.includes(word)) {
      descMatches++;
    }
  }

  if (descWords.length > 0) {
    relevance += (descMatches / descWords.length) * 0.1;
  }

  return Math.min(1, relevance);
}

// Process topic modeling for a user and create graph nodes
export async function processTopicModeling(userId: string): Promise<void> {
  try {
    console.log("Processing topic modeling...");

    const result = await extractTopicsFromDocuments(userId, 8);

    if (result.topics.length === 0) {
      console.log("No topics extracted");
      return;
    }

    // Replace the previous topics, or every run would add duplicates
    await deleteUserTopics(userId);

    // Create topic nodes in Neo4j
    for (const topic of result.topics) {
      try {
        await createTopicNode(
          topic.id,
          userId,
          topic.name,
          topic.description,
          topic.keywords,
          topic.confidence,
        );

        console.log(`Created topic: ${topic.name}`);
      } catch (error) {
        console.error(`Error creating topic node for ${topic.name}:`, error);
      }
    }

    // Create document-topic relationships
    for (const assignment of result.documentTopics) {
      try {
        await createTopicDocumentRelationship(
          assignment.topicId,
          assignment.docId,
          userId,
          assignment.relevance,
        );
      } catch (error) {
        console.error(`Error creating topic-document relationship:`, error);
      }
    }

    console.log(
      `Topic modeling completed: ${result.topics.length} topics, ${result.documentTopics.length} document-topic relationships`,
    );
  } catch (error) {
    console.error("Error processing topic modeling:", error);
  }
}

// Create topic clusters based on similar keywords and themes
export async function createTopicClusters(_userId: string): Promise<void> {
  try {
    console.log("Creating topic clusters...");

    // This would analyze existing topics and create similarity relationships
    // between topics that share keywords or themes

    // Implementation would go here
    console.log("Topic clustering completed");
  } catch (error) {
    console.error("Error creating topic clusters:", error);
  }
}

export default {
  extractTopicsFromDocuments,
  processTopicModeling,
  createTopicClusters,
};
