# Architecture

goodbots is one process per install that owns one database and one workspace repository. You reach it through the web app, served by that process; agents reach the outside world through connections.

## Layers

| Workspace         | Owns                                                                                                                                  | Internal dependencies |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| `packages/domain` | Values, schemas and decisions that mean the same everywhere: projects, threads, rules, approvals                                      | None                  |
| `packages/core`   | Operations and the ports they need: run a turn, request an approval, record activity                                                  | Domain                |
| `packages/ui`     | The interface's theme, fonts and shadcn-svelte components, shared by the app and the website                                          | None                  |
| `adapters/*`      | One technology each (SQLite, git, a model provider, a connection), translated into core's ports, or a protocol that drives core (MCP) | Core, domain          |
| `apps/web`        | The process: picks adapters, runs agents and schedules, serves the interface, `/api` and `/mcp`                                       | Any                   |
| `apps/website`    | The public landing page: static Astro, served from Cloudflare                                                                         | None                  |

```text
apps/web ──► adapters/* ──► core ──► domain
```

Domain and core never import SQL, git, a model SDK or a provider's client.

## One process, one writer

- The server is the only writer of the database and the workspace. Every client goes through core in that process: the web app through remote functions, agents goodbots doesn't run through MCP at `/mcp`, the CLI and integrations through `/api`. `/mcp` and `/api` take the bearer token in `GOODBOTS_API_TOKEN`.
- Each thread runs one turn at a time. A message that arrives during a turn waits for it to end.
- A turn runs on when the page that sent it closes; it ends interrupted only when goodbots stops.
- Schedules live in the database and run inside the server.
- Connections sit behind ports, so one that needs its own process (a WhatsApp Web socket, a coding agent over ACP) can move out without changing core.

## Storage

Two stores, each holding what it is good at:

| Store             | Holds                                                                     | Why                                           |
| ----------------- | ------------------------------------------------------------------------- | --------------------------------------------- |
| Workspace (git)   | What you write: `agents/*.md`, `skills/`, memory notes                    | Diffs, review, rollback, optional GitHub sync |
| Database (SQLite) | What happens: projects, threads, messages, approvals, activity, schedules | Queries, transactions, one file to back up    |

- Every change to the workspace is a commit, made by the server with the actor and reason. An accepted proposal is a commit; going back is a revert.
- A thread records the commit it started on, so its activity shows which instructions an agent followed.
- Secrets live in neither store's history: API keys stay in the server's environment, and a ChatGPT sign-in's tokens in `data/chatgpt.json`, readable by you only.
- Every write that changes the install beyond the conversation (a project created, a thread started, an approval decided, a proposal accepted) appends to the activity log in the same transaction: who, what, why, and under which rule. Messages are their own record.
- Ids are a type prefix plus a UUIDv7 (`prj_…`), so an id says what it points to and sorts by creation time.
- `adapters/database-sqlite` defines the tables with drizzle and runs queries through `@effect/sql-sqlite-bun`. After changing its schema, generate the migration with drizzle-kit; migrations are append-only once on `main`.
- The database sits behind core's ports, so a Postgres adapter can replace SQLite without touching core. Queries stay portable so that move stays small: text ids, ISO timestamps, JSON as text, `ON CONFLICT` and `RETURNING`.

## Approvals

- An action that leaves the install passes a rule first: on its own, ask you, or never.
- An approval stores the exact action it allows. Approving it twice runs it once; it never expires.
