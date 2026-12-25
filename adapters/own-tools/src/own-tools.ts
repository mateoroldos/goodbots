import { OutsideText } from "@goodbots/core/outside-text";
import { SavedSecret } from "@goodbots/core/saved-secret";
import { ToolSource } from "@goodbots/core/tool-source";
import type { SourceProblem } from "@goodbots/domain/tool-problem";
import { secretProblem } from "@goodbots/domain/secret";
import {
  Array,
  Cache,
  ConfigProvider,
  Effect,
  Exit,
  FileSystem,
  Match,
  Option,
  Path,
} from "effect";
import { ToolProcess } from "./tool-process.ts";
import { ToolsFolder } from "./tools-folder.ts";

/** Files read at once: each takes a process and about 45 MB. */
const readAtOnce = 4;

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
 * folder changes. Both folders are absolute.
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

  const described = yield* Cache.makeWith(
    ({ file }: { readonly file: string; readonly stamp: string }) =>
      Effect.result(processes.describe(file)),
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
      why: `goodbots can't prepare the folder, so none of its tools load: ${message}.`,
      fix: `Let the user goodbots runs as read and write ${folder}.`,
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
            }
          : {
              file,
              why: `Its package \`${name}\` isn't installed.`,
              fix: `Run \`bun add ${name}\` in ${folder}.`,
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

  /** What `entry` says it is, or why it gives no tool. */
  const read = (entry: FileSystem.DirectoryEntry, stamp: string) =>
    Option.match(unusable(entry), {
      onSome: Effect.fail,
      onNone: () =>
        Cache.get(described, { file: entry.name, stamp }).pipe(
          Effect.flatMap(Effect.fromResult),
          Effect.mapError((unreadable) => problemOf(entry.name, unreadable)),
        ),
    });

  /** The value of the secret `name`, which the tool file `file` needs, as it is now. */
  const secretOf = (file: string, name: string) =>
    SavedSecret.named(name).pipe(
      Effect.mapError((fault): SourceProblem => ({
        ...secretProblem(fault, secretsFolder),
        file: `tools/${file}`,
      })),
      Effect.provideService(ConfigProvider.ConfigProvider, config),
    );

  const given = Effect.fnUntraced(
    function* (entry: FileSystem.DirectoryEntry, stamp: string) {
      const file = entry.name;
      const from = `tools/${file}`;

      const { description, parameters, readOnly, secrets } = yield* read(entry, stamp);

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

  /** The tools the folder gives, and what is wrong with the others. */
  const list: ToolSource.Interface["list"] = look.pipe(
    Effect.flatMap(({ files, stamp }) =>
      Effect.forEach(files, (entry) => given(entry, stamp), { concurrency: readAtOnce }),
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

  return { list };
});

export * as OwnTools from "./own-tools.ts";
