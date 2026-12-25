import { files } from "@goodbots/tool/carried";
import { starters } from "@goodbots/tool/starters";
import { Array, Effect, FileSystem, Path, Predicate, Record } from "effect";

/** Changes with any carried file, so a folder another goodbots wrote is written again. */
const contents = Array.reduce(files, new Bun.CryptoHasher("sha256"), (hasher, [file, content]) =>
  hasher.update(`${file}\0${content}\0`),
).digest("hex");

/** The written package's `package.json`. Written last: the package is whole once it is there. */
const manifest = `{
  "name": "goodbots",
  "version": "0.0.0",
  "description": "Written by goodbots, which replaces it. Your tools import it.",
  "type": "module",
  "exports": { "./tool": "./tool.ts" },
  "contents": "${contents}"
}
`;

/**
 * Makes `folder`, a workspace's `tools/`, one a tool file runs in and an editor understands: the package `goodbots`, at
 * this goodbots' version, and each starter that is missing. A second goodbots can do it at
 * the same time, and tools can run meanwhile: each file is replaced in one step. Two of different versions on one folder
 * would each write theirs again at every turn.
 */
export const prepare = Effect.fn("ToolsFolder.prepare")(
  function* (folder: string) {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const home = path.join(folder, "node_modules/goodbots");

    const isWritten = yield* fileSystem.readFileString(path.join(home, "package.json")).pipe(
      Effect.map((written) => written === manifest),
      Effect.orElseSucceed(() => false),
    );

    if (isWritten) {
      return;
    }

    // A link, as `bun link` makes, would have goodbots write into the folder it leads to.
    const isLink = Effect.isSuccess(fileSystem.readLink(home));

    if (yield* isLink) {
      yield* fileSystem.remove(home, { force: true }).pipe(
        // Another goodbots has replaced it meanwhile: what is there is as good as this one's.
        Effect.catch((error) =>
          Effect.flatMap(isLink, (isStill) => (isStill ? Effect.fail(error) : Effect.void)),
        ),
      );
    }

    yield* fileSystem.makeDirectory(home, { recursive: true });

    const draft = yield* fileSystem.makeTempDirectoryScoped({ directory: home, prefix: ".draft-" });

    const write = Effect.fnUntraced(function* (file: string, content: string) {
      const target = path.join(home, file);
      const written = path.join(draft, "file");

      yield* fileSystem.makeDirectory(path.dirname(target), { recursive: true });
      yield* fileSystem.writeFileString(written, content);
      yield* fileSystem.rename(written, target);
    });

    yield* Effect.forEach(files, ([file, content]) => write(file, content), { discard: true });

    // Git never looks inside, whatever the workspace's own .gitignore says.
    yield* fileSystem.writeFileString(path.join(folder, "node_modules/.gitignore"), "*\n");

    yield* Effect.forEach(Record.toEntries(starters), ([file, content]) =>
      fileSystem
        .writeFileString(path.join(folder, file), content, { flag: "wx" })
        .pipe(Effect.catchReason("PlatformError", "AlreadyExists", () => Effect.void)),
    );

    yield* write("package.json", manifest);
  },
  Effect.scoped,
  // Another goodbots replacing a link can take away what this one just made.
  Effect.retry({ times: 3, while: ({ reason }) => Predicate.isTagged(reason, "NotFound") }),
);

export * as ToolsFolder from "./tools-folder.ts";
