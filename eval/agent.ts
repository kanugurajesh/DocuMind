// Does letting the model use tools beat a single search? Compares five ways
// of answering, on the same documents, embeddings and chat model:
//
//   chat          one search, then answer (what the app does today)
//   prompt        one search, with the agent's instructions but no tools; without
//                 this, a better prompt would be mistaken for a better agent
//   prompt+30     as above with 30 passages instead of 10, because an agent also
//                 ends up reading more text
//   agent         the same first search, then the model may search again
//   agent+graph   as above, and it may also look names up in the graph
//
//   npm run eval:agent -- --questions=multi --split=test
//   npm run eval:agent -- --questions=simple --split=test

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { isAbstention } from "../lib/ai/abstention";
import { type AgentAnswer, answerWithAgent } from "../lib/ai/agent";
import { type AnswerSource, generateGroundedAnswer } from "../lib/ai/answer";
import { getChatModel, getEmbeddingModel } from "../lib/ai/client";
import { cosineSimilarity } from "../lib/ai/embeddings";
import { DEFAULT_CHUNK_SIZE } from "../lib/ai/processing";
import { type EvalQuestion, loadDataset, type Split } from "./dataset";
import { buildGraph, lookupEntity } from "./graph";
import {
  buildIndex,
  Cache,
  embeddingCacheKey,
  type IndexedChunk,
  MAX_K,
  mapConcurrent,
  round,
  save,
  search,
  waitOutRateLimit,
} from "./harness";
import {
  containsAnswer,
  isRelevant,
  mean,
  percentile,
  signTest,
} from "./metrics";
import { loadMusique, type MultiStepQuestion } from "./musique";

const SYSTEMS = [
  "chat",
  "prompt",
  "prompt+30",
  "agent",
  "agent+graph",
] as const;
const LARGE_K = 30;
type System = (typeof SYSTEMS)[number];
const TOOL_K = 5; // passages per tool search; the first search uses MAX_K

const { values: args } = parseArgs({
  options: {
    questions: { type: "string", default: "multi" },
    split: { type: "string", default: "dev" },
    chat: { type: "string", default: "gemini" },
    embed: { type: "string", default: "gemini" },
    runs: { type: "string", default: "1" }, // model output varies between runs
    concurrency: { type: "string", default: "4" },
    fresh: { type: "boolean", default: false },
  },
});

function hasEvidence(question: EvalQuestion, seen: IndexedChunk[]): boolean {
  if ("goldDocIds" in question) {
    return (question as MultiStepQuestion).goldDocIds.every((id) =>
      seen.some((chunk) => chunk.docId === id),
    );
  }
  return seen.some((chunk) => isRelevant(chunk, question));
}

function groupRelated(questions: EvalQuestion[]): EvalQuestion[][] {
  let groups: { questions: EvalQuestion[]; needs: Set<string> }[] = [];
  for (const question of questions) {
    const needs = new Set(
      "goldDocIds" in question
        ? (question as MultiStepQuestion).goldDocIds
        : [question.id],
    );
    const related = groups.filter((g) =>
      [...needs].some((id) => g.needs.has(id)),
    );
    groups = [
      ...groups.filter((g) => !related.includes(g)),
      {
        questions: [...related.flatMap((g) => g.questions), question],
        needs: new Set([...related.flatMap((g) => [...g.needs]), ...needs]),
      },
    ];
  }
  return groups.map((g) => g.questions);
}

async function main() {
  const split = args.split as Split;
  const kind = args.questions;
  if (!["dev", "test"].includes(split) || !["multi", "simple"].includes(kind)) {
    throw new Error("--split is dev|test and --questions is multi|simple");
  }
  process.env.CHAT_PROVIDER = args.chat;
  process.env.EMBEDDING_PROVIDER = args.embed;
  process.env.EMBEDDING_DIMENSIONS ??= "768";

  let documents: Awaited<ReturnType<typeof loadMusique>>["documents"];
  let questions: EvalQuestion[];
  if (kind === "multi") {
    ({ documents, questions } = await loadMusique(split));
  } else {
    const squad = await loadDataset(split);
    documents = squad.documents;
    questions = [
      ...squad.answerable.slice(0, 30),
      ...squad.unanswerable.slice(0, 10),
    ];
  }

  const embeddings = new Cache<number[]>(
    `embeddings-${getEmbeddingModel()}-plain`,
  );
  const index = await buildIndex(documents, DEFAULT_CHUNK_SIZE, 50, embeddings);
  const graph = await buildGraph(index, false);
  console.log(
    `${documents.length} documents, ${index.length} chunks, ${graph.entities.size} entities, ${graph.relationships} relationships (${graph.failures} of ${graph.calls} extractions failed)`,
  );

  const answers = new Cache<AgentAnswer & { seconds: number }>(
    `agent-${getChatModel()}`,
    args.fresh,
  );
  // Any change to a prompt or tool gives new answers
  const version = Cache.key(
    ["lib/ai/agent.ts", "lib/ai/answer.ts", "eval/graph.ts"].map((file) =>
      readFileSync(file, "utf8"),
    ),
  );
  const chunkFor = new Map(index.map((c) => [`${c.filename}\n${c.text}`, c]));
  const toSource = ({ filename, text }: IndexedChunk): AnswerSource => ({
    filename,
    text,
  });

  const ask = async (question: EvalQuestion, system: System, run: number) => {
    const first = await search(
      question.question,
      index,
      embeddings,
      system === "prompt+30" ? LARGE_K : MAX_K,
    );
    const key = Cache.key(system, version, kind, split, question.id, run);
    let result = answers.get(key);
    if (!result) {
      const generated = await waitOutRateLimit(async () => {
        const started = performance.now();
        const sources = first.map(toSource);
        let answer: AgentAnswer;
        if (system === "chat") {
          const plain = await generateGroundedAnswer(
            question.question,
            sources,
          );
          answer = {
            answer: plain.answer,
            sources,
            steps: [],
            modelCalls: 1,
            promptTokens: plain.promptTokens ?? 0,
            completionTokens: plain.completionTokens ?? 0,
          };
        } else {
          const vector = embeddings.get(
            embeddingCacheKey("query", question.question),
          ) as number[];
          answer = await answerWithAgent(
            question.question,
            {
              ...(system.startsWith("agent") && {
                search: async (query: string) =>
                  (await search(query, index, embeddings))
                    .slice(0, TOOL_K)
                    .map(toSource),
              }),
              ...(system === "agent+graph" && {
                lookupEntity: async (name: string) =>
                  lookupEntity(graph, name, (chunks) =>
                    chunks
                      .map((chunk) => ({
                        chunk,
                        score: cosineSimilarity(vector, chunk.vector),
                      }))
                      .sort((a, b) => b.score - a.score)
                      .map(({ chunk }) => chunk),
                  ),
              }),
            },
            sources,
          );
        }
        return {
          ...answer,
          seconds: round((performance.now() - started) / 1000),
        };
      });
      result = generated;
      answers.set(key, result);
    }

    const seen = result.sources.map(
      (s) => chunkFor.get(`${s.filename}\n${s.text}`) as IndexedChunk,
    );
    const abstained = isAbstention(result.answer);
    return {
      id: question.id,
      run,
      question: question.question,
      expected: question.answers,
      answer: result.answer,
      answerable: question.answerable,
      evidence: question.answerable && hasEvidence(question, seen),
      correct:
        question.answerable &&
        !abstained &&
        containsAnswer(result.answer, question.answers),
      abstained,
      steps: result.steps,
      modelCalls: result.modelCalls,
      tokens: result.promptTokens + result.completionTokens,
      seconds: result.seconds,
    };
  };

  type Row = Awaited<ReturnType<typeof ask>>;
  const runs = Array.from({ length: Number(args.runs) }, (_, i) => i + 1);
  const rows: Record<string, Row[]> = {};
  for (const system of SYSTEMS) {
    rows[system] = await mapConcurrent(
      runs.flatMap((run) => questions.map((question) => ({ question, run }))),
      Number(args.concurrency),
      ({ question, run }) => ask(question, system, run),
    );
    console.log(`${system}: ${rows[system].length} answered`);
  }

  // Questions that need the same paragraph tend to succeed or fail together, so
  // systems are compared per group of related questions, not per question
  const groups = groupRelated(questions);
  const score = (system: System, group: EvalQuestion[]) =>
    rows[system].filter((r) => r.correct && group.some((q) => q.id === r.id))
      .length;
  const summary = SYSTEMS.map((system) => {
    const all = rows[system];
    const answerable = all.filter((row) => row.answerable);
    const share = (items: Row[], test: (row: Row) => boolean) =>
      round(mean(items.map((row) => (test(row) ? 1 : 0))));
    const changes = groups.map(
      (group) => score(system, group) - score("chat", group),
    );
    const better = changes.filter((change) => change > 0).length;
    const worse = changes.filter((change) => change < 0).length;
    return {
      system,
      correct: share(answerable, (r) => r.correct),
      correctPerRun: runs
        .map((run) => answerable.filter((r) => r.run === run && r.correct))
        .map((correct) => correct.length)
        .join(" "),
      // Ignores whether the model also said that something was missing
      containsAnswer: share(answerable, (r) =>
        containsAnswer(r.answer, r.expected),
      ),
      groupsBetter: better,
      groupsWorse: worse,
      p: round(signTest(better, worse)),
      evidence: share(answerable, (r) => r.evidence),
      ...(kind === "simple" && {
        declinedUnanswerable: share(
          all.filter((r) => !r.answerable),
          (r) => r.abstained,
        ),
      }),
      usedTools: share(all, (r) => r.steps.length > 0),
      modelCalls: round(mean(all.map((r) => r.modelCalls))),
      tokens: Math.round(mean(all.map((r) => r.tokens))),
      medianSeconds: percentile(
        all.map((r) => r.seconds),
        0.5,
      ),
      p95Seconds: percentile(
        all.map((r) => r.seconds),
        0.95,
      ),
    };
  });
  console.table(summary);

  save(`agent-${kind}-${split}-${getChatModel()}`, {
    questions: kind,
    split,
    chatModel: getChatModel(),
    embeddingModel: getEmbeddingModel(),
    chunkSize: DEFAULT_CHUNK_SIZE,
    documents: documents.length,
    chunks: index.length,
    runs: runs.length,
    questionGroups: groups.length,
    graph: {
      entities: graph.entities.size,
      relationships: graph.relationships,
      extractions: graph.calls,
      failedExtractions: graph.failures,
    },
    summary,
    rows,
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
