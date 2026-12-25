# Setup and troubleshooting

The short version is in the [README](../README.md#quick-start). This page covers every setting, both modes of each service, and common errors.

- [One Compose file, only what you need](#one-compose-file-only-what-you-need)
- [Environment variables](#environment-variables)
- [Services](#services)
- [Switching between local and cloud](#switching-between-local-and-cloud)
- [Production notes](#production-notes)
- [Troubleshooting](#troubleshooting)

## One Compose file, only what you need

All five backing services live in a single `docker-compose.yml`, each tagged with a [Compose profile](https://docs.docker.com/compose/how-tos/profiles/) (`mongodb`, `qdrant`, `neo4j`, `storage`, `ai`) matching its `*_MODE` variable. Running `docker compose up -d` with no profiles starts **nothing** — you activate only the services you're actually running locally.

Rather than tracking which profiles to pass by hand, `npm run docker:up` reads `.env.local`, checks each `*_MODE` variable, and starts (via `docker compose --profile <x> ... up -d`) only the containers whose mode is `local` — any service set to `cloud` is left alone:

```bash
npm run docker:up     # starts only the services whose *_MODE=local in .env.local
npm run docker:down   # stops the same set
```

For example, with `QDRANT_MODE=local` and everything else `cloud`, `npm run docker:up` runs the equivalent of `docker compose --profile qdrant up -d` — only the Qdrant container starts. You can still target profiles manually if you prefer: `docker compose --profile mongodb --profile qdrant up -d`.

`AUTH_MODE` is a sixth toggle following the same `local`/`cloud` convention, but it has **no Compose profile** — local auth is a library (Auth.js), not a service, so `npm run docker:up` never starts a container for it.

## Environment variables

Copy the example environment file and configure your services:

```bash
cp .env.example .env.local
```

Update `.env.local` with your service credentials:

```env
# Authentication
# Mode: "local" (self-hosted email/password via Auth.js, stored in MongoDB) | "cloud" (uses Clerk)
AUTH_MODE=local
NEXT_PUBLIC_AUTH_MODE=local
# Generate with: npx auth secret
AUTH_SECRET=generate_with_npx_auth_secret

# Clerk Authentication (used when AUTH_MODE=cloud)
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_your_key
CLERK_SECRET_KEY=sk_test_your_key
NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in
NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up

# MongoDB Configuration
# Mode: "local" (Docker Desktop, mongodb://localhost:27017/documind) | "cloud" (uses MONGODB_URI)
MONGODB_MODE=local
MONGODB_LOCAL_URI=mongodb://localhost:27017/documind
MONGODB_URI=mongodb+srv://user:password@your-cluster.mongodb.net/documind
MONGODB_DB_NAME=documind

# Where chunk text and vectors are kept: "qdrant" | "atlas" (in the MongoDB
# above, which must then be Atlas; the QDRANT_* settings are ignored)
VECTOR_STORE=qdrant

# Qdrant Vector Database
# Mode: "local" (Docker Desktop, http://localhost:6333) | "cloud" (uses QDRANT_URL + QDRANT_API_KEY)
QDRANT_MODE=local
QDRANT_URL=https://your-instance.cloud.qdrant.io:6333
QDRANT_API_KEY=your_qdrant_api_key

# Neo4j Graph Database
# Mode: "local" (Docker Desktop, bolt://localhost:7687) | "cloud" (uses NEO4J_URI + credentials)
NEO4J_MODE=local
NEO4J_LOCAL_PASSWORD=documind_local_dev
NEO4J_URI=neo4j+s://your-instance.databases.neo4j.io
NEO4J_USERNAME=neo4j
NEO4J_PASSWORD=your_neo4j_password

# File Storage
# Mode: "local" (Docker Desktop MinIO, http://localhost:9000) | "cloud" (AWS S3 or Backblaze B2)
STORAGE_MODE=local
STORAGE_LOCAL_ENDPOINT=http://localhost:9000
STORAGE_LOCAL_ACCESS_KEY=minioadmin
STORAGE_LOCAL_SECRET_KEY=minioadmin
STORAGE_LOCAL_BUCKET_NAME=documind

# AWS S3 or Backblaze B2 (used when STORAGE_MODE=cloud)
# For B2, also set AWS_S3_ENDPOINT, use the region in that address, and use a B2
# application key (not the master key) as the access key. Leave it out for AWS.
# AWS_S3_ENDPOINT=https://s3.us-east-005.backblazeb2.com
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=your_aws_access_key_id
AWS_SECRET_ACCESS_KEY=your_aws_secret_access_key
AWS_S3_BUCKET_NAME=your-bucket-name

# AI / LLM Configuration
# Mode: "local" (Docker Desktop Ollama, http://localhost:11434) | "cloud" (uses Gemini)
AI_MODE=local
# Optional: pick a provider per task instead of following AI_MODE
# (ollama | gemini)
# CHAT_PROVIDER=gemini
# EMBEDDING_PROVIDER=gemini
OLLAMA_BASE_URL=http://localhost:11434/v1
OLLAMA_CHAT_MODEL=qwen2.5:3b
OLLAMA_EMBEDDING_MODEL=nomic-embed-text

# Gemini API (used when a provider resolves to Gemini); one key covers both.
# Google may use free-tier content to improve its products: no private documents.
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_EMBEDDING_MODEL=gemini-embedding-001

# Must match the active embedding model's output size.
# Ollama nomic-embed-text = 768
# Gemini gemini-embedding-001 = 768 (requested at whatever size is set here)
# Changing this later does NOT resize what is stored: delete the Qdrant collection
# (or "document_chunks" in Atlas) and upload the documents again.
EMBEDDING_DIMENSIONS=768

# Application Configuration
NEXT_PUBLIC_APP_URL=http://localhost:3000
# Largest upload. Vercel refuses requests over 4.5 MB
MAX_FILE_SIZE_MB=4.5
# Words per chunk. Chosen by measurement: see eval/README.md before changing it
MAX_CHUNK_SIZE=150

# Limits per user. The daily limit resets at midnight UTC
MAX_DOCUMENTS_PER_USER=50
MAX_STORAGE_MB_PER_USER=100
MAX_QUESTIONS_PER_DAY=50
```

## Services

### MongoDB — Local or Cloud

MongoDB supports two modes controlled by `MONGODB_MODE` in `.env.local`.

**Local (Docker Desktop) — recommended for development:**

Set in `.env.local`:
```env
MONGODB_MODE=local
MONGODB_LOCAL_URI=mongodb://localhost:27017/documind
```
Then start the container (or `docker compose --profile mongodb up -d` directly):
```bash
npm run docker:up
```

**Cloud (MongoDB Atlas):**

1. Create a free cluster at [cloud.mongodb.com](https://cloud.mongodb.com)
2. Copy the connection string and add your IP to the access list

Set in `.env.local`:
```env
MONGODB_MODE=cloud
MONGODB_URI=mongodb+srv://user:password@your-cluster.mongodb.net/documind
```

### Qdrant — Local or Cloud

Qdrant supports two modes controlled by `QDRANT_MODE` in `.env.local`.

**Local (Docker Desktop) — recommended for development:**

Set in `.env.local`:
```env
QDRANT_MODE=local
```
Then start the container (or `docker compose --profile qdrant up -d` directly) and verify it's running:
```bash
npm run docker:up
curl http://localhost:6333/healthz
```

**Cloud (Qdrant Cloud):**

Qdrant asks for a credit card even for a free cluster. Without one, use [Atlas Vector Search](#atlas-vector-search-instead-of-qdrant-cloud).

1. Create a free cluster at [cloud.qdrant.io](https://cloud.qdrant.io)
2. Copy the cluster URL and API key

Set in `.env.local`:
```env
QDRANT_MODE=cloud
QDRANT_URL=https://your-instance.cloud.qdrant.io:6333
QDRANT_API_KEY=your_qdrant_api_key
```

### Atlas Vector Search, instead of Qdrant Cloud

MongoDB Atlas can hold the chunk text and vectors too, so an online setup needs one service less. Qdrant stays the default and the simplest choice for development.

Set in `.env.local`:
```env
MONGODB_MODE=cloud
MONGODB_URI=mongodb+srv://user:password@your-cluster.mongodb.net/documind
VECTOR_STORE=atlas
```
Then run `npm run db:init`, which creates the `document_chunks` collection and its search index, `chunk_vectors`. Building the index can take a minute or two.

- **It needs Atlas.** The plain MongoDB container can't search vectors. To try it locally, run `npm run docker:atlas`, which starts MongoDB's Atlas Local image on port 27018, and set `MONGODB_MODE=local` and `MONGODB_LOCAL_URI=mongodb://localhost:27018/documind?directConnection=true`. That container has no volume, so removing it deletes its data.
- **Free clusters hold 0.5 GB,** shared with the app's other data. See [Production notes](#production-notes) for how much fits.
- **Switching stores doesn't move the vectors.** Upload the documents again.
- Search compares the question with every chunk of the user, so results are the same as an exact search.

### Neo4j — Local or Cloud

Neo4j supports two modes controlled by `NEO4J_MODE` in `.env.local`.

**Local (Docker Desktop) — recommended for development:**

Set in `.env.local`:
```env
NEO4J_MODE=local
NEO4J_LOCAL_PASSWORD=documind_local_dev   # must match the neo4j service's NEO4J_AUTH in docker-compose.yml
```
Then start the container (or `docker compose --profile neo4j up -d` directly) and open the browser UI (login: `neo4j` / `documind_local_dev`):
```bash
npm run docker:up
# http://localhost:7474
```

> **Note:** On first login Neo4j may prompt you to change the default password. If you do, update `NEO4J_LOCAL_PASSWORD` to match and restart the dev server.

**Cloud (Neo4j Aura):**

1. Create a free instance at [console.neo4j.io](https://console.neo4j.io)
2. Copy the connection URI, username, and password

Set in `.env.local`:
```env
NEO4J_MODE=cloud
NEO4J_URI=neo4j+s://your-instance.databases.neo4j.io
NEO4J_USERNAME=neo4j
NEO4J_PASSWORD=your_neo4j_password
```

### File Storage — Local or Cloud

File storage supports two modes controlled by `STORAGE_MODE` in `.env.local`.

**Local (Docker Desktop MinIO) — recommended for development:**

Set in `.env.local`:
```env
STORAGE_MODE=local
STORAGE_LOCAL_ENDPOINT=http://localhost:9000
STORAGE_LOCAL_ACCESS_KEY=minioadmin
STORAGE_LOCAL_SECRET_KEY=minioadmin
STORAGE_LOCAL_BUCKET_NAME=documind
```
Then start the container (or `docker compose --profile storage up -d` directly) and open the browser console (login: `minioadmin` / `minioadmin`):
```bash
npm run docker:up
# http://localhost:9001
```
The bucket is created automatically on first run if it doesn't exist.

**Cloud (AWS S3):**

1. Create an S3 bucket in your AWS account
2. Create an IAM user/role that can read, write, delete and list files in that bucket (`s3:GetObject`, `s3:PutObject`, `s3:DeleteObject` and `s3:ListBucket`)

Set in `.env.local`:
```env
STORAGE_MODE=cloud
AWS_REGION=us-east-1
AWS_ACCESS_KEY_ID=your_aws_access_key_id
AWS_SECRET_ACCESS_KEY=your_aws_secret_access_key
AWS_S3_BUCKET_NAME=your-bucket-name
```

**Cloud (Backblaze B2):**

1. Create a private bucket in your B2 account, without Object Lock, which would stop files from being deleted. Its endpoint is shown with the bucket, such as `s3.us-east-005.backblazeb2.com`
2. Create an application key with read and write access to that bucket, and allow it to list all bucket names. The master key doesn't work with B2's S3-compatible API

Set in `.env.local`, with the region from the endpoint:
```env
STORAGE_MODE=cloud
AWS_S3_ENDPOINT=https://s3.us-east-005.backblazeb2.com
AWS_REGION=us-east-005
AWS_ACCESS_KEY_ID=your_b2_key_id
AWS_SECRET_ACCESS_KEY=your_b2_application_key
AWS_S3_BUCKET_NAME=your-bucket-name
```

B2 keeps old versions of files, so with `AWS_S3_ENDPOINT` set the app deletes every version of a file. Leave it unset for AWS S3. Files aren't moved when you switch: copy them to the new bucket under the same keys, or upload the documents again.

### AI Provider — Local or Cloud

Chat, embeddings, and entity/topic extraction all go through a single `openai` SDK client (`lib/ai/client.ts`) configured in `.env.local`: `AI_MODE` picks local or cloud, and `CHAT_PROVIDER` / `EMBEDDING_PROVIDER` optionally override it per task. Ollama and Gemini both expose an OpenAI-compatible API, so one SDK covers both and no OpenAI account is needed.

**Local (Docker Desktop Ollama) — recommended for development, no API costs:**

Set in `.env.local`:
```env
AI_MODE=local
OLLAMA_BASE_URL=http://localhost:11434/v1
OLLAMA_CHAT_MODEL=qwen2.5:3b
OLLAMA_EMBEDDING_MODEL=nomic-embed-text
EMBEDDING_DIMENSIONS=768
```
Then start the container (or `docker compose --profile ai up -d` directly) and pull a chat model and an embedding model — `npm run docker:up` doesn't pull models for you, since that's a one-time setup step:
```bash
npm run docker:up
docker compose --profile ai exec ollama ollama pull qwen2.5:3b
docker compose --profile ai exec ollama ollama pull nomic-embed-text
```

**Cloud (Gemini) — one free-tier key for chat and embeddings:**

1. Create an API key at [aistudio.google.com](https://aistudio.google.com)

Set in `.env.local`:
```env
AI_MODE=cloud
GEMINI_API_KEY=your_gemini_api_key
EMBEDDING_DIMENSIONS=768
```

`CHAT_PROVIDER` and `EMBEDDING_PROVIDER` override `AI_MODE` per task (`gemini` or `ollama`), so they can also be mixed, e.g. Gemini chat with local Ollama embeddings. Free-tier limits are per project and shown in AI Studio; Google may use free-tier content to improve its products, so don't upload private documents.

> **Note:** `EMBEDDING_DIMENSIONS` must match the active embedding model's output size and is only applied when the Qdrant collection (`documind_chunks`) is first created — it does **not** resize an existing collection. If you switch the embedding provider after documents have already been embedded, delete the `documind_chunks` collection in Qdrant and re-upload documents so vector dimensions stay consistent.

### Authentication — Local or Cloud

Authentication supports two modes controlled by `AUTH_MODE` (and its client-visible twin, `NEXT_PUBLIC_AUTH_MODE`) in `.env.local`. Unlike the other four toggles, local mode here is a **library, not a container** — [Auth.js](https://authjs.dev) (NextAuth v5) with a Credentials provider stores email/password accounts (bcrypt-hashed) in whichever MongoDB is already configured, so `npm run docker:up` has nothing extra to start for this one.

**Local (self-hosted email/password) — recommended for development, no external account needed:**

Generate a session secret once:
```bash
npx auth secret
```
This writes `AUTH_SECRET` into `.env.local` for you (or copy the printed value in manually).

Set in `.env.local`:
```env
AUTH_MODE=local
NEXT_PUBLIC_AUTH_MODE=local
AUTH_SECRET=your_generated_secret
```
Then visit `/sign-up` to create the first account — no email verification or password reset flow in local mode (matching the other local modes' zero-external-service approach). Accounts are stored in the `users` collection of the active MongoDB instance.

**Cloud (Clerk):**

1. Create a free application at [clerk.com](https://clerk.com)
2. Copy the publishable and secret keys

Set in `.env.local`:
```env
AUTH_MODE=cloud
NEXT_PUBLIC_AUTH_MODE=cloud
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_your_key
CLERK_SECRET_KEY=sk_test_your_key
```

> **Note:** `AUTH_MODE` changes what gets rendered client-side (sign-in/up forms, the header's account menu), so switching it requires a full rebuild/restart of the dev server — not just an env var reload — since `NEXT_PUBLIC_*` values are inlined into the client bundle at build time.

## Switching between local and cloud

To switch MongoDB, Qdrant, Neo4j, file storage, the AI provider, or authentication between local and cloud, update the mode variable(s) in `.env.local`, re-run `npm run docker:up` (it starts newly-local services and leaves the rest alone — run `npm run docker:down` first if you want to stop a container you just switched away from), and restart the dev server:

| Variable | `local` | `cloud` |
|---|---|---|
| `MONGODB_MODE` | Docker Desktop (`mongodb://localhost:27017`) | MongoDB Atlas (`MONGODB_URI`) |
| `QDRANT_MODE` | Docker Desktop (`http://localhost:6333`) | Qdrant Cloud (`QDRANT_URL` + `QDRANT_API_KEY`) |
| `NEO4J_MODE` | Docker Desktop (`bolt://localhost:7687`) | Neo4j Aura (`NEO4J_URI` + credentials) |
| `STORAGE_MODE` | Docker Desktop MinIO (`http://localhost:9000`) | AWS S3, or Backblaze B2 with `AWS_S3_ENDPOINT` (`AWS_S3_BUCKET_NAME` + credentials) |
| `AI_MODE` | Docker Desktop Ollama (`http://localhost:11434`) | Gemini (`GEMINI_API_KEY`) |
| `AUTH_MODE` (+ `NEXT_PUBLIC_AUTH_MODE`) | Self-hosted Auth.js (`AUTH_SECRET`, no container) | Clerk (`CLERK_SECRET_KEY` + publishable key) |

The default for all six is `cloud` when the variable is unset in code — the shipped `.env.example` sets each to `local` for a zero-config dev setup. Switching `AI_MODE` also changes the embedding model, so `EMBEDDING_DIMENSIONS` and the Qdrant collection must be kept in sync (see AI Provider above). `AUTH_MODE` is the only one of the six needing its `NEXT_PUBLIC_` twin kept in sync too, and the only one requiring a full restart rather than a hot env reload, since it changes what renders client-side.

## Production notes

> **Note:** With `AUTH_MODE=local`, a production build (`npm start`) outside Vercel also needs `AUTH_TRUST_HOST=true` in `.env.local`, otherwise Auth.js rejects sign-in with `UntrustedHost`. `npm run dev` doesn't.

- Local auth has no email verification or password reset. Add those, or use Clerk (`AUTH_MODE=cloud`), before opening the app to real users.
- With Clerk, turn off the setting that lets users delete their own accounts in the Clerk dashboard. That button, and deleting a user in the dashboard, only removes the login and leaves their documents behind. **Delete Account** in the app's user menu removes both.
- Use a strong, unique `AUTH_SECRET`, and change the default Neo4j and MinIO passwords if those containers are reachable from outside your machine.
- Sign-in and sign-up are limited by IP address, taken from the last entry of `X-Forwarded-For`. Vercel sets it. Elsewhere, run the app behind one reverse proxy that adds the client's address: with no proxy the address can be forged, and behind two (such as a CDN and nginx) all visitors would share one limit.
- Uploads are limited to 4.5 MB because Vercel refuses larger requests. On another host, raise `MAX_FILE_SIZE_MB` and `maxSizeKB` in `components/documents/DocumentUpload.tsx` together.
- Daily and storage limits per user are the `MAX_*_PER_USER` and `MAX_QUESTIONS_PER_DAY` variables. The hourly and per-minute limits are in `lib/limits.ts`. The daily limit resets at midnight UTC.
- Set a spending limit or budget alert on the Gemini account too, since the app only limits each user, not the total.
- Before the first start, and after each update, run `npm run db:init` with the production settings. It creates the database indexes, the Qdrant collection and the Neo4j constraints, and checks that the storage bucket exists. Repeating it is safe.
- Point your uptime monitor at `/api/health`. It answers 200 when the app can reach MongoDB, Qdrant, Neo4j and file storage, and 503 when it can't. The reason is only in the server's logs. It doesn't check the AI provider.
- Run `npm run usage` with the production settings to see the AI tokens and estimated cost per user and per task, by default for the last 30 days (`-- --days=7` for another period). Embedding tokens are estimated, since Gemini doesn't report them, and prices are in `lib/ai/prices.ts`. Records are deleted after 400 days, or with the account.
- In production the server logs one JSON object per line, with `level`, `time`, `message` and IDs or counts. Set an alert on `"level":"error"`. Logs never hold document text or questions.
- With `VECTOR_STORE=atlas` on a free Atlas cluster, storage runs out first: a chunk of 150 words takes about 4 to 5 KB, so 0.5 GB holds at most around 100,000 chunks for all users together. Lower `MAX_DOCUMENTS_PER_USER` and `MAX_STORAGE_MB_PER_USER` to match, and watch the storage chart in Atlas.
- `docker-compose.yml` is for development. Its passwords are public, so its ports only accept connections from the same machine.
- The security headers, in `lib/security-headers.ts`, are fixed when the app is built. Rebuild after changing `NEXT_PUBLIC_AUTH_MODE` or the Clerk publishable key.
- Documents are processed inside the web app after the upload response is sent, so the host must allow long-running requests. Processing carries on after a restart.

## Troubleshooting

### Authentication Errors

If sign-in/sign-up fails or protected routes won't load:

1. **"Configuration" error page or middleware crash on startup** — `AUTH_SECRET` is missing or empty. Generate one with `npx auth secret` and set it in `.env.local`, then restart the dev server.
2. **Signed in but immediately redirected to `/sign-in`** — usually a mismatch between the cookie the session was issued with and the current `AUTH_SECRET`/`AUTH_MODE`; sign out, clear cookies for `localhost:3000`, and sign in again.
3. **"An account with this email already exists" on sign-up** — expected; go to `/sign-in` instead. Local mode has no password reset flow (by design — see Authentication above), so a forgotten password currently means creating a new account or manually updating the `users` collection in MongoDB.
4. **Switched `AUTH_MODE` but UI didn't change** — `NEXT_PUBLIC_AUTH_MODE` is inlined into the client bundle at build time; a dev-server restart (or rebuild in production) is required, not just an env var edit.
5. **`next build` fails mentioning the Edge Runtime** — something in `middleware.ts`'s local-mode branch is reaching `auth.ts` instead of `auth.config.ts` (e.g. through an accidental import). `auth.ts`'s Credentials provider pulls in the MongoDB driver, which isn't Edge-compatible; `middleware.ts` must only ever import `auth.config.ts`.

### MongoDB Connection Errors

If you encounter connection errors with MongoDB:

1. **Switch to local mode** — set `MONGODB_MODE=local` in `.env.local`, then start the container:
   ```bash
   npm run docker:up
   ```
2. **Verify the container is healthy:**
   ```bash
   docker ps --filter name=mongodb
   ```
3. **Cloud mode issues** — check that `MONGODB_URI` is correct, includes the right credentials, and that your IP is on the Atlas access list
4. **After changing `MONGODB_MODE`**, restart the dev server — the client is initialized once per process

### Qdrant Connection Errors

If you encounter `ENOTFOUND` or `fetch failed` errors with Qdrant:

1. **Switch to local mode** — set `QDRANT_MODE=local` in `.env.local`, then start the container:
   ```bash
   npm run docker:up
   ```
2. **Verify the container is healthy:**
   ```bash
   curl http://localhost:6333/healthz
   ```
3. **Cloud mode issues** — check that `QDRANT_URL` and `QDRANT_API_KEY` are correct and the cluster is running at [cloud.qdrant.io](https://cloud.qdrant.io)
4. **After changing `QDRANT_MODE`**, restart the dev server — the client is initialized once per process

If chat or search quotes a document you deleted, or you deleted documents while Qdrant was down in an older version, check for leftover vectors:

```bash
npm run vectors:orphans              # list them
npm run vectors:orphans -- --delete  # remove them
```

### Atlas Vector Search Errors

1. **"The Atlas vector index isn't ready"** — run `npm run db:init` and wait for it to finish. `/api/health` answers 503 until then.
2. **An error about `$vectorSearch`, `listSearchIndexes` or search not being enabled** — the app is connected to a plain MongoDB server. Use Atlas, or `npm run docker:atlas`.
3. **"The Atlas vector index holds N-dimension vectors"** — the embedding size changed. Delete the `document_chunks` collection, run `npm run db:init` and upload the documents again.

### Neo4j Connection Errors

If you encounter connection errors with Neo4j:

1. **Switch to local mode** — set `NEO4J_MODE=local` in `.env.local`, then start the container:
   ```bash
   npm run docker:up
   ```
2. **Verify the container is healthy** — open `http://localhost:7474` in your browser (login: `neo4j` / `documind_local_dev`)
3. **Password mismatch** — if you changed the default password in the browser UI, update `NEO4J_LOCAL_PASSWORD` in `.env.local` to match
4. **Cloud mode issues** — verify `NEO4J_URI`, `NEO4J_USERNAME`, and `NEO4J_PASSWORD` match your Neo4j Aura instance
5. **After changing `NEO4J_MODE`**, restart the dev server

### File Storage Errors

If uploads or downloads fail with connection or credential errors:

1. **Switch to local mode** — set `STORAGE_MODE=local` in `.env.local`, then start the container:
   ```bash
   npm run docker:up
   ```
2. **Verify the container is healthy** — open `http://localhost:9001` in your browser (login: `minioadmin` / `minioadmin`)
3. **Cloud mode issues** — check that `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and `AWS_S3_BUCKET_NAME` are correct and the IAM user or B2 application key has read/write access to the bucket. For B2, `AWS_S3_ENDPOINT` must start with `https://` and contain the same region as `AWS_REGION`
4. **After changing `STORAGE_MODE`**, restart the dev server — the client is initialized once per process

### AI Provider Errors

If chat, embedding, or entity/topic extraction requests fail:

1. **Switch to local mode** — set `AI_MODE=local` in `.env.local`, start the container, and pull models:
   ```bash
   npm run docker:up
   docker compose --profile ai exec ollama ollama pull qwen2.5:3b
   docker compose --profile ai exec ollama ollama pull nomic-embed-text
   ```
2. **Verify Ollama is healthy:**
   ```bash
   curl http://localhost:11434/api/tags
   ```
3. **Cloud mode issues** — check that `GEMINI_API_KEY` is correct and has available quota
4. **Embedding dimension mismatch** — if you see Qdrant errors about vector size after switching `AI_MODE`, delete the `documind_chunks` Qdrant collection and re-upload documents (see AI Provider above)
5. **After changing `AI_MODE`**, restart the dev server — the client is initialized once per process

### Graph Visualization Issues

- **No Connections Visible**: Check that documents have been processed and entities extracted
- **Cluttered Graph**: Turn off "Show node names" for a cleaner view, or hover individual nodes/edges to reveal names on demand
- **Performance Issues**: Reduce max nodes limit in the filters panel
- **Layout Problems**: Use graph controls (fit to view, center, reset zoom) to optimize display
