import { chatOptions, getChatClient, getChatModel } from "./client";

// Prompting and generation, kept free of database imports so the eval harness
// (eval/run.ts) exercises exactly the prompt the app uses.

export interface AnswerSource {
  filename: string;
  text: string;
}

export interface GroundedAnswer {
  answer: string;
  promptTokens?: number;
  completionTokens?: number;
}

const SYSTEM_PROMPT =
  "You are a helpful assistant that answers questions based on provided document context. Always cite your sources and be truthful about the limitations of your knowledge.";

export function buildAnswerPrompt(
  query: string,
  sources: AnswerSource[],
): string {
  const contextChunks = sources
    .map(
      (source, index) =>
        `[Source ${index + 1} - ${source.filename}]:\n${source.text}`,
    )
    .join("\n\n");

  return `
You are an intelligent document assistant. Answer the user's question based on the provided context from their documents.

Context from documents:
${contextChunks}

User Question: ${query}

Instructions:
- Answer the question based ONLY on the provided context
- If the context doesn't contain enough information to answer the question, say so clearly
- Cite specific sources when making claims (e.g., "According to [Source 1]...")
- Be concise but thorough
- If you're uncertain about something, express that uncertainty
- Don't make assumptions beyond what's stated in the context

Answer:`;
}

export async function generateGroundedAnswer(
  query: string,
  sources: AnswerSource[],
): Promise<GroundedAnswer> {
  const response = await getChatClient().chat.completions.create({
    model: getChatModel(),
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildAnswerPrompt(query, sources) },
    ],
    ...chatOptions(1000, 0.3), // Low temperature for factual responses
  });

  return {
    answer:
      response.choices[0]?.message?.content ||
      "I was unable to generate an answer.",
    promptTokens: response.usage?.prompt_tokens,
    completionTokens: response.usage?.completion_tokens,
  };
}
