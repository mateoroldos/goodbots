import { OutsideText } from "@goodbots/core/outside-text";
import { SavedSecret } from "@goodbots/core/saved-secret";
import { ToolSource } from "@goodbots/core/tool-source";
import type { ToolCallPart } from "@goodbots/domain/message";
import type { SourceProblem } from "@goodbots/domain/tool-problem";
import { ownTools } from "@goodbots/domain/tool-problem";
import { agentSentenceOf } from "@goodbots/domain/tool-problem";
import type { SecretName } from "@goodbots/domain/secret";
import { secretProblem } from "@goodbots/domain/secret";
import {
  Array,
  Cache,
  ConfigProvider,
  Effect,
  Exit,
  Fiber,
  FileSystem,
  Match,
  Option,
  Path,
  Record,
  Result,
  Semaphore,
} from "effect";
import type { Duration } from "effect";
import { ToolProcess } from "./tool-process.ts";
import { ToolsFolder } from "./tools-folder.ts";

/** Files read at once: each takes a process and about 45 MB. */
const readAtOnce = 4;

/** How long a turn waits for files being read. Core gives up on the whole source after five seconds. */
const toList = "4 seconds";

/** Whether `problemOf` repeats what the file said or printed. */
const repeatsFile = ToolProcess.Unreadable.isAnyOf(["Refused", "Stopped"]);

/** `text` with an end, as a thrown message or printed text can lack one, and a sentence follows it. */
const ended = (text: string) => (/[.!?…]$/.test(text) ? text : `${text}.`);

/** What is wrong with a tool file before it is read: that it is a link, or its name. */
const unusable = ({
  name: entry,
  type,
}: FileSystem.DirectoryEntry): Option.Option<SourceProblem> => {
  const file = `tools/${entry}`;
  const name = entry.slice(0, -".ts".length);

  if (type === "SymbolicLink") {
    return Option.some({
      file,
      why: "It is a link, and a version can't hold what it leads to.",
      fix: "Put the file itself there.",
    });
  }

  if (/^[a-z0-9-]{1,64}$/.test(name)) {
    return ToolSource.isUsable(name)
      ? Option.none()
      : Option.some({
          file,
          why: `goodbots needs the name ${name} for itself.`,
          fix: "Rename the file.",
        });
  }

  const better = name
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .slice(0, 64)
    .replaceAll(/^-|-$/g, "");

  return Option.some({
    file,
    why: "A tool's name is lowercase letters, digits and -, up to 64.",
    fix: better === "" ? "Rename the file." : `Rename the file to ${better}.ts.`,
  });
};

/**
 * The tools in `folder`, a workspace's `tools/`: each file there is one. A file is read again when anything in the
 * folder changes. The scope this is made in ends whatever is still being read. Both folders are absolute.
 */
export const make = Effect.fn("OwnTools.make")(function* ({
  folder,
  secretsFolder,
}: {
  readonly folder: string;
  /** Where a problem says to save a secret. Its value comes from the config. */
  readonly secretsFolder: string;
}) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ConfigProvider.ConfigProvider;
  const processes = yield* ToolProcess.make(folder);
  const scope = yield* Effect.scope;
  const slots = yield* Semaphore.make(readAtOnce);

  const described = yield* Cache.makeWith(
    ({ file }: { readonly file: string; readonly stamp: string }) =>
      Semaphore.withPermit(slots, Effect.result(processes.describe(file))),
    {
      capacity: 512,
      // A process that couldn't start says nothing of the file.
      timeToLive: (exit) => (Exit.hasDies(exit) ? 0 : Infinity),
    },
  );

  /** Makes the folder ready, and gives its files as they are now. A folder that isn't there has none, and stays so. */
  const look = Effect.gen(function* () {
    if (!(yield* fileSystem.exists(folder))) {
      return { files: [], stamp: "" };
    }

    yield* ToolsFolder.prepare(folder);

    return yield* ToolsFolder.current(folder);
  }).pipe(
    Effect.provideService(FileSystem.FileSystem, fileSystem),
    Effect.provideService(Path.Path, path),
    Effect.mapError(({ message }): SourceProblem => ({
      why: "goodbots can't prepare the folder, so none of its tools load.",
      fix: `Let the user goodbots runs as read and write ${folder}. It said: ${message}.`,
      agentFix: "Let the user goodbots runs as read and write the workspace's tools folder.",
    })),
  );

  const problemOf = (entry: string, unreadable: ToolProcess.Unreadable): SourceProblem => {
    const file = `tools/${entry}`;

    return Match.valueTags(unreadable, {
      MissingPackage: ({ name, isListed }) =>
        isListed
          ? // True of every file that needs one, so it is said once, of the folder.
            {
              why: "The packages in its package.json aren't installed.",
              fix: `Run \`bun install\` in ${folder}.`,
              agentFix: "Run `bun install` in the workspace's tools folder.",
            }
          : {
              file,
              why: `Its package \`${name}\` isn't installed.`,
              fix: `Run \`bun add ${name}\` in ${folder}.`,
              agentFix: `Run \`bun add ${name}\` in the workspace's tools folder.`,
            },
      Refused: ({ why, fix }) => ({ file, why: ended(OutsideText.plain(why)), fix }),
      TookTooLong: () => ({
        file,
        why: `It took over ${ToolProcess.toDescribe} to load.`,
        fix: "Move slow work inside `execute`.",
      }),
      Stopped: ({ printed }) => ({
        file,
        why: `It ended its process while loading.${printed === "" ? "" : ended(` It printed: ${OutsideText.repeated(printed).slice(0, 500)}`)}`,
        fix: "Move what runs outside `execute` into it.",
      }),
    });
  };

  /** What `entry` says it is, once its name can be a tool's. */
  const load = (entry: FileSystem.DirectoryEntry, stamp: string) =>
    Option.match(unusable(entry), {
      onSome: Effect.fail,
      onNone: () => Cache.get(described, { file: entry.name, stamp }),
    });

  /** What `entry` says it is, or why it gives no tool. */
  const read = (entry: FileSystem.DirectoryEntry, stamp: string) =>
    Effect.flatMap(load(entry, stamp), (loaded) =>
      Effect.fromResult(Result.mapError(loaded, (unreadable) => problemOf(entry.name, unreadable))),
    );

  /** The value of the secret `name`, which the tool file `file` needs, as it is now. */
  const secretOf = (file: string, name: SecretName) =>
    SavedSecret.named(name).pipe(
      Effect.mapError((fault): SourceProblem => ({
        ...secretProblem(fault, secretsFolder),
        file: `tools/${file}`,
      })),
      Effect.provideService(ConfigProvider.ConfigProvider, config),
    );

  const given = Effect.fnUntraced(
    function* (entry: FileSystem.DirectoryEntry, stamp: string, wait: Duration.Input) {
      const file = entry.name;
      const from = `tools/${file}`;

      // Read in the source's own scope: a slow file is ready for the next turn when this one goes on without it.
      const reading = yield* Effect.forkIn(read(entry, stamp), scope);
      const inTime = yield* Effect.timeoutOption(Fiber.join(reading), wait);

      if (Option.isNone(inTime)) {
        return yield* Effect.fail<SourceProblem>({
          file: from,
          why: "It is still loading.",
          fix: "If this stays, move slow work inside `execute`.",
        });
      }

      const { description, parameters, readOnly, secrets } = inTime.value;

      const lacking = yield* Effect.forEach(secrets, (name) => Effect.result(secretOf(file, name)));

      return {
        tools: [{ name: path.basename(file, ".ts"), description, parameters, readOnly, from }],
        problems: Array.getFailures(lacking),
        unloaded: [],
      };
    },
    (reading, { name }) =>
      Effect.catch(reading, (error: SourceProblem) =>
        Effect.succeed({ tools: [], problems: [error], unloaded: [path.basename(name, ".ts")] }),
      ),
  );

  /** The tools the folder gives, and what is wrong with the others, waiting up to `wait` for each file being read. */
  const listWithin = (wait: Duration.Input) =>
    look.pipe(
      Effect.flatMap(({ files, stamp }) =>
        Effect.forEach(files, (entry) => given(entry, stamp, wait), { concurrency: "unbounded" }),
      ),
      Effect.map((all) => ({
        tools: Array.flatMap(all, ({ tools }) => tools),
        unloaded: Array.flatMap(all, ({ unloaded }) => unloaded),
        problems: Array.dedupeWith<SourceProblem>(
          Array.flatMap(all, ({ problems }) => problems),
          (a, b) => a.file === b.file && a.why === b.why,
        ),
      })),
      Effect.catch((error) => Effect.succeed({ tools: [], problems: [error] })),
    );

  /** Runs the tool `name` with `params`, as its file is now: its answer, or why there is none, and what it printed. */
  const run = Effect.fn("OwnTools.run")(
    function* (name: string, params: ToolCallPart["params"]) {
      const file = `${name}.ts`;
      const { files, stamp } = yield* look;

      const entry = yield* Effect.fromOption(
        Array.findFirst(files, (entry) => entry.name === file),
      ).pipe(
        Effect.mapError((): SourceProblem => ({
          file: `tools/${file}`,
          why: `There is no tools/${file}.`,
        })),
      );

      const loaded = yield* load(entry, stamp);

      if (Result.isFailure(loaded)) {
        const why = agentSentenceOf(problemOf(file, loaded.failure));

        return {
          answer: repeatsFile(loaded.failure)
            ? ToolProcess.didNotRun(name, ToolProcess.givesNone, why)
            : ToolProcess.didNotRun(name, why),
          printed: "",
        };
      }

      const { secrets: names } = loaded.success;

      const secrets = yield* Effect.all(
        Record.fromIterableWith(names, (secret) => [secret, secretOf(file, secret)]),
      );

      return yield* processes.call(file, params, secrets);
    },
    (running, name) =>
      Effect.catch(running, (error) =>
        Effect.succeed({
          answer: ToolProcess.didNotRun(name, agentSentenceOf(error)),
          printed: "",
        }),
      ),
  );

  const source: ToolSource.Interface = {
    name: ownTools,
    list: listWithin(toList),
    call: Effect.fnUntraced(function* ({ name }, params) {
      const { answer, printed } = yield* run(name, params);

      if (printed !== "") {
        yield* Effect.logInfo(`tools/${name}.ts printed:\n${printed}`);
      }

      return yield* Effect.fromResult(answer);
    }),
  };

  // The command needs what a call printed, and every file however slow, which a source has no place for: that is why
  // this isn't a layer.
  return { source, run, listAll: listWithin("Infinity") };
});

export * as OwnTools from "./own-tools.ts";
