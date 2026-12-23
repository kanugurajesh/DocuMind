import type { OpenAI } from "openai";
import { isAbstention } from "./abstention";
import type { AnswerSource } from "./answer";
import { chatOptions, getChatModel } from "./client";
import { completeChat, type OnDraft } from "./complete";

// Question answering where the model can look things up before it answers.
// Free of database imports: the caller supplies the tools, so the eval and the
// app can run the same loop.

export interface EntityFacts {
  name: string;
  relationships: string[]; // "Ada WORKS_AT Acme (context)"
  relatedNames: string[]; // named in the same passages
  passages: AnswerSource[];
}

export interface AgentTools {
  search?(query: string): Promise<AnswerSource[]>;
  lookupEntity?(name: string): Promise<EntityFacts | null>;
}

export interface AgentStep {
  tool: string;
  input: string;
}

// Lets the caller show the work as it happens
export interface AgentProgress {
  onSearch(query: string): void;
  onDraft: OnDraft; // an empty draft means the last one was dropped
}

export interface AgentAnswer {
  answer: string;
  sources: AnswerSource[]; // in citation order: sources[0] is [Source 1]
  steps: AgentStep[];
  modelCalls: number;
  promptTokens: number;
  completionTokens: number;
}

const MAX_TOOL_ROUNDS = 6;

// Characters of a first answer to hold back, enough to tell whether it is a
// "not found" that will be sent back for another search
const HELD_DRAFT_LENGTH = 120;

const systemPrompt = (
  hasTools: boolean,
) => `You answer questions using passages from the user's documents.

- The first message includes passages found by searching for the question itself. If they fully answer it, answer straight away.
- Questions often join several facts: work out the first (for example, who a person is), then use it to find the next.
${
  hasTools
    ? `- If any fact is missing, use the tools before answering, one fact at a time, using the names you have found.
- Don't repeat a search that already failed; try different words.
`
    : ""
}- Answer ONLY from the passages, and cite them, e.g. "According to [Source 1]...".
- If the documents still don't contain the answer, say so clearly.
- Be concise.`;

const SEARCH_TOOL: OpenAI.Chat.Completions.ChatCompletionTool = {
  type: "function",
  function: {
    name: "search_documents",
    description:
      "Search the documents by meaning. Returns the most relevant passages.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "One specific fact to look for, including full names",
        },
      },
      required: ["query"],
    },
  },
};

const ENTITY_TOOL: OpenAI.Chat.Completions.ChatCompletionTool = {
  type: "function",
  function: {
    name: "lookup_entity",
    description:
      "Look up a person, organization, place or work by name in the knowledge graph. Returns its stated relationships, the names it appears with, and passages about it from every document.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "The name, without extra words" },
      },
      required: ["name"],
    },
  },
};

export async function answerWithAgent(
  question: string,
  tools: AgentTools,
  initialSources: AnswerSource[],
  progress?: AgentProgress,
): Promise<AgentAnswer> {
  const sources: AnswerSource[] = [];
  const steps: AgentStep[] = [];
  const usage = { modelCalls: 0, promptTokens: 0, completionTokens: 0 };

  // Number passages across the whole run, sending each one only once
  const cite = (passages: AnswerSource[]): string => {
    const lines = passages.map((passage) => {
      const seen = sources.findIndex(
        (s) => s.filename === passage.filename && s.text === passage.text,
      );
      if (seen !== -1) return `[Source ${seen + 1}] (already shown above)`;
      sources.push(passage);
      return `[Source ${sources.length} - ${passage.filename}]:\n${passage.text}`;
    });
    return lines.join("\n\n") || "No matching passages.";
  };

  const runTool = async (name: string, rawArgs: string): Promise<string> => {
    let args: { query?: unknown; name?: unknown };
    try {
      args = JSON.parse(rawArgs || "{}");
    } catch {
      return "Invalid arguments: expected JSON.";
    }
    const input = String(args.query ?? args.name ?? "").trim();
    if (!input) return "Invalid arguments: nothing to look up.";
    steps.push({ tool: name, input });
    progress?.onSearch(input);

    if (name === "search_documents" && tools.search) {
      return cite(await tools.search(input));
    }
    if (name === "lookup_entity" && tools.lookupEntity) {
      const facts = await tools.lookupEntity(input);
      if (!facts) return `"${input}" is not in the knowledge graph.`;
      return [
        `${facts.name}`,
        `Relationships: ${facts.relationships.join("; ") || "none recorded"}`,
        `Appears with: ${facts.relatedNames.join(", ") || "nothing else"}`,
        `Passages:\n${cite(facts.passages)}`,
      ].join("\n");
    }
    return `Unknown tool: ${name}`;
  };

  const available = [
    ...(tools.search ? [SEARCH_TOOL] : []),
    ...(tools.lookupEntity ? [ENTITY_TOOL] : []),
  ];
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "system", content: systemPrompt(available.length > 0) },
    {
      role: "user",
      content: `Passages:\n${cite(initialSources)}\n\nQuestion: ${question}`,
    },
  ];

  let mustSearch = false; // set for the one round after an unsearched "not found"
  let nudged = false;
  for (let round = 0; ; round++) {
    const lastRound = round >= MAX_TOOL_ROUNDS;
    if (lastRound) {
      // Without this, Gemini tends to try another tool call and return no text
      messages.push({
        role: "user",
        content:
          "No more lookups are available. Answer the question now from the passages above, or say what is missing.",
      });
    }
    // "It isn't in the documents" only counts after looking for it
    const mustLookFirst = available.length > 0 && steps.length === 0 && !nudged;
    let drafted = false;
    const { message, usage: tokens } = await completeChat(
      {
        model: getChatModel(),
        messages,
        ...(available.length > 0 && {
          tools: available,
          tool_choice: lastRound ? "none" : mustSearch ? "required" : "auto",
        }),
        ...chatOptions(1000, 0.3),
      },
      progress &&
        ((text) => {
          if (
            mustLookFirst &&
            (text.length < HELD_DRAFT_LENGTH || isAbstention(text))
          ) {
            return;
          }
          drafted = true;
          progress.onDraft(text);
        }),
    );
    usage.modelCalls += 1;
    usage.promptTokens += tokens?.prompt_tokens ?? 0;
    usage.completionTokens += tokens?.completion_tokens ?? 0;

    const calls = message?.tool_calls ?? [];
    if (
      message?.content &&
      calls.length === 0 &&
      mustLookFirst &&
      isAbstention(message.content)
    ) {
      if (drafted) progress?.onDraft("");
      mustSearch = nudged = true;
      messages.push(message, {
        role: "user",
        content:
          "You haven't searched for the missing fact yet. Search for it, then answer the original question.",
      });
      continue;
    }
    mustSearch = false;

    if (!message || calls.length === 0 || lastRound) {
      return {
        answer: message?.content || "I was unable to generate an answer.",
        sources,
        steps,
        ...usage,
      };
    }

    // Text written alongside a tool call isn't the answer
    if (drafted) progress?.onDraft("");

    // Sent back unchanged: Gemini attaches a thought signature it needs to see
    messages.push(message);
    for (const call of calls) {
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content:
          call.type === "function"
            ? await runTool(call.function.name, call.function.arguments)
            : "Unsupported tool call.",
      });
    }
  }
}
