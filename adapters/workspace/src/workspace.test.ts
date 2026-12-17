import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { Agents } from "@goodbots/core/agents";
import {
  Array,
  ConfigProvider,
  Effect,
  Exit,
  FileSystem,
  Logger,
  Path,
  Record,
  String,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";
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

const git = Effect.fnUntraced(function* (folder: string, ...args: ReadonlyArray<string>) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  return yield* spawner.lines(ChildProcess.make("git", args, { cwd: folder }));
});

/** Every version of `folder`, as `author: subject`. */
const versions = (folder: string) => git(folder, "log", "--format=%an: %s");

const firstVersion = ["goodbots: Set up goodbots"];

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

  it.effect(
    "saves a new workspace as one version, in its own history inside another repository",
    () =>
      Effect.gen(function* () {
        const outer = yield* folderWith({});
        const folder = `${outer}/data/workspace`;

        yield* git(outer, "init", "--quiet");
        yield* start(folder);
        yield* start(folder);

        assert.deepStrictEqual(yield* versions(folder), firstVersion);
        assert.deepStrictEqual(yield* git(folder, "status", "--porcelain"), []);
        assert.deepStrictEqual(yield* git(outer, "rev-list", "--all"), []);
      }),
  );

  it.effect("makes one first version when two goodbots start at once", () =>
    Effect.gen(function* () {
      const folder = yield* folderWith({ "agents/mia.md": mia });

      yield* Effect.all([start(folder), start(folder)], { concurrency: 2 });

      assert.deepStrictEqual(yield* versions(folder), firstVersion);
      assert.deepStrictEqual(yield* git(folder, "status", "--porcelain"), []);
    }),
  );

  it.effect(
    "saves only text in the first version, never .env files, even ones already staged",
    () =>
      Effect.gen(function* () {
        const folder = yield* folderWith({
          "goodbots.yaml": "",
          "agents/mia.md": mia,
          "memory/*.md": "A name git would read as a pattern.\n",
          "memory/photo.png": "\u0000",
          "memory/export.md": String.repeat(1024 * 1024 + 1)("a"),
          ".gitignore": "node_modules\n",
          ".gitattributes": "*.md text\n",
          ".env": "ANTHROPIC_API_KEY=sk-placeholder-not-a-key\n",
          ".env.local": "ANTHROPIC_API_KEY=sk-placeholder-not-a-key\n",
          ".envrc": "export ANTHROPIC_API_KEY=sk-placeholder-not-a-key\n",
        });

        yield* git(folder, "init", "--quiet", "--initial-branch=master");
        yield* git(folder, "add", ".");
        yield* start(folder);

        assert.deepStrictEqual(yield* git(folder, "ls-tree", "-r", "--name-only", "main"), [
          ".gitattributes",
          ".gitignore",
          "agents/mia.md",
          "goodbots.yaml",
          "memory/*.md",
        ]);
        // Your own git files stay as you wrote them.
        assert.deepStrictEqual(
          yield* git(folder, "show", "main:.gitignore", "main:.gitattributes"),
          ["node_modules", "*.md text"],
        );
      }),
  );

  it.effect("never runs a hook the workspace's repository holds", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({});
      const hook = `${folder}/.git/hooks/pre-commit`;

      yield* git(folder, "init", "--quiet", "--template=");
      yield* fileSystem.makeDirectory(`${folder}/.git/hooks`);
      yield* fileSystem.writeFileString(hook, "#!/bin/sh\ntouch hook-ran\nexit 1\n");
      yield* fileSystem.chmod(hook, 0o755);
      yield* start(folder);

      assert.isFalse(yield* fileSystem.exists(`${folder}/hook-ran`));
    }),
  );

  it.effect("stops on a damaged history without changing it", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({});

      yield* start(folder);
      const staged = yield* git(folder, "ls-files");

      yield* fileSystem.writeFileString(`${folder}/.git/refs/heads/main`, "garbage");
      const logged = yield* refusal(folder);

      assert.include(logged, `failed in ${folder}: fatal: bad object refs/heads/main`);
      assert.deepStrictEqual(yield* git(folder, "ls-files"), staged);
    }),
  );

  it.effect("waits for another program's git lock, then names it and leaves it", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({});
      const lock = `${folder}/.git/index.lock`;

      yield* git(folder, "init", "--quiet");
      yield* fileSystem.writeFileString(lock, "");

      const blocked = yield* TestClock.withLive(refusal(folder));
      const lockStays = yield* fileSystem.exists(lock);
      const release = Effect.delay(fileSystem.remove(lock), "300 millis");

      yield* TestClock.withLive(Effect.all([start(folder), release], { concurrency: 2 }));

      assert.include(blocked, "index.lock': File exists");
      assert.isTrue(lockStays);
      assert.deepStrictEqual(yield* versions(folder), firstVersion);
    }),
  );

  it.effect.each([
    { case: "no git", program: "other", script: "" },
    { case: "a git that only fails, as macOS has", program: "git", script: "exit 1" },
    { case: "a git older than 2.28", program: "git", script: "echo git version 2.27.4" },
  ])("starts without History on a machine with $case", ({ program, script }) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const programs = yield* folderWith({ [program]: `#!/bin/sh\n${script}\n` });
      const folder = yield* folderWith({});

      yield* fileSystem.chmod(`${programs}/${program}`, 0o755);

      const agents = yield* start(folder).pipe(
        Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ PATH: programs }))),
      );

      assert.deepStrictEqual(agents, []);
      assert.isFalse(yield* fileSystem.exists(`${folder}/.git`));
    }),
  );
});
