import { Agents } from "@goodbots/core/agents";
import { ThreadTools } from "@goodbots/core/thread-tools";
import type { AgentDraft } from "@goodbots/domain/agent";
import { Agent, AgentId, AgentIdTaken, AgentNotFound } from "@goodbots/domain/agent";
import { defaultKey } from "@goodbots/domain/rule";
import {
  Array,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Record,
  Ref,
  Result,
  Schema,
  String,
  Struct,
} from "effect";
import { constants, open } from "node:fs/promises";
import { stringify } from "yaml";
import { WorkspaceFace } from "./face.ts";

export interface Options {
  /** The workspace folder; agents live in its `agents/` folder. */
  readonly folder: string;
}

class InvalidAgentFile extends Schema.TaggedError<
  InvalidAgentFile,
  { readonly brand: unique symbol }
>()("WorkspaceAgents.InvalidAgentFile", { file: Schema.String, cause: Schema.Defect() }) {}

/** The history holds text: a larger file is left out of it, so the agent reader leaves it out too. */
export const maxBytes = 1024 * 1024;

/** Why the reader leaves a file in `agents/` out. */
class Skipped extends Schema.TaggedError<Skipped, { readonly brand: unique symbol }>()(
  "WorkspaceAgents.Skipped",
  { why: Schema.String, cause: Schema.optionalKey(Schema.Defect()) },
) {}

const isAgentId = Schema.decodeUnknownEffect(AgentId);

const idRule =
  "its name isn't an agent id: lowercase letters and digits, in words joined by single dashes, such as trip-planner.md";

const notPlain = "an agent is a plain file of at most 1 MiB, not a link or a folder";

/**
 * The text of the file at `target`, when a version can hold it as read: a plain file, itself and not a link to one, of
 * at most 1 MiB. The file is opened once, without following a link or waiting on a pipe, and what was opened is what
 * is checked and read, so a file swapped or grown meanwhile is never read past the cap.
 */
const readPlain = (target: string) =>
  Effect.acquireUseRelease(
    Effect.tryPromise({
      try: () => open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK),
      catch: (cause) =>
        new Skipped(
          cause instanceof Error && "code" in cause && cause.code === "ELOOP"
            ? { why: notPlain }
            : { why: "it can't be read", cause },
        ),
    }),
    (handle) =>
      Effect.tryPromise({
        try: async () => {
          const info = await handle.stat();
          const buffer = Buffer.alloc(Math.min(info.size, maxBytes) + 1);
          let length = 0;

          while (info.isFile() && length < buffer.length) {
            const { bytesRead } = await handle.read(buffer, length, buffer.length - length);

            if (bytesRead === 0) {
              break;
            }

            length += bytesRead;
          }

          return info.isFile() && length <= maxBytes && length <= info.size
            ? Option.some(buffer.toString("utf8", 0, length))
            : Option.none();
        },
        catch: (cause) => new Skipped({ why: "it can't be read", cause }),
      }),
    (handle) => Effect.promise(() => handle.close()),
  ).pipe(
    Effect.flatMap(Effect.fromOption),
    Effect.catchTag("NoSuchElementError", () => Effect.fail(new Skipped({ why: notPlain }))),
  );

const frontMatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

/** The file names the agent, so its front matter holds the rest. A face is read on its own, as far as it can be. */
const decodeFields = Schema.decodeUnknownEffect(Agent.mapFields(Struct.omit(["id", "face"])));

const decodeFace = Schema.decodeUnknownEffect(
  Schema.Struct({ face: Schema.optionalKey(Schema.Unknown) }),
);

/**
 * `agents/<id>.md`: YAML front matter between `---` lines, with `name` and optionally `face`, `model`, `steps` and
 * `rules`, then the instructions. `faults` is what its face says that goodbots can't draw.
 */
const parse = (file: string, id: AgentId, content: string) =>
  Effect.gen(function* () {
    const [, header = "", body = ""] = yield* Effect.fromOption(
      Option.fromNullishOr(frontMatter.exec(content)),
    );

    const fields = yield* Effect.try(() => Bun.YAML.parse(header));
    const { face, faults } = WorkspaceFace.parse((yield* decodeFace(fields)).face);
    const agent: Agent = { id, ...(yield* decodeFields(fields)), ...(face && { face }) };

    return { agent, instructions: String.trim(body), faults };
  }).pipe(Effect.mapError((cause) => new InvalidAgentFile({ file, cause })));

/** A new agent's file, which `parse` reads back as `draft`. */
const written = ({ name, face, instructions }: AgentDraft) =>
  `---\n${stringify({ name, ...(face && { face }) }, { lineWidth: 0 })}---\n\n${String.trim(instructions)}\n`;

/**
 * What the reader reads in `workspace`: each `agents/<id>.md` whose name doesn't start with a dot and is an `AgentId`,
 * that is a plain file a version can hold and that parses, in order of name; and each file it skips, with the reason.
 * History asks the same question, so a version is judged by the files that were read.
 */
export const read = Effect.fnUntraced(function* (workspace: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = path.join(workspace, "agents");

  const names = yield* fileSystem.readDirectory(folder).pipe(
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed([])),
    Effect.orDie,
  );

  // A version holds a linked folder as the link, never as the files it leads to.
  const isLink = yield* fileSystem.lstat(folder).pipe(
    Effect.map(({ type }) => type === "SymbolicLink"),
    Effect.orElseSucceed(() => false),
  );

  if (isLink) {
    return {
      agents: [],
      skipped: [
        {
          file: "agents",
          why: "it is a link, and must be a folder, so no agents are read",
          cause: undefined,
        },
      ],
    };
  }

  // The lock Emacs keeps beside a file you edit starts with `.#`, and comes and goes without a word.
  const files = Array.sort(
    Array.filter(names, (name) => name.endsWith(".md") && !name.startsWith(".#")),
    String.Order,
  );

  const [agents, skipped] = yield* Effect.partition(files, (name) =>
    Effect.gen(function* () {
      if (name.startsWith(".")) {
        return yield* new Skipped({ why: "its name starts with a dot" });
      }

      const id = yield* Effect.mapError(
        isAgentId(name.slice(0, -".md".length)),
        () => new Skipped({ why: idRule }),
      );

      const content = yield* readPlain(path.join(folder, name));

      return yield* Effect.mapError(
        parse(name, id, content),
        ({ cause }) => new Skipped({ why: "it doesn't parse", cause }),
      );
    }).pipe(
      Effect.map((parsed) => ({ ...parsed, file: `agents/${name}` })),
      Effect.mapError(({ why, cause }) => ({ file: `agents/${name}`, why, cause })),
    ),
  );

  return { agents, skipped };
});

/** What is wrong with a rule for a name that isn't a tool's. */
export const noTool = "no tool has this name, so it does nothing";

/**
 * Agents read from the workspace on every call, so an edit applies to the next turn. Without an
 * `agents/` folder there are none. They are also read once at start, so an unreadable folder stops goodbots there
 * instead of failing every page.
 * A file a version can't hold, that can't be read or that doesn't parse is skipped with a warning, and so is a whole
 * `agents/` that is a link, and a file whose name isn't an agent id. A rule for a name no tool has, and a part of a face
 * goodbots can't draw, are warnings too, logged when those change.
 */
export const layer = (options: Options) =>
  Layer.effect(
    Agents.Service,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const folder = path.join(options.folder, "agents");
      const logged = yield* Ref.make("");

      const readAll = Effect.gen(function* () {
        const { agents, skipped } = yield* read(options.folder).pipe(
          Effect.provideService(FileSystem.FileSystem, fileSystem),
          Effect.provideService(Path.Path, path),
        );

        yield* Effect.forEach(skipped, ({ file, why, cause }) =>
          cause === undefined
            ? Effect.logWarning(`Skipping ${file}: ${why}`)
            : Effect.logWarning(`Skipping ${file}: ${why}`, cause),
        );

        const lines = Array.join(
          Array.flatMap(agents, ({ agent, file, faults }) => [
            ...Array.filterMap(Record.keys(agent.rules ?? {}), (tool) =>
              tool === defaultKey || ThreadTools.allNames.has(tool)
                ? Result.failVoid
                : Result.succeed(`${file}, rules.${tool}: ${noTool}`),
            ),
            ...Array.map(faults, (fault) => `${file}, ${fault}`),
          ]),
          "\n",
        );

        if (lines !== (yield* Ref.getAndSet(logged, lines)) && lines !== "") {
          yield* Effect.logWarning(lines);
        }

        return agents;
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
        create: Effect.fn("Agents.create")(function* (agentId, draft) {
          yield* Effect.orDie(fileSystem.makeDirectory(folder, { recursive: true }));

          const file = path.join(folder, `${agentId}.md`);

          // `wx` fails on any file of this name, one goodbots can't read included.
          yield* fileSystem.writeFileString(file, written(draft), { flag: "wx" }).pipe(
            Effect.catchReason("PlatformError", "AlreadyExists", () =>
              Effect.fail(new AgentIdTaken({ agentId })),
            ),
            // A write cut short, by a full disk, leaves half an agent behind.
            Effect.catchTag("PlatformError", (error) =>
              Effect.andThen(Effect.ignore(fileSystem.remove(file)), Effect.die(error)),
            ),
          );
        }),
      });
    }),
  );

export * as WorkspaceAgents from "./agents.ts";
