# RAG evaluation

Measures DocuMind's retrieval and answers with the app's own chunking, embedding and prompting code (`lib/ai`).

## Setup

- **Data:** [SQuAD 2.0](https://rajpurkar.github.io/SQuAD-explorer/) dev set (Rajpurkar et al., [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)): human-written questions about Wikipedia articles. 12 articles are indexed together as 12 documents. The file is downloaded on first use and pinned by checksum.
- **Splits:** 120 answerable `dev` questions for choosing settings and 120 different `test` questions for reporting them. Questions and articles are sampled by hash, not picked by hand.
- **Search:** exact cosine similarity in memory instead of Qdrant, so no database is needed.
- **Machine:** Ollama 0.40.2 on an RTX 3050 laptop GPU (4 GB), default 4,096-token context window.

## Results (`test` split)

**Retrieval**, 120 questions. A chunk counts only if it comes from the right paragraph and contains the answer.

| Embedding model | Chunk size | Recall@1 | Recall@3 | Recall@10 | MRR |
|---|---|---|---|---|---|
| `nomic-embed-text` (local) | 500 words | 50.0% | 76.7% | 91.7% | 0.648 |
| `nomic-embed-text` (local) | 250 words | 62.5% | 77.5% | 92.5% | 0.720 |
| `nomic-embed-text` (local) | **150 words** | **68.3%** | **80.8%** | **92.5%** | **0.759** |
| `gemini-embedding-001` | 500 words | 70.0% | 88.3% | 95.8% | 0.797 |
| `gemini-embedding-001` | **150 words** | **78.3%** | **93.3%** | **97.5%** | **0.857** |

**Answers**, 30 answerable questions, top 10 chunks. All rows use `nomic-embed-text` retrieval, so differences between models come from the chat model.

| Chat model | Chunk size | Correct | Correct answers citing a supporting source | Mean prompt tokens | Median latency |
|---|---|---|---|---|---|
| `qwen2.5:3b` (local) | 500 words | 0% | – | 2,050 (cut off) | 1.9 s |
| `qwen2.5:3b` (local) | **150 words** | **76.7%** | 65.2% | 2,346 | 2.9 s |
| `gemini-3.5-flash-lite` | 500 words | 83.3% | 96.0% | 6,848 | 1.4 s |
| `gemini-3.5-flash-lite` | **150 words** | **90.0%** | 100% | 2,323 | 1.0 s |

## What it found

1. **Local answers were broken, silently.** Ten 500-word chunks make a prompt of about 6,800 tokens. Ollama's default window is 4,096, and it dropped the excess without an error, so the model rarely saw the retrieved text: retrieval found the answer for 93% of questions and the model answered none correctly.
2. **Smaller chunks fixed it and improved ranking.** 150 words was chosen on `dev` and is now the default. As a control, sending only three 500-word chunks also avoids the cut-off, but scored lower on `dev` (57% correct against 73%) because the right chunk was retrieved less often.
3. **More chunks would have meant more LLM calls** for entity extraction, which makes one per chunk. Neighbouring chunks are now regrouped to about 500 words for that step (`groupChunks` in `lib/ai/processing.ts`).
4. **Task prefixes didn't matter here.** `nomic-embed-text` documents `search_query:` / `search_document:` prefixes, but on `dev` they changed recall@1 by at most two questions in 120. They stay off (`EMBEDDING_TASK_PREFIXES=true` enables them).

## Experiment: does an agent help?

The chat does one search and answers. An agent (`lib/ai/agent.ts`) gets the same first search, then may search again or look names up in the knowledge graph, up to six rounds, before answering. If it is about to say the documents lack the answer without having searched, it is made to search once first. `eval/agent.ts` compares them on the same documents, embeddings and chat model (`gemini-3.5-flash-lite`, `gemini-embedding-001`), three runs each.

**Multi-step questions:** 50 test questions needing 3 or 4 chained facts, from [MuSiQue](https://github.com/StonyBrookNLP/musique) (Trivedi et al., [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), over 1,024 documents.

| Version | Correct | All facts found | Mean tokens | Median latency | p, against chat |
|---|---|---|---|---|---|
| Chat (one search, 10 passages) | 40% | 40% | 1,702 | 2.1 s | – |
| Agent's prompt, no tools | 43% | 40% | 1,659 | 1.7 s | 0.29 |
| Agent's prompt, no tools, 30 passages | 55% | 68% | 4,510 | 2.1 s | 0.007 |
| **Agent with search** | **59%** | 69% | 8,602 | 3.1 s | **0.001** |
| Agent with search and graph | 59% | 71% | 9,918 | 3.5 s | 0.004 |

**Simple questions:** the 30 answerable SQuAD `test` questions above.

| Version | Correct | Mean tokens | Median latency |
|---|---|---|---|
| Chat | 92% | 2,367 | 0.9 s |
| Agent's prompt, no tools, 30 passages | 96% | 6,620 | 0.9 s |
| Agent with search | 92% | 3,517 | 0.9 s |
| Agent with search and graph | 94% | 3,380 | 0.9 s |

1. **The agent helps when facts have to be chained**, and costs about five times the tokens there. On simple questions it usually answers from the first search, so it costs about 50% more tokens and the median is no slower, though the slowest 5% take about 4 s instead of 2 s.
2. **The graph added nothing measurable.** The model used it for only 29 of 442 lookups on multi-step questions and never on simple ones, so the 94% above is noise. The app therefore uses the search-only agent.
3. **A bigger single search gets most of the way** on multi-step questions for half the tokens. The agent's lead over it (59% against 55%) could easily be chance (p = 0.33). The agent is cheaper on simple questions, 3,517 tokens against 6,620, because it only reads more when it needs to.
4. **The controls mattered.** In an early version the agent looked better on questions where it had used no tools: the prompt had changed, not the retrieval. An earlier question set (HotpotQA) was dropped because one search already found every fact for 47 of 50 questions.

Caveats: the agent was tuned on 20 separate questions, but the rule that it must search before giving up was added after a first run on these test questions (which gave 61% for the agent and 51% for the bigger search), so this is not a fully untouched test set. MuSiQue questions are deliberately convoluted, so real users would see a smaller gain. Related questions share facts, so p-values are sign tests over 32 independent groups, not 50 questions. On the 10 questions SQuAD marks unanswerable, the agent declined 37% of the time and the chat 50%, too few to separate but a possible cost of searching harder. Only Gemini was tested: the longer agent prompts would overflow Ollama's default context window.

## Limitations

- 30 questions per answer run is small: treat gaps under about 15 points, including Gemini against Qwen at 150 words, as suggestive rather than proven.
- "Correct" means the expected text appears in the answer and the model didn't also say the information was missing. It rejects some valid paraphrases, and it doesn't check every claim in the answer.
- Each run also asks 10 questions SQuAD marks unanswerable. Gemini declined 5 and Qwen 4 at 150 words, but SQuAD judges against a single paragraph and some of these are answered elsewhere in the articles, so this isn't a clean hallucination rate.
- These models may have seen SQuAD or Wikipedia in training.

## Run it

```bash
npm run eval -- retrieval --embed=ollama --chunk=500,250,150 --split=test
npm run eval -- answers --chat=ollama --embed=ollama --chunk=150 --top-k=10 --split=test
npm run eval -- answers --chat=gemini --embed=ollama --chunk=150 --top-k=10 --split=test
npm run eval:agent -- --questions=multi --split=test --runs=3
npm run eval:agent -- --questions=simple --split=test --runs=3
```

Ollama runs need `ollama pull nomic-embed-text` and `ollama pull qwen2.5:3b`; Gemini runs need `GEMINI_API_KEY` in `.env.local`. Add `--rpm=10` to pace requests on a rate-limited key, or `--fresh` to ignore cached model output. Every answer is saved in `results/`.
