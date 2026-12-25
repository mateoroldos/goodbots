import type { Asked, Described, NoTool } from "@goodbots/tool/messages";
import { ProgramVariables } from "@goodbots/core/program-variables";
import { ByteSize, Effect, Fiber, Option, Path, Ref, Schema, Stream } from "effect";
import type { Duration } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

/** The fields of each reply the runner has, so that none it can say is missing here. */
type Fields<Said extends { readonly _tag: string }> = {
  readonly [Tag in Said["_tag"]]: Schema.Struct.Fields;
};

const noTool = {
  MissingPackage: { name: Schema.String, isListed: Schema.Boolean },
  Refused: { why: Schema.String, fix: Schema.String },
} satisfies Fields<NoTool>;

const Description = Schema.TaggedUnion({
  Described: {
    description: Schema.String,
    parameters: Schema.Record(Schema.String, Schema.Unknown),
    readOnly: Schema.Boolean,
    secrets: Schema.Array(Schema.String),
  },
  ...noTool,
} satisfies Fields<Described | NoTool>) satisfies Schema.Schema<Described | NoTool>;

/** A tool can write where the runner does, so each line is decoded, and any other is passed over. */
const decodeDescription = Schema.decodeResult(Schema.fromJsonString(Description));

const encodeRequest = (request: Asked) => new TextEncoder().encode(JSON.stringify(request));

/** Why a tool file gives no tool. */
export const Unreadable = Schema.TaggedUnion({
  ...noTool,
  TookTooLong: {},
  /** It ended the process as it loaded. `printed` is what it said before. */
  Stopped: { printed: Schema.String },
});

export type Unreadable = typeof Unreadable.Type;

/** How long a file may take to say what it is. */
export const toDescribe = "10 seconds";

/** How long the process has to end, once asked, before it is killed. */
const toEnd = "1 second";

/** How long its reply has to arrive once it ended: a program it started can hold the way open. */
const toReply = "1 second";

/** The same for what it printed, which an answer doesn't wait for. */
const toPrint = "100 millis";

/** How much of what a tool prints is kept, in characters. */
const mostPrinted = 64_000;

/** The most the runner's reply can take. Past it, there is no reply. */
const mostReplied = ByteSize.mebibytes(8);

/** Runs the files of `folder`, a workspace's `tools/` that `ToolsFolder.prepare` made ready. */
export const make = Effect.fnUntraced(function* (folder: string) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const path = yield* Path.Path;

  const env = yield* ProgramVariables.current;

  /**
   * Runs `request` in a process of its own, for up to `limit`, until it replies or ends. Whatever the file left running
   * in the same process group ends with it.
   */
  const run = Effect.fnUntraced(
    function* (request: Asked, limit: Duration.Input) {
      const printed = yield* Ref.make("");

      const child = yield* spawner.spawn(
        ChildProcess.make(
          process.execPath,
          [
            "--no-env-file",
            "--no-install",
            // A bunfig.toml in the folder could stop every tool, or run code in each.
            "--config=/dev/null",
            path.join(folder, "node_modules/goodbots/runner.ts"),
          ],
          {
            cwd: folder,
            env,
            stdin: Stream.make(encodeRequest(request)),
            additionalFds: { fd3: { type: "output" } },
            forceKillAfter: toEnd,
          },
        ),
      );

      const replying = yield* Stream.limitBytes(
        child.getOutputFd(3),
        mostReplied,
        () => Stream.empty,
      ).pipe(
        Stream.decodeText(),
        Stream.splitLines,
        Stream.filterMap((line) => decodeDescription(line)),
        Stream.runHead,
        Effect.orElseSucceed(() => Option.none<typeof Description.Type>()),
        Effect.forkScoped,
      );

      const printing = yield* child.all.pipe(
        Stream.decodeText(),
        Stream.runForEach((text) =>
          // Read to the end, so a tool that prints more isn't held up.
          Ref.update(printed, (kept) => kept + text.slice(0, mostPrinted - kept.length)),
        ),
        Effect.forkScoped,
      );

      const settled = yield* Effect.raceFirst(Fiber.await(replying), child.exitStatus).pipe(
        Effect.timeoutOption(limit),
      );

      const inTime = Option.isSome(settled);

      const reply = inTime
        ? Option.flatten(yield* Effect.timeoutOption(Fiber.join(replying), toReply))
        : Option.none<typeof Description.Type>();

      if (inTime) {
        yield* Effect.timeoutOption(Fiber.await(printing), toPrint);
      }

      return { reply, inTime, printed: yield* Ref.get(printed) };
    },
    Effect.scoped,
    Effect.orDie,
  );

  /** What `file`, a file of the folder, says it is. */
  const describe = Effect.fn("ToolProcess.describe")(function* (
    file: string,
  ): Effect.fn.Return<Described, Unreadable> {
    const { reply, inTime, printed } = yield* run({ file: path.join(folder, file) }, toDescribe);

    if (Option.isNone(reply)) {
      return yield* Effect.fail(
        inTime ? Unreadable.cases.Stopped.make({ printed }) : Unreadable.cases.TookTooLong.make({}),
      );
    }

    return yield* Description.guards.Described(reply.value)
      ? Effect.succeed(reply.value)
      : Effect.fail(reply.value);
  });

  return { describe };
});

export * as ToolProcess from "./tool-process.ts";
