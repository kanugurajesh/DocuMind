import assert from "node:assert/strict";
import { test } from "node:test";
import { collectChunks } from "./complete";

type Chunks = Parameters<typeof collectChunks>[0];

async function* stream(...deltas: object[]) {
  for (const delta of deltas) yield { choices: [{ index: 0, delta }] };
}

test("Gemini tool calls without an index are all kept, with signatures", async () => {
  const signature = { google: { thought_signature: "abc" } };
  const call = (id: string, query: string) => ({
    id,
    type: "function",
    function: { name: "search_documents", arguments: `{"query":"${query}"}` },
  });
  const { message } = await collectChunks(
    stream(
      {
        role: "assistant",
        tool_calls: [{ ...call("1", "a"), extra_content: signature }],
      },
      { role: "assistant", tool_calls: [call("2", "b")] },
      { role: "assistant" },
    ) as unknown as Chunks,
    () => {},
  );
  assert.deepEqual(message?.tool_calls, [
    { ...call("1", "a"), extra_content: signature },
    call("2", "b"),
  ]);
});

test("a tool call split over several chunks is joined", async () => {
  const { message } = await collectChunks(
    stream(
      {
        tool_calls: [
          {
            index: 0,
            id: "1",
            function: { name: "search_documents", arguments: '{"que' },
          },
        ],
      },
      { tool_calls: [{ index: 0, function: { arguments: 'ry":"a"}' } }] },
    ) as unknown as Chunks,
    () => {},
  );
  assert.equal(message?.tool_calls?.length, 1);
  const call = message?.tool_calls?.[0];
  assert.equal(
    call?.type === "function" && call.function.arguments,
    '{"query":"a"}',
  );
});

test("text is reported as it grows", async () => {
  const drafts: string[] = [];
  const { message } = await collectChunks(
    stream({ content: "Hello" }, { content: " there" }) as unknown as Chunks,
    (text) => drafts.push(text),
  );
  assert.deepEqual(drafts, ["Hello", "Hello there"]);
  assert.equal(message?.content, "Hello there");
});
