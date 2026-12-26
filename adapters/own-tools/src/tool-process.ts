import type { Asked, Described, Ended, NoTool } from "@goodbots/tool/messages";
import { ProgramVariables } from "@goodbots/core/program-variables";
import { SecretText } from "@goodbots/core/secret-text";
import { ToolSource } from "@goodbots/core/tool-source";
import type { ToolCallPart } from "@goodbots/domain/message";
import { SecretName } from "@goodbots/domain/secret";
import {
  ByteSize,
  Data,
  Effect,
  Fiber,
  Match,
  Option,
  Path,
  Record,
  Redacted,
  Ref,
  Result,
  Schema,
  Stream,
} from "effect";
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
    secrets: Schema.Array(SecretName),
  },
  ...noTool,
} satisfies Fields<Described | NoTool>) satisfies Schema.Schema<Described | NoTool>;

const Ending = Schema.TaggedUnion({
  ...noTool,
  InputRefused: { issues: Schema.String },
  Answered: { text: Schema.String, length: Schema.Int },
  Threw: { message: Schema.String, length: Schema.Int },
  Unanswerable: { why: Schema.String },
} satisfies Fields<Ended>) satisfies Schema.Schema<Ended>;

/** A tool can write where the runner does, so each line is decoded, and any other is passed over. */
const decodeDescription = Schema.decodeResult(Schema.fromJsonString(Description));

const decodeEnding = Schema.decodeResult(Schema.fromJsonString(Ending));

const decodeStarted = Schema.decodeResult(
  Schema.fromJsonString(Schema.TaggedStruct("Started", {})),
);

const Ask = Data.taggedEnum<Asked>();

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

/** How long a call may take. */
const toRun = "2 minutes";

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

/** How a call of the tool `name` ends when its `execute` never started. What the tool or its file `said` is apart. */
export const didNotRun = (name: string, why: string, said = "") =>
  Result.fail(new ToolSource.ToolFailed({ note: `${name} didn't run. ${why}`, message: said }));

/** Why a call didn't run when its file, as it says itself, gives no tool. */
export const givesNone = "Its file gives no tool.";

/** How a process ended that gave no reply. */
interface Silence {
  /** Whether it ended by itself, before its limit. */
  readonly inTime: boolean;
  /** Whether `execute` had started, so that the call may have done what it was asked. */
  readonly hasStarted: boolean;
}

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
    function* <Reply>(
      request: Asked,
      decode: (line: string) => Result.Result<Reply, Schema.SchemaError>,
      limit: Duration.Input,
    ) {
      const hasStarted = yield* Ref.make(false);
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
        Stream.tap((line) =>
          Result.isSuccess(decodeStarted(line)) ? Ref.set(hasStarted, true) : Effect.void,
        ),
        Stream.filterMap((line) => decode(line)),
        Stream.runHead,
        Effect.orElseSucceed(() => Option.none<Reply>()),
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
        : Option.none<Reply>();

      if (inTime) {
        yield* Effect.timeoutOption(Fiber.await(printing), toPrint);
      }

      const silence: Silence = { inTime, hasStarted: yield* Ref.get(hasStarted) };

      return {
        reply: Result.fromOption(reply, () => silence),
        printed: yield* Ref.get(printed),
      };
    },
    Effect.scoped,
    Effect.orDie,
  );

  /** What `file`, a file of the folder, says it is. */
  const describe = Effect.fn("ToolProcess.describe")(function* (
    file: string,
  ): Effect.fn.Return<typeof Description.cases.Described.Type, Unreadable> {
    const { reply, printed } = yield* run(
      Ask.Describe({ file: path.join(folder, file) }),
      decodeDescription,
      toDescribe,
    );

    if (Result.isFailure(reply)) {
      return yield* Effect.fail(
        reply.failure.inTime
          ? Unreadable.cases.Stopped.make({ printed })
          : Unreadable.cases.TookTooLong.make({}),
      );
    }

    return yield* Description.guards.Described(reply.success)
      ? Effect.succeed(reply.success)
      : Effect.fail(reply.success);
  });

  /**
   * Runs the tool in `file` with `input`, as the model wrote it: its answer, or how it ended without one, and what it
   * printed, none with a value of `secrets`, the ones the file names. A call that started and gave no answer may have
   * done what it was asked.
   */
  const call = Effect.fn("ToolProcess.call")(function* (
    file: string,
    input: ToolCallPart["params"],
    secrets: SecretText.Secrets,
  ) {
    const { reply, printed } = yield* run(
      Ask.Call({
        file: path.join(folder, file),
        input,
        secrets: Record.map(secrets, Redacted.value),
      }),
      decodeEnding,
      toRun,
    );

    const name = path.basename(file, ".ts");

    const hidden = (text: string, isCut = false) => SecretText.hidden(text, secrets, { isCut });

    const shown = (text: string, length: number) =>
      length > text.length
        ? `${hidden(text, true)}\n\n[Cut here: it was ${length} characters long.]`
        : hidden(text);

    const unknown = (what: string, said = "") =>
      Result.fail(new ToolSource.OutcomeUnknown({ note: `${name} ${what}`, message: said }));

    const answer = Result.match(reply, {
      onFailure: ({ inTime, hasStarted }) => {
        const what = inTime
          ? "stopped before it answered."
          : `took over ${toRun}, the limit, so goodbots stopped it.`;

        return hasStarted ? unknown(what) : didNotRun(name, `Its file ${what}`);
      },
      onSuccess: Match.valueTags({
        Answered: ({ text, length }) => Result.succeed(shown(text, length)),
        Threw: ({ message, length }) =>
          Result.fail(new ToolSource.ToolFailed({ message: shown(message, length) })),
        Unanswerable: ({ why }) =>
          unknown(
            "ended, but goodbots can't pass on what it returned.",
            `It returned ${hidden(why)}.`,
          ),
        InputRefused: ({ issues }) =>
          didNotRun(name, "Its input isn't what it takes.", hidden(issues)),
        MissingPackage: ({ name: missing }) =>
          didNotRun(name, `Its package \`${missing}\` isn't installed.`),
        Refused: ({ why }) => didNotRun(name, givesNone, hidden(why)),
      }),
    });

    // It is cut where the most kept ends, or where the process did.
    return { answer, printed: hidden(printed, true) };
  });

  return { describe, call };
});

export * as ToolProcess from "./tool-process.ts";
