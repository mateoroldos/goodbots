# goodbots

Read [VISION.md](VISION.md) for purpose and scope before adding a concept, screen or connection, and [ARCHITECTURE.md](ARCHITECTURE.md) before changing package boundaries or storage.

Write code, docs and UI copy in English. Use the vision's names for concepts (Project, Agent, Thread, Connection, Rule, Approval, Proposal, Activity), never synonyms.

## Commands

- `mise run setup`: install bun and dependencies.
- `bun run check`: format, lint, knip, types, tests. Run it before landing.
- `bun run format`, `bun run lint:fix`: apply fixes.
- `bun run dev`: the server and the web app, with `ANTHROPIC_API_KEY` set for turns to answer.

After changing `adapters/database-sqlite/src/schema.ts`, run `bun run db:generate` there and commit the generated `drizzle/` folder. Migrations are append-only once on `main`.

Before writing Effect code, read `packages/core/node_modules/effect/AGENTS.md` and confirm APIs in that package's `src`. This project uses Effect 4.2, whose APIs differ from v3.

## Patterns

- A module in core or an adapter ends with `export * as ThreadStore from "./thread-store.ts"`; inside it, roles are `Interface`, `Service`, `layer`. Callers import `{ ThreadStore }` and write `ThreadStore.Service`.
- Ports live in core, one per aggregate (`ProjectStore`, `ThreadStore`); a child entity lives in its parent's store. An adapter exports one layer that hides its clients.
- Errors a client can act on (`ThreadNotFound`) live in domain with `httpApiStatus`. Storage and decode failures are defects inside the adapter, so ports carry domain errors only.
- Ids come from the id schema: `ThreadId.fromUuid(yield* random.uuidV7())`. Build values with `Thread.make`; decode only at trust boundaries (HTTP, rows, files).
- A write that changes the install beyond the conversation takes an `Attribution` (who did it); the store builds the `Activity` with a domain constructor (`threadStarted`) and writes both together.
- A rule the architecture states lives in a core service, never in a handler: `Threads` runs one turn per thread.
- `apps/server/src/main.ts` only composes Layers; each Layer reads its own config (`SqliteDatabase.layerConfig`). Handlers live in one file per API group under `apps/server/src/http/` and call one core method.
- Each behaviour has one owning test. Tests that need core and an adapter live in `packages/testing` and run on SQLite `:memory:`: stores in `database.test.ts`. HTTP status mapping is tested in `apps/server/src/http/*.test.ts` with `HttpApiTest`. No in-memory fakes of our own stores; swap Layers, never mock modules. A rule over many inputs is an `it.effect.prop`.

## Commits

Each commit is one logical step with a Conventional Commit message.
