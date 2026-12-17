import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { Agents } from "@goodbots/core/agents";
import { Array, Effect, Exit, FileSystem, Logger, Path, Record, String } from "effect";
import { GitWorkspace } from "./workspace.ts";

const mia = "---\nid: agt_0193b2c4-5d6e-7f80-9a1b-000000000001\nname: Mia\n---\nHi.\n";

/** A folder holding `files`, deleted when the test ends. */
const folderWith = Effect.fnUntraced(function* (files: Record<string, string>) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = yield* fileSystem.makeTempDirectoryScoped();

  yield* Effect.forEach(Record.toEntries(files), ([file, content]) =>
    Effect.andThen(
      fileSystem.makeDirectory(path.dirname(path.join(folder, file)), { recursive: true }),
      fileSystem.writeFileString(path.join(folder, file), content),
    ),
  );

  return folder;
});

/** Starts goodbots' workspace on `folder`, and answers its agents' names. */
const start = (folder: string) =>
  Effect.gen(function* () {
    const agents = yield* Agents.Service;

    return Array.map(yield* agents.list, ({ name }) => name);
  }).pipe(Effect.provide(GitWorkspace.layer({ folder })));

/** Starts goodbots' workspace on a `folder` it must stop on, and answers what it logs. */
const refusal = Effect.fnUntraced(function* (folder: string) {
  let logged = "";

  const logger = Logger.make(({ message }) => {
    logged += `${message}\n`;
  });

  const exit = yield* Effect.exit(start(folder).pipe(Effect.provide(Logger.layer([logger]))));

  assert.isTrue(Exit.isFailure(exit));

  return logged;
});

it.layer(BunServices.layer)((it) => {
  it.effect.each([
    { case: "an empty folder", files: {}, agents: [] },
    { case: "a fresh volume", files: { "lost+found/.keep": "" }, agents: [] },
    { case: "a folder with only your agents", files: { "agents/mia.md": mia }, agents: ["Mia"] },
  ])("makes $case a workspace, which then can hold anything", ({ files, agents }) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith(files);

      const first = yield* start(folder);

      yield* fileSystem.writeFileString(`${folder}/letter.txt`, "Dear Sofi,");
      const second = yield* start(folder);

      assert.deepStrictEqual([first, second], [agents, agents]);
    }),
  );

  it.effect(
    "stops on a folder of something else, names what it found and leaves it untouched",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const folder = yield* folderWith({ ".ssh/id": "private", "letter.txt": "Dear Sofi," });

        const logged = yield* refusal(path.relative("", folder));

        assert.include(logged, `workspace: ${folder} has other files (.ssh, letter.txt)`);
        assert.deepStrictEqual(Array.sort(yield* fileSystem.readDirectory(folder), String.Order), [
          ".ssh",
          "letter.txt",
        ]);
      }),
  );
});
