import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { ToolsFolder } from "./tools-folder.ts";

const example = `import { tool, z } from "goodbots/tool";

export default tool({
  description: "Create a draft invoice. It isn't sent.",
  input: z.object({ client: z.string(), amount: z.number() }),
  secrets: ["STRIPE_KEY"],
  async execute({ client, amount }, { secrets, signal }) {
    const total: number = amount;
    await fetch("https://api.example", { signal, headers: { authorization: secrets.STRIPE_KEY } });
    // @ts-expect-error -- Proves that the types are there: without them, any name would do.
    secrets.STRIPE_KY;
    return { client, total, status: "draft" };
  },
});
`;

const compiler = new URL("../../../node_modules/.bin/tsrs", import.meta.url).pathname;

it.layer(BunServices.layer)((it) => {
  it.effect("an editor's compiler accepts a tool file in a folder with nothing installed", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const folder = yield* fileSystem.makeTempDirectoryScoped();

      yield* fileSystem.writeFileString(path.join(folder, "create-invoice.ts"), example);
      yield* ToolsFolder.prepare(folder);

      const child = yield* spawner.spawn(ChildProcess.make(compiler, ["-p", folder]));

      assert.strictEqual(yield* Stream.mkString(Stream.decodeText(child.all)), "");
      assert.strictEqual(yield* child.exitCode, 0);
    }),
  );

  it.effect("replaces its own package when it differs, and never a file you wrote", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const folder = yield* fileSystem.makeTempDirectoryScoped();
      const elsewhere = yield* fileSystem.makeTempDirectoryScoped();
      const home = path.join(folder, "node_modules/goodbots");

      // As `bun link goodbots` leaves it.
      yield* fileSystem.makeDirectory(path.dirname(home));
      yield* fileSystem.symlink(elsewhere, home);
      yield* fileSystem.writeFileString(path.join(folder, "package.json"), "{}");

      const other = ToolsFolder.prepare(folder).pipe(
        Effect.provideService(FileSystem.FileSystem, fileSystem),
      );

      // Another goodbots replaces the link once this one has seen it.
      yield* ToolsFolder.prepare(folder).pipe(
        Effect.provideService(FileSystem.FileSystem, {
          ...fileSystem,
          readLink: (link) => Effect.tap(fileSystem.readLink(link), other),
        }),
      );

      assert.deepStrictEqual(yield* fileSystem.readDirectory(elsewhere), []);
      assert.strictEqual(yield* fileSystem.readFileString(path.join(folder, "package.json")), "{}");
      assert.isTrue(yield* fileSystem.exists(path.join(home, "tool.ts")));
    }),
  );

  it.effect("tries again when another goodbots takes away the folder it just made", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const folder = yield* fileSystem.makeTempDirectoryScoped();
      const home = path.join(folder, "node_modules/goodbots");
      let isTaken = false;

      yield* ToolsFolder.prepare(folder).pipe(
        Effect.provideService(FileSystem.FileSystem, {
          ...fileSystem,
          makeDirectory: Effect.fnUntraced(function* (at, options) {
            yield* fileSystem.makeDirectory(at, options);

            if (at === home && !isTaken) {
              isTaken = true;
              yield* fileSystem.remove(home);
            }
          }),
        }),
      );

      assert.isTrue(yield* fileSystem.exists(path.join(home, "package.json")));
    }),
  );
});
