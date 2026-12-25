import { files } from "@goodbots/tool/carried";
import { starters } from "@goodbots/tool/starters";
import { isToolFile } from "@goodbots/tool/tool-file";
import { Array, Effect, FileSystem, Option, Order, Path, Predicate, Record } from "effect";
import type { PlatformError } from "effect/PlatformError";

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

const byName = Order.mapInput(Order.String, ({ name }: FileSystem.DirectoryEntry) => name);

/**
 * What tells one state of `inside` from another: each file's size and time. Of its packages it is only when one came or
 * went, and hidden folders are left out.
 */
const stampOf: (
  inside: string,
) => Effect.Effect<string, PlatformError, FileSystem.FileSystem | Path.Path> = Effect.fnUntraced(
  function* (inside) {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    const stamp = Effect.fnUntraced(function* ({ name, type }: FileSystem.DirectoryEntry) {
      const at = path.join(inside, name);

      if (type === "Directory" && name !== "node_modules") {
        return name.startsWith(".") ? "" : yield* stampOf(at);
      }

      const { size, ino, mtime } = yield* fileSystem.stat(at);
      const changed = Option.getOrUndefined(mtime)?.getTime();

      return `${at}\0${size}\0${Option.getOrUndefined(ino)}\0${changed}`;
    });

    const stamps = yield* Effect.forEach(
      Array.sort(yield* fileSystem.readDirectoryEntries(inside), byName),
      (entry) =>
        // One that can't be looked at, such as a link to nothing, says nothing of the others.
        Effect.catch(stamp(entry), ({ reason }) =>
          Effect.succeed(`${path.join(inside, entry.name)}\0${reason._tag}`),
        ),
    );

    return Array.join(stamps, "\n");
  },
);

/**
 * The files in `folder` that are tools by their place and ending, in order, and a stamp that changes with anything they
 * can import from it.
 */
export const current = Effect.fn("ToolsFolder.current")(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;

  const files = Array.filter(yield* fileSystem.readDirectoryEntries(folder), isToolFile);

  return { files: Array.sort(files, byName), stamp: yield* stampOf(folder) };
});

export * as ToolsFolder from "./tools-folder.ts";
