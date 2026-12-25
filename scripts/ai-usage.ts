import { costOf } from "../lib/ai/prices";
import { getAllUsage } from "../lib/ai-usage";
import { connectToDatabase } from "../lib/db/mongodb";

// AI tokens and estimated cost, per user and per task.
//   npm run usage               the last 30 days
//   npm run usage -- --days=7

interface Total {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  dollars: number;
}

async function main() {
  const option = process.argv.find((arg) => arg.startsWith("--days="));
  const days = option ? Number(option.slice("--days=".length)) : 30;
  if (!Number.isInteger(days) || days < 1) {
    throw new Error("--days must be a whole number above 0");
  }

  const usage = await getAllUsage(days);
  if (usage.length === 0) {
    console.log(`No AI usage in the last ${days} day(s).`);
    return;
  }

  const users = new Map<string, Total>();
  const tasks = new Map<string, Total>();
  const all = new Map<string, Total>();
  const unpriced = new Set<string>();
  for (const row of usage) {
    const dollars = costOf(row.model, row);
    if (dollars === null) unpriced.add(row.model);
    add(users, row.userId, row, dollars ?? 0);
    add(tasks, row.task, row, dollars ?? 0);
    add(all, "all users", row, dollars ?? 0);
  }

  console.log(`AI usage over the last ${days} day(s), in UTC`);
  print("Per user", users);
  print("Per task", tasks);
  print("Total", all);
  console.log(
    "\nCosts are estimates at paid-tier prices (lib/ai/prices.ts). Gemini doesn't report\nembedding tokens, so those are estimated from the length of the text.",
  );
  if (unpriced.size > 0) {
    console.log(
      `Counted as free, no price listed: ${[...unpriced].join(", ")}`,
    );
  }
}

function add(
  totals: Map<string, Total>,
  key: string,
  row: Omit<Total, "dollars">,
  dollars: number,
) {
  const total = totals.get(key) ?? {
    calls: 0,
    inputTokens: 0,
    outputTokens: 0,
    dollars: 0,
  };
  total.calls += row.calls;
  total.inputTokens += row.inputTokens;
  total.outputTokens += row.outputTokens;
  total.dollars += dollars;
  totals.set(key, total);
}

function print(title: string, totals: Map<string, Total>) {
  console.log(`\n${title}`);
  console.table(
    Object.fromEntries(
      [...totals]
        .sort(([, a], [, b]) => b.dollars - a.dollars)
        .map(([key, { calls, inputTokens, outputTokens, dollars }]) => [
          key,
          {
            calls,
            input: inputTokens,
            output: outputTokens,
            cost: `$${dollars.toFixed(4)}`,
          },
        ]),
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    const connected = await connectToDatabase().catch(() => null);
    await connected?.client.close();
  });
