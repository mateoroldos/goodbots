# goodbots

Read [VISION.md](VISION.md) for purpose and scope before adding a concept, screen or connection, and [ARCHITECTURE.md](ARCHITECTURE.md) before changing package boundaries or storage.

Write code, docs and UI copy in English. Use the vision's names for concepts (Project, Agent, Thread, Connection, Rule, Approval, Proposal, Activity), never synonyms.

## Commands

- `mise run setup`: install bun and dependencies.
- `bun run check`: format, lint, knip, types, tests. Run it before landing.
- `bun run format`, `bun run lint:fix`: apply fixes.

Before writing Effect code, read `node_modules/effect/AGENTS.md` and use the installed `node_modules/effect/src` to confirm APIs. This project uses Effect 4.2, whose APIs differ from v3.

## Commits

Each commit is one logical step with a Conventional Commit message.
