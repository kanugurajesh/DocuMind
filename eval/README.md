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
```

Ollama runs need `ollama pull nomic-embed-text` and `ollama pull qwen2.5:3b`; Gemini runs need `GEMINI_API_KEY` in `.env.local`. Add `--rpm=10` to pace requests on a rate-limited key, or `--fresh` to ignore cached model output. Every answer is saved in `results/`.
