import { Agents } from "@goodbots/core/agents";
import { Agent, AgentNotFound } from "@goodbots/domain/agent";
import { Array, Effect, FileSystem, Layer, Option, Path, Schema, String } from "effect";

export interface Options {
  /** The workspace folder; agents live in its `agents/` folder. */
  readonly folder: string;
}

class InvalidAgentFile extends Schema.TaggedError<
  InvalidAgentFile,
  { readonly brand: unique symbol }
>()("WorkspaceAgents.InvalidAgentFile", { file: Schema.String, cause: Schema.Defect() }) {}

const frontMatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

const decodeAgent = Schema.decodeUnknownEffect(Agent);

/**
 * `agents/<name>.md`: YAML front matter between `---` lines, with `id`, `name` and optionally `model`, `steps` and
 * `rules`, then the instructions.
 */
const parse = (file: string, content: string) =>
  Effect.gen(function* () {
    const [, header = "", body = ""] = yield* Effect.fromOption(
      Option.fromNullishOr(frontMatter.exec(content)),
    );

    const fields = yield* Effect.try(() => Bun.YAML.parse(header));
    const agent = yield* decodeAgent(fields);

    return { agent, instructions: String.trim(body) };
  }).pipe(Effect.mapError((cause) => new InvalidAgentFile({ file, cause })));

/**
 * Agents read from the workspace on every call, so an edit applies to the next turn. Without an
 * `agents/` folder there are none. They are also read once at start, so an unreadable folder stops goodbots there
 * instead of failing every page.
 * A file that can't be read or doesn't parse is skipped with a warning; when two files share an id, the first by name wins.
 */
export const layer = (options: Options) =>
  Layer.effect(
    Agents.Service,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const folder = path.join(options.folder, "agents");

      const readAll = Effect.gen(function* () {
        const names = yield* fileSystem.readDirectory(folder).pipe(
          Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed([])),
          Effect.orDie,
        );

        // A name that starts with a dot is an editor's own file, such as the lock Emacs keeps beside one you edit.
        const files = Array.sort(
          Array.filter(names, (name) => name.endsWith(".md") && !name.startsWith(".")),
          String.Order,
        );

        const parsed = yield* Effect.forEach(files, (file) =>
          fileSystem.readFileString(path.join(folder, file)).pipe(
            // A folder, a link to nowhere, or a file your editor replaced since the folder was listed.
            Effect.tapError((error) =>
              Effect.logWarning(`Skipping agents/${file}: it can't be read`, error),
            ),
            Effect.flatMap((content) =>
              parse(file, content).pipe(
                Effect.tapError((error) =>
                  Effect.logWarning(`Skipping agents/${error.file}: it doesn't parse`, error.cause),
                ),
              ),
            ),
            Effect.option,
          ),
        );

        return Array.dedupeWith(Array.getSomes(parsed), (a, b) => a.agent.id === b.agent.id);
      });

      const atStart = yield* readAll;
      const names = Array.map(atStart, ({ agent }) => agent.name);

      yield* Effect.logInfo(
        `Workspace ${options.folder}, agents: ${Array.join(names, ", ") || "none"}`,
      );

      return Agents.Service.of({
        folder,
        list: Effect.map(
          readAll,
          Array.map(({ agent }) => agent),
        ).pipe(Effect.withSpan("Agents.list")),
        get: (agentId) =>
          Effect.flatMap(readAll, (all) =>
            Effect.mapError(
              Effect.fromOption(Array.findFirst(all, ({ agent }) => agent.id === agentId)),
              () => new AgentNotFound({ agentId }),
            ),
          ).pipe(Effect.withSpan("Agents.get")),
      });
    }),
  );

export * as WorkspaceAgents from "./agents.ts";
