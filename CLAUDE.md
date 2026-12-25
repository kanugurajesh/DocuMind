# Documind

See `README.md` for the architecture and `docs/setup.md` for configuration.

## Commands
- Install with `npm install --legacy-peer-deps`
- Before finishing a change, run `npm test`, `npm run lint` and `npm run build`
- Add every new test file to the `test` script in `package.json`, or it won't run

## Rules
- Filter by `userId` in every MongoDB, Qdrant and Neo4j query a user can trigger. Take it from the session, never from the request.
- Reach vectors only through `lib/db/vectors.ts`, and keep both Qdrant and Atlas (`VECTOR_STORE`) working.
- `middleware.ts` must import `auth.config.ts`, never `auth.ts`, which breaks the Edge build.
- Make all LLM and embedding calls through `lib/ai/client.ts`, and keep both Gemini and Ollama working.
- Never change a stored document's `filename`: it is part of the storage key. Change `originalName` instead.
- Chunk size and agent behaviour were chosen by measurement. Rerun the evals (`eval/README.md`) before changing them.
- Changing the embedding model means deleting the Qdrant collection (or `document_chunks` in Atlas) and uploading documents again.
- Don't log document text.
