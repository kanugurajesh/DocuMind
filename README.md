<div align="center">

# Documind

**Ask questions across your documents, get answers with sources, and see how everything connects.**

[![Next.js](https://img.shields.io/badge/Next.js-15-black.svg)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue.svg)](https://www.typescriptlang.org/)
[![Qdrant](https://img.shields.io/badge/Qdrant-vectors-DC244C.svg)](https://qdrant.tech/)
[![Neo4j](https://img.shields.io/badge/Neo4j-graph-008CC1.svg)](https://neo4j.com/)
[![LLM](https://img.shields.io/badge/LLM-Gemini%20%2F%20Ollama-412991.svg)](#one-client-two-providers)
[![License](https://img.shields.io/badge/License-Apache%202.0-green.svg)](LICENSE)

[**Live app**](https://docu-mind-nu.vercel.app) · [Demo](#demo) · [Results](#results) · [Quick start](#quick-start) · [Architecture](#architecture) · [Evaluation](eval/README.md) · [Setup guide](docs/setup.md)

</div>

[![Documind's home page: a large headline over drifting pages, with the passages behind answers highlighted](images/landing-hero.png)](https://docu-mind-nu.vercel.app)

Upload PDF, Word or text files and Documind does two things with them:

1. **Answers questions with citations.** It searches your documents and answers only from what it finds. If a fact is missing, the model searches again before answering. Every number in an answer opens the exact passage, marked in your own document.
2. **Maps how they connect.** It extracts people, organizations and places into a knowledge graph you can explore, where documents that mention the same name are linked.

The whole stack runs on a laptop with Docker, using either Gemini or a local model through Ollama.

## Demo

[![Watch the demo video](images/demo-poster.jpg)](docs/demo.mp4)

*A 94-second tour with voice, recorded on a local copy with a made-up user and the sample documents. Loading times are shortened.*

### Ask, then check the source

The question below needs facts from more than one file. Documind first learned that the lantern kits come from Calder Bridge, then searched for that town's flood barrier. Clicking a number opens the passage beside the answer.

![Chat answering a question that needed a second search, with the search it added and the cited passage marked beside it](images/document-chat-answer-sources.png)

### Follow a name across files

![The graph with the town of Pellworth selected, and dashed links to the three documents that mention it](images/knowledge-graph-selected.png)

### Keep track of your files

![The documents page with four processed files and a box to drop more](images/dashboard.png)

## Results

I chose the chunk size and the chat method by measuring them on public question sets, with separate questions for tuning and testing.

**Does the search agent help?** ([details](eval/README.md#experiment-does-an-agent-help))

| Gemini 3.5 Flash-Lite | Multi-step questions | Simple questions | Tokens (multi-step / simple) |
|---|---|---|---|
| One search | 40% | 92% | 1,702 / 2,367 |
| One larger search | 55% | 96% | 4,510 / 6,620 |
| **Agent that can search again (used in the app)** | **59%** | **92%** | 8,602 / 3,517 |

The gain over one search is solid (p = 0.001). The gain over one *larger* search is not (p = 0.33): much of the benefit comes from reading more text, and the agent's advantage is that it only does so when needed. One agent rule was added after a first test run, which the write-up explains.

**Do smaller chunks help?** ([details](eval/README.md))

| | 500-word chunks | 150-word chunks |
|---|---|---|
| Right chunk ranked first, Gemini embeddings | 70% | **78%** |
| Right chunk ranked first, local embeddings | 50% | **68%** |
| Correct answers, Gemini | 83% | **90%** |
| Correct answers, local `qwen2.5:3b` | 0% | **77%** |

The 0% was a real bug that the evaluation exposed: prompts were longer than Ollama's default context window, and Ollama dropped the excess without an error.

Answer scores use 30 to 50 questions each, so small gaps aren't conclusive. [eval/README.md](eval/README.md) covers the method, the limits and how to reproduce the numbers.

## Quick start

You need [Node.js](https://nodejs.org/) 22.9 or later, [Docker Desktop](https://www.docker.com/products/docker-desktop/) and a free [Gemini API key](https://aistudio.google.com).

```bash
git clone https://github.com/kanugurajesh/DocuMind.git
cd DocuMind
npm install --legacy-peer-deps
cp .env.example .env.local
```

Set these three values in `.env.local`. Everything else already points at the local containers.

```env
AI_MODE=cloud
GEMINI_API_KEY=your_gemini_api_key
AUTH_SECRET=your_generated_secret
```

Generate the secret with:

```bash
node -e "console.log(require('crypto').randomBytes(33).toString('base64'))"
```

Then start the databases and the app:

```bash
npm run docker:up   # MongoDB, Qdrant, Neo4j and MinIO
npm run dev         # http://localhost:3000
```

Create an account, click **Try with sample documents** to add the four files in [`public/examples/`](public/examples), and try:

- *How much did the flood barrier cost in the town where the festival's lantern kits are made?*
- *Who coordinates the festival volunteers?*
- *What is the capital of Mongolia?* (not in the documents, so it should say so)

Google may use free-tier content to improve its products, so don't upload private documents with a free key.

**To run without any cloud service,** keep `AI_MODE=local`, set only `AUTH_SECRET`, and pull the two models once:

```bash
npm run docker:up
docker compose --profile ai exec ollama ollama pull qwen2.5:3b
docker compose --profile ai exec ollama ollama pull nomic-embed-text
```

### Environment variables

Each service has a mode, `local` for a container on your machine or `cloud` for a managed service, so you can mix them. To run online, set these:

| Service | Mode | Also set |
|---|---|---|
| Login (Clerk) | `AUTH_MODE=cloud`, `NEXT_PUBLIC_AUTH_MODE=cloud` | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` |
| MongoDB Atlas | `MONGODB_MODE=cloud` | `MONGODB_URI`, `MONGODB_DB_NAME` |
| Vectors in Atlas | `VECTOR_STORE=atlas` | Nothing more: it uses the MongoDB above |
| or in Qdrant Cloud | `VECTOR_STORE=qdrant`, `QDRANT_MODE=cloud` | `QDRANT_URL`, `QDRANT_API_KEY` |
| Neo4j Aura | `NEO4J_MODE=cloud` | `NEO4J_URI`, `NEO4J_USERNAME`, `NEO4J_PASSWORD` |
| Files in AWS S3 | `STORAGE_MODE=cloud` | `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_S3_BUCKET_NAME` |
| or in Backblaze B2 | `STORAGE_MODE=cloud` | The same four, and `AWS_S3_ENDPOINT` |
| AI (Gemini) | `AI_MODE=cloud` | `GEMINI_API_KEY` |

[`.env.example`](.env.example) lists the settings with comments, including the file size and per-user limits. Never commit `.env.local`, which holds your keys.

The [setup guide](docs/setup.md) covers managed cloud services, Clerk login, the variables and troubleshooting.

## Architecture

```mermaid
flowchart LR
    UI["Browser<br/>Dashboard<br/>Chat · Graph"] --> API["API routes<br/>check the session"]

    subgraph APP["Next.js server"]
        API -->|upload| ING["<b>Ingestion</b><br/>extract, chunk, embed,<br/>find entities"]
        API -->|question| CHAT["<b>Chat agent</b><br/>search, read,<br/>search again"]
        API -->|graph page| GT["<b>Graph tools</b><br/>cluster, compare,<br/>find topics"]
    end

    ING --> S3[("MinIO / S3<br/>original files")]
    ING --> MG[("MongoDB<br/>records and status")]
    ING --> QD[("Qdrant<br/>text and vectors")]
    CHAT --> QD
    ING --> N4[("Neo4j<br/>entities and links")]
    GT --> QD
    GT --> N4
```

Ingestion, chat and the graph tools all call the language model through [one client](#one-client-two-providers), which talks to Gemini or Ollama. It is left out of the diagram to keep it readable.

Each store has one job:

| Store | Holds | Why not just one database? |
|---|---|---|
| **MinIO / S3** | Original files, downloaded through links that expire after 10 minutes | Files never pass through the database |
| **MongoDB** | Document records, processing status, local accounts, rate limit counters, AI usage per user | Simple lookups by user; the record is the source of truth for what exists |
| **Qdrant**, or MongoDB Atlas | Chunk text and embeddings | Vector search filtered by user inside the query |
| **Neo4j** | Documents, chunks, entities, topics and their links | Following connections across documents |

A chunk has the same ID in Qdrant and Neo4j, so a search result and a graph node can be matched. Deleting a document clears its vectors, file and graph first and its MongoDB record last. If any of those fails, the document stays listed so it can be deleted again. Deleting an account does the same for all of its documents, then removes the login last.

### From upload to searchable

```mermaid
flowchart TB
    A["<b>Upload</b><br/>PDF, DOCX or TXT"] --> B["<b>Save</b><br/>file to MinIO / S3, record to MongoDB<br/>the browser gets its reply here"]
    B --> C["<b>Read and split</b><br/>150-word chunks, 50 words of overlap"]
    C --> D["<b>Index for search</b><br/>embed each chunk, store in Qdrant"]
    D --> E["<b>Build the graph</b><br/>find entities with the LLM, up to 600 words per call<br/>match them with existing names, store in Neo4j"]
    E --> F["<b>Completed</b><br/>the dashboard updates"]
```

The upload returns immediately and the rest runs in the background, while the dashboard checks the status every 3 seconds. The background work is a [Workflow](https://workflow-sdk.dev) (`workflows/process-document.ts`): a failed step is tried again, and a restart continues from the last finished step. Each document has at most one run at a time, and each user at most two documents in progress. If a document fails, or its run is lost, the dashboard says so and offers to try again. Search and entity extraction use different text sizes on purpose: small chunks make search more accurate, while extraction works better with more context and needs fewer LLM calls.

### From question to answer

```mermaid
sequenceDiagram
    actor U as User
    participant C as Chat API
    participant Q as Qdrant
    participant M as LLM

    U->>C: Question
    C->>Q: Search, top 10 for this user
    Q-->>C: Passages
    C->>M: Question and passages
    loop Gemini only, up to 6 rounds, while a fact is missing
        M-->>C: search_documents("Calder Bridge flood barrier cost")
        C->>Q: Search, top 5 for this user
        Q-->>C: More passages
        C->>M: New passages
    end
    M-->>C: Answer citing [Source n]
    C-->>U: Answer, sources and searches made
```

- **The first search always runs**, so simple questions usually need just one model call.
- **"Not found" has to be earned.** If the model is about to say the documents lack the answer without having searched again, it is made to search once first.
- **Ollama answers from the first search only**, because the agent's longer prompts overflow its default context window.
- **The user filter is part of the vector search**, for the model's own searches too. Other users' text is never a candidate, whatever the model asks for.

### Knowledge graph

![Knowledge graph of the four example documents, with the names they share and the topics found in them](images/knowledge-graph-overview.png)

| Stage | When | What it does |
|---|---|---|
| **Entity extraction** | Every upload | The LLM returns names with a type and confidence, plus relationships the text states. Each name is one node per user, shared by every document that mentions it |
| **Co-occurrence** | Every upload | Links names found in the same passage, weighted by confidence and how close together they appear |
| **Entity matching** | Every upload | Compares new names with existing ones by word overlap: `SAME_AS` above 0.8, `SIMILAR_TO` from 0.6 |
| **Clustering** | On demand | Links related names, such as "Woodward" and "Ralph Woodward", with at most 20 links of each kind per name |
| **Document similarity** | On demand | Links documents whose average embeddings have a cosine similarity above 0.7 |
| **Topics** | On demand | The LLM names topics across the collection, then documents are assigned to them |

The graph is for exploring, not for answering. I tested giving the agent a graph lookup tool: it used the tool for only 29 of 442 lookups and scored the same 59%, so chat uses text search alone.

### One client, two providers

Every LLM and embedding call goes through [`lib/ai/client.ts`](lib/ai/client.ts). Gemini and Ollama both accept requests in OpenAI's format, so one client library covers both and no OpenAI account is needed.

| Provider | Chat | Embeddings |
|---|---|---|
| Gemini | `gemini-3.5-flash-lite` | `gemini-embedding-001` |
| Ollama | `qwen2.5:3b` | `nomic-embed-text` |

Chat and embeddings can use different providers. Storage, databases and login work the same way: each has a `local` and a `cloud` mode set by one variable, and `npm run docker:up` starts only the containers you need.

### Design decisions

| Decision | Why | Cost |
|---|---|---|
| 150-word chunks | More accurate search, and prompts fit a local model | More vectors to store |
| Agent instead of one large search | Similar accuracy, but about half the tokens on simple questions | About twice the tokens on multi-step ones, and more variable response times |
| No graph in chat | It added nothing measurable | The graph has to earn its place through exploration |
| Agent loop written by hand | About 200 lines with no database imports, so the app and the evaluation run the same code | No framework features such as tracing |
| Processing inside the web app, as durable workflows | Nothing extra to deploy, and it carries on after a restart | Heavy uploads share the server with page requests |

## Security

- Every document, search, chat and graph route checks the session on the server, and searches, files and graph data are filtered by user.
- Local login uses Auth.js with bcrypt-hashed passwords. Clerk is available as the cloud option.
- Sign-in, chat, search, uploads and the graph tools are rate limited, and each user has a cap on documents, storage and daily questions.
- Uploads are limited by type and size (4.5 MB by default). The type is checked against the file's contents, Word files that unpack to more than 10 MB are refused, and file names are cleaned before storage.
- A Content-Security-Policy limits pages to this app and, with Clerk, its login service. Other sites can't embed the app.
- Automated tests check, against real databases, that one user can't read, search, download or delete another's documents.
- Images in model answers are not rendered, so a malicious document can't make the browser call another site.

## Limitations

- **Chat has no memory.** Each question is answered on its own, and conversations aren't saved.
- **Answers vary between runs.** The same multi-step question can succeed once and fail the next time.
- **The agent may guess more.** It declined 37% of the unanswerable test questions, against 50% for one search, though that is only 10 questions.
- **Scanned PDFs aren't supported**, since there is no text recognition (OCR).
- **Changing the embedding model** means deleting the stored vectors and uploading documents again.

## Development

```bash
npm run docker:atlas # only for the tests of Atlas Vector Search
npm test            # needs the databases running for the tests that keep users apart
npm run lint        # Biome
npm run build       # production build
npm run usage       # AI tokens and estimated cost per user
npm run eval -- retrieval --embed=ollama --split=test
npm run eval:agent -- --questions=multi --split=test --runs=3
```

```
app/            Pages and API routes (chat, documents, graph, search, upload, auth)
components/     Chat, documents, graph and shared UI
lib/
  ai/           Ingestion, embeddings, chat, agent, entities, topics, AI client
  db/           MongoDB, Qdrant and Neo4j access
  auth/         One interface over Auth.js and Clerk
  storage/      MinIO, S3 and Backblaze B2
eval/           Datasets, metrics, runners and saved results
public/         Static files, with the sample documents in examples/
docs/           Setup guide
```

**Built with** Next.js 15, React 19, TypeScript, Tailwind CSS 4, Three.js, GSAP, Lenis, Cytoscape.js, MongoDB, Qdrant, Neo4j, MinIO/S3, Auth.js/Clerk and Docker Compose.

The paper texture on the home page is from [Poly Haven](https://polyhaven.com/a/white_rough_plaster) (CC0).

<details>
<summary>More screenshots</summary>

| An example answer on the home page | How it works |
|---|---|
| ![An answer joined by coloured threads to the three passages it came from](images/landing-demo.png) | ![Three drawn steps: add your files, ask in your own words, check the passage](images/landing-steps.png) |

| Names shared between files | Sign up |
|---|---|
| ![Four files linked through the names they share](images/landing-features.png) | ![Sign up form](images/sign-up.png) |

| Sign in | |
|---|---|
| ![Sign in form](images/sign-in.png) | |

</details>

## Developer

**Kanugu Rajesh**: [GitHub](https://github.com/kanugurajesh), [LinkedIn](https://www.linkedin.com/in/kanugurajesh), [rajeshkanugu.work@gmail.com](mailto:rajeshkanugu.work@gmail.com)

## License

Copyright 2025-2026 Kanugu Rajesh. Licensed under the [Apache License 2.0](LICENSE).

You may use, change and share this project, including commercially. If you redistribute it or something built from it, keep the license, the copyright notices and the credit in [NOTICE](NOTICE), and state what you changed.

The evaluation questions in `eval/results` come from SQuAD 2.0 (CC BY-SA 4.0) and MuSiQue (CC BY 4.0) and keep those licenses. Both are credited in [eval/README.md](eval/README.md).
