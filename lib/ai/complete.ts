import type { OpenAI } from "openai";
import { getChatClient } from "./client";
import { recordChatUsage } from "./usage";

type Params = Omit<
  OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming,
  "stream"
>;
type Message = OpenAI.Chat.Completions.ChatCompletionMessage;

export interface Completion {
  message?: Message;
  usage?: OpenAI.CompletionUsage;
}

// Called with the whole text so far each time more of it arrives
export type OnDraft = (text: string) => void;

// One chat completion, streamed only when the caller wants the text as it is
// written. The eval doesn't, so it keeps making the requests it always made.
export async function completeChat(
  params: Params,
  onDraft?: OnDraft,
): Promise<Completion> {
  if (!onDraft) {
    const response = await getChatClient().chat.completions.create(params);
    recordChatUsage(params.model, response.usage);
    return { message: response.choices[0]?.message, usage: response.usage };
  }
  const chunks = await getChatClient().chat.completions.create({
    ...params,
    stream: true,
    stream_options: { include_usage: true },
  });
  const completion = await collectChunks(chunks, onDraft);
  recordChatUsage(params.model, completion.usage);
  return completion;
}

// Rebuild the message from its pieces. The SDK's own stream helper files tool
// calls by `index`, which Gemini leaves out, so it would lose them.
export async function collectChunks(
  chunks: AsyncIterable<OpenAI.Chat.Completions.ChatCompletionChunk>,
  onDraft: OnDraft,
): Promise<Completion> {
  let usage: OpenAI.CompletionUsage | undefined;
  let content = "";
  let extra = {};
  const calls: OpenAI.Chat.Completions.ChatCompletionMessageFunctionToolCall[] =
    [];

  for await (const chunk of chunks) {
    usage = chunk.usage ?? usage;
    const delta = chunk.choices[0]?.delta;
    if (!delta) continue;

    const { content: text, tool_calls, role: _role, ...rest } = delta;
    extra = { ...extra, ...rest };
    if (text) {
      content += text;
      onDraft(content);
    }
    for (const { index: _index, ...part } of tool_calls ?? []) {
      const last = calls.at(-1);
      // Only the first piece of a call has an id
      if (!last || (part.id && part.id !== last.id)) {
        calls.push({
          ...part, // keeps Gemini's thought signature
          id: part.id ?? "",
          type: "function",
          function: {
            name: part.function?.name ?? "",
            arguments: part.function?.arguments ?? "",
          },
        });
      } else {
        last.function.arguments += part.function?.arguments ?? "";
      }
    }
  }

  return {
    message: {
      ...extra,
      role: "assistant",
      content: content || null,
      ...(calls.length > 0 && { tool_calls: calls }),
    } as Message,
    usage,
  };
}
