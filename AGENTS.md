# goodbots

Read [VISION.md](VISION.md) for purpose and scope before adding a concept, screen or connection, [ARCHITECTURE.md](ARCHITECTURE.md) before changing package boundaries or storage, and [DESIGN.md](DESIGN.md) before changing anything a user sees.

Write code, docs and UI copy in English. Use the vision's names for concepts (Project, Board, Task, Link, Agent, Thread, Schedule, Model, Tool, Connection, Channel, Rule, Approval, Proposal, Version, Activity), never synonyms.

## Commands

- `mise run setup`: install bun and dependencies.
- `bun run check`: format, lint, knip, types, tests. Run it before landing.
- `bun run dev`: the web app with core in-process, on `data/`. Delete `data/workspace` to start its workspace over; `bun run dev:agent` copies the example agent into it.
- `bun run dev:offline`: the built web app against a stand-in model on this machine, with its files in a scratch folder.
- `bun run format`, `bun run lint:fix`: apply fixes.

Before writing Effect code, read `packages/core/node_modules/effect/AGENTS.md` and confirm APIs in that package's `src`. This project uses Effect 4.2, whose APIs differ from v3.

Before writing Svelte or a remote function, `curl` https://svelte.dev/docs/svelte/best-practices.md or https://svelte.dev/docs/kit/remote-functions.md. Where they differ from Patterns below, Patterns win.

## Patterns

- A module in core or an adapter ends with `export * as ThreadStore from "./thread-store.ts"`; inside it, roles are `Interface`, `Service`, `layer`. Callers import `{ ThreadStore }` and write `ThreadStore.Service`.
- Ports live in core, one per aggregate (`ProjectStore`, `ThreadStore`); a child entity lives in its parent's store. An adapter exports one layer that hides its clients. A port to what goodbots doesn't own, the workspace's agents or the model providers, is named for what it gives (`Agents`, `Models`) and has no layer in core.
- Errors a client can act on (`ThreadNotFound`) live in domain with `httpApiStatus`. Storage and decode failures are defects inside the adapter, so ports carry domain errors only.
- Ids come from the id schema: `ThreadId.fromUuid(yield* random.uuidV7())`. Build values with `Thread.make`; decode only at trust boundaries (HTTP, rows, files).
- A write that changes the install beyond the conversation takes an `Attribution` (who did it); the store builds the `Activity` with a domain constructor (`threadStarted`) and writes both together.
- A rule the architecture states lives in a core service, never in a handler: `Threads` runs one turn per thread.
- Work that must outlive the request that started it runs in a fiber its core service owns (`FiberMap` in the service's Layer), so the runtime's `dispose` interrupts it: `Threads` runs each turn this way. Such a fiber logs its own defects with their cause: Effect logs nothing when a forked fiber dies.
- A setting has one home, by the table in ARCHITECTURE.md. One you'd want in a diff lives in `goodbots.yaml` and gets no environment variable: add its field to `Settings` in domain and to `parse` in `adapters/workspace/src/settings.ts`, where a value it can't use becomes a warning, never an error. A turn takes the settings `readAgent` read with its agent; it doesn't ask `Settings` again.
- goodbots has no installs to protect until its first release: write no column default, fallback, shim, comment or test for data made before a change. Change the stored shape outright, generate its migration, and tell the user when their dev database must be deleted.
- `apps/web` is the server. `src/lib/server/core.ts` only composes Layers; each Layer reads its own config (`SqliteDatabase.layerConfig`). The `init` hook builds one runtime from it; a dev reload replaces it, never adds a second.
- `hooks.server.ts` owns what applies to every request: the Host check, the check that you are signed in (`Gate` lists the few paths that need no device; `event.locals.device` is the one that asks), and `handleError`, which gives a defect an incident id in the log and in the error message. Expected errors never reach it.
- Pages reach core only through remote functions in `src/lib/<feature>/<feature>.remote.ts`, each one core call through `CoreRuntime.run`, which stops the call when its request ends, or one core stream through `CoreRuntime.live` for a `query.live`, which follows a dev reload onto the next runtime. It returns plain values (no `DateTime`, no classes) and maps every expected error: an outcome the page branches on becomes a `Schema.TaggedUnion` value, a bad field becomes `invalid`, anything else becomes `error(status, message)`. A form refreshes the plain queries it changes in its own response (`listThreads().refresh()`); a live query needs nothing.
- A `query.live` takes no argument, so a tab holds one connection for it: Kit closes a live query's connection only once the browser collects it (sveltejs/kit#16422), and a browser allows six per address. A page about one item reads it with a plain query and refreshes it when a tab-wide live query shows it changed, as the thread page does with `followInstall`'s revisions; what activity records, such as what waits on you, refreshes on its activity count (`afterActivity`), what says how a connection stands on each try too (`afterTries`), what says how your chat in a channel stands on its bot (`afterBot`), and what comes with a message on each turn (`afterTurns`).
- Style with Tailwind utilities on shadcn-svelte's tokens (`bg-muted`, `text-muted-foreground`); a `<style>` block only for what utilities cannot express. The theme, fonts and components live in `packages/ui` (`@goodbots/ui`); an app's CSS starts with `@import "@goodbots/ui/theme.css"`. Add a component with `bunx shadcn-svelte@1.8.2 add <name> -y -o` in `packages/ui` (without `-o` it stops to ask about shared components such as `button`), then check that existing components are unchanged and put back any version it loosened (`catalog:` or the exact pin); `src/ui` stays as generated. Import components from `@goodbots/ui/ui/<name>` by their prefixed names (`MessageScrollerItem`), never `* as`.
- oxlint checks TypeScript and Svelte `<script>`; ESLint (`apps/web/eslint.config.ts`) checks only what oxlint cannot read, Svelte markup.
- `apps/website` is the static Astro landing page with Svelte islands, styled the same way from `@goodbots/ui`. CI deploys it to Cloudflare from main (`.github/workflows/deploy.yml` runs Alchemy's `alchemy.run.ts`).
- oxlint also checks Astro frontmatter; ESLint (`apps/website/eslint.config.ts`) checks Svelte and Astro markup there.
- A package used in more than one workspace takes its version from the root `package.json` `catalog` (`"vite": "catalog:"`). The root's own `typescript` is a different version, and stays its own.
- Workspace packages are bundled into the server build, which must run without the repo beside it: bring a package's files into the code (`import.meta.glob` with `?raw`, as `Drizzle` does with migrations), never read them by path. In `apps/web`, a package from npm is a `devDependency`: the Bun adapter leaves `dependencies` out of the build, and Bun then downloads them as the server starts.
- Prove what a user sees on `bun run dev:offline`, never `bun run dev`: it can't reach a provider. Open the link it prints and press Sign in; the command it prints makes another. A message line `call <Tool> {json}` makes the stand-in call that tool, and `curl` writes to its stand-in Telegram, breaks it and presses its buttons (`adapters/telegram/src/stand-in.ts`); stop it with the `kill` it prints.
- Each behaviour has one owning test. A test lives beside the code whose behaviour it owns. It goes to `packages/testing` only when that package can't import what the test needs: a core service needs a real store, or two adapters meet. Tests that need a store run on SQLite `:memory:`. No in-memory fakes of our own stores; swap Layers, never mock modules. A rule over many inputs is an `it.effect.prop`.

## Commits

Each commit is one logical step with a Conventional Commit message.

## Releases

A release is a pull request, then a button.

- The pull request raises `version` in the root `package.json` and adds `## <version>` with its notes at the top of `CHANGELOG.md`: up to five lines for someone who runs goodbots, "Before you update" first when they have something to do.
- Raise the last number for fixes, `0.1.1`, and the middle one when someone has to read the notes before updating, `0.2.0`.
- Once it is merged and main's CI has passed, the user presses Run workflow on [Release](https://github.com/mateoroldos/goodbots/actions/workflows/release.yml). Never press it yourself.
