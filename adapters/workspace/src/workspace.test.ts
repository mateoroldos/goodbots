import { starters } from "@goodbots/tool/starters";
import { BunServices } from "@effect/platform-bun";
import { assert, it } from "@effect/vitest";
import { Agents } from "@goodbots/core/agents";
import { Settings } from "@goodbots/core/settings";
import { Versions } from "@goodbots/core/versions";
import { Action, ActivityId, Actor, WorkspaceSave } from "@goodbots/domain/activity";
import { AgentId } from "@goodbots/domain/agent";
import { ConnectionId, Reach, SignsIn } from "@goodbots/domain/connection";
import { CommitId } from "@goodbots/domain/thread";
import type { Version } from "@goodbots/domain/version";
import {
  Array,
  Config,
  ConfigProvider,
  DateTime,
  Effect,
  Exit,
  FileSystem,
  Logger,
  Option,
  Path,
  Predicate,
  Record,
  Result,
  String,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";
import { GitWorkspace } from "./workspace.ts";

const mia = "---\nname: Mia\n---\nHi.\n";

const miaId = AgentId.make("mia");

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

/** Runs git in `folder`, without your variables: a git hook's `GIT_DIR` would make it write in your own repository. */
const git = Effect.fnUntraced(function* (folder: string, ...args: ReadonlyArray<string>) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const env = { PATH: yield* Config.String("PATH") };

  return yield* spawner.lines(ChildProcess.make("git", args, { cwd: folder, env }));
});

/** Saves the edits made outside goodbots in `folder`, and answers the version it is at. */
const current = (folder: string) =>
  Versions.Service.use((versions) => versions.current).pipe(
    Effect.provide(GitWorkspace.layer({ folder })),
  );

/** Every version of `folder`, as `author: subject`. */
const versions = (folder: string) => git(folder, "log", "--format=%an: %s");

const firstVersion = ["goodbots: Set up goodbots"];

/** You, committing with git yourself. */
const you = ["-c", "user.name=You", "-c", "user.email=you@example.com"];

/** You, restoring a version, as the activity that records it. */
const byYou = {
  activityId: ActivityId.make("act_0193b2c4-5d6e-7f80-9a1b-000000000001"),
  actor: Actor.cases.You.make({}),
};

/** A version as a line: who, when, and why. */
const told = ({ author, at: date, message }: Version) =>
  `${author}, ${DateTime.formatIso(date)}: ${message}`;

/** Words a version kept. */
const same = (text: string) => ({ kind: "same", text });

/** Day `n` of 2026, as the date of a commit. */
const at = (n: number) => `--date=2026-01-${`${n}`.padStart(2, "0")}T10:00:00Z`;

/** Commits `agents/mia.md` as `agents/MIA.md`, gives the file back its own name, and makes git ignore case. */
const heldAsMIA = Effect.fnUntraced(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  yield* git(folder, "mv", "agents/mia.md", "agents/MIA.md");
  yield* git(folder, ...you, "commit", "--quiet", "--message=Rename");
  yield* fileSystem.rename(`${folder}/agents/MIA.md`, `${folder}/agents/mia.md`);
  yield* git(folder, "config", "core.ignoreCase", "true");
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
    "skips an agent file it can't read, and an editor's lock file, and reads the rest",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folder = yield* folderWith({ "agents/mia.md": mia, "agents/notes.md/draft.txt": "" });

        // Emacs makes this link to nowhere while a file has unsaved edits; a file removed mid-read fails the same way.
        yield* fileSystem.symlink("you@laptop.4242:1700000000", `${folder}/agents/.#mia.md`);
        yield* fileSystem.symlink("gone.md", `${folder}/agents/tom.md`);

        let logged = "";

        const logger = Logger.make(({ message }) => {
          logged += `${message}\n`;
        });

        const agents = yield* start(folder).pipe(Effect.provide(Logger.layer([logger])));

        assert.deepStrictEqual(agents, ["Mia"]);
        assert.include(logged, "Skipping agents/notes.md");
        assert.include(logged, "Skipping agents/tom.md");
        assert.notInclude(logged, "Skipping agents/.#mia.md");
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

  it.effect(
    "saves every edit made outside goodbots as one version, and nothing when there is none",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folder = yield* folderWith({ "agents/mia.md": mia, "agents/tom.md": mia });

        yield* start(folder);
        yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be brief.\n`);
        yield* fileSystem.remove(`${folder}/agents/tom.md`);
        yield* fileSystem.writeFileString(`${folder}/agents/zoé *.md`, mia);
        yield* fileSystem.writeFileString(`${folder}/goodbots.yaml`, "# Mine.\n");
        yield* git(folder, "add", "goodbots.yaml");

        const version = yield* current(folder);
        const again = yield* current(folder);

        assert.deepStrictEqual(yield* versions(folder), [
          "Outside goodbots: Edited outside goodbots",
          ...firstVersion,
        ]);
        assert.deepStrictEqual(
          yield* git(
            folder,
            "-c",
            "core.quotePath=false",
            "show",
            "--format=%H",
            "--name-status",
            "--no-renames",
          ),
          [
            Option.getOrThrow(version),
            "",
            "M\tagents/mia.md",
            "D\tagents/tom.md",
            "A\tagents/zoé *.md",
            "M\tgoodbots.yaml",
          ],
        );
        assert.deepStrictEqual(again, version);
      }),
  );

  it.effect("saves an edit once when several turns start at once", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });

      yield* start(folder);
      yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, "Be brief.\n");

      const answers = yield* Versions.Service.use((service) =>
        Effect.all(Array.replicate(service.current, 5), { concurrency: "unbounded" }),
      ).pipe(Effect.provide(GitWorkspace.layer({ folder })));

      const [latest] = yield* git(folder, "rev-parse", "HEAD");

      assert.deepStrictEqual(Array.map(answers, Option.getOrUndefined), Array.replicate(latest, 5));
      assert.strictEqual((yield* versions(folder)).length, 1 + firstVersion.length);
    }),
  );

  it.effect(
    "keeps secrets and files that aren't text out of every version, and as you staged them",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folder = yield* folderWith({ "agents/mia.md": mia, "agents/notes.txt": "Mine.\n" });

        yield* start(folder);
        yield* fileSystem.writeFileString(`${folder}/agents/.env.local`, "KEY=not-a-key\n");
        yield* fileSystem.makeDirectory(`${folder}/agents/.env`);
        yield* fileSystem.writeFileString(`${folder}/agents/.env/production`, "KEY=not-a-key\n");
        yield* fileSystem.writeFileString(`${folder}/photo.png`, "\u0000");
        yield* git(folder, "add", "--force", "agents/.env.local", "photo.png");
        yield* git(folder, "rm", "--quiet", "--cached", "agents/notes.txt");
        // Your own ignore file, which no longer names .env files.
        yield* fileSystem.writeFileString(`${folder}/.gitignore`, "*.log\n");
        yield* fileSystem.remove(`${folder}/agents/mia.md`);
        yield* current(folder);

        assert.deepStrictEqual(yield* git(folder, "show", "--format=", "--name-status"), [
          "M\t.gitignore",
          "D\tagents/mia.md",
        ]);
        assert.deepStrictEqual(yield* git(folder, "status", "--porcelain"), [
          "A  agents/.env.local",
          "D  agents/notes.txt",
          "A  photo.png",
          "?? agents/.env/",
          "?? agents/notes.txt",
        ]);
      }),
  );

  it.effect("saves your tools, without their packages or what goodbots wrote beside them", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;

      const folder = yield* folderWith({
        "goodbots.yaml": "",
        "tools/a.ts": "A tool.\n",
        "tools/lib/part.ts": "A part.\n",
        "tools/lib/node_modules/x/index.js": "A package.\n",
        "tools/node_modules/x/index.js": "A package.\n",
        "tools/.env": "KEY=not-a-key\n",
        "tools/tsconfig.json": starters["tsconfig.json"],
        "tools/package.json": starters["package.json"],
      });

      yield* start(folder);
      assert.deepStrictEqual(yield* git(folder, "ls-files", "tools"), [
        "tools/a.ts",
        "tools/lib/part.ts",
      ]);

      yield* fileSystem.writeFileString(`${folder}/tools/package.json`, "Yours.\n");
      yield* fileSystem.writeFileString(`${folder}/tools/bun.lock`, "Yours.\n");
      yield* current(folder);
      yield* fileSystem.writeFileString(`${folder}/tools/package.json`, starters["package.json"]);
      yield* current(folder);

      assert.deepStrictEqual(yield* git(folder, "log", "--format=", "--name-status", "-2"), [
        "M\ttools/package.json",
        "A\ttools/bun.lock",
        "A\ttools/package.json",
      ]);
    }),
  );

  it.effect("saves a deletion and a rename you staged, and a folder that became a file", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;

      const folder = yield* folderWith({ "agents/mia.md": mia, "agents/tom.md": mia });

      yield* start(folder);
      yield* fileSystem.makeDirectory(`${folder}/skills/trips`, { recursive: true });
      yield* fileSystem.writeFileString(`${folder}/skills/trips/SKILL.md`, "Plan trips.\n");
      yield* current(folder);
      yield* git(folder, "rm", "--quiet", "agents/tom.md");
      yield* git(folder, "mv", "agents/mia.md", "agents/ana.md");
      yield* fileSystem.remove(`${folder}/skills/trips`, { recursive: true });
      yield* fileSystem.writeFileString(`${folder}/skills/trips`, "Plan trips.\n");

      const version = yield* current(folder);

      assert.isTrue(Option.isSome(version));
      assert.deepStrictEqual(
        yield* git(folder, "show", "--format=", "--name-status", "--no-renames"),
        [
          "A\tagents/ana.md",
          "D\tagents/mia.md",
          "D\tagents/tom.md",
          "A\tskills/trips",
          "D\tskills/trips/SKILL.md",
        ],
      );
      assert.deepStrictEqual(yield* git(folder, "status", "--porcelain"), []);

      // A file of your own that you track and edited: git then words "nothing to save" another way.
      yield* fileSystem.writeFileString(`${folder}/notes.md`, "Mine.\n");
      yield* git(folder, "add", "--force", "notes.md");
      yield* git(folder, "-c", "user.name=You", "-c", "user.email=you@x", "commit", "-qm", "Mine");
      yield* fileSystem.writeFileString(`${folder}/notes.md`, "Still mine.\n");

      const mine = yield* current(folder);

      // Only its line endings change, which the history doesn't hold: there is nothing to save, and no failure.
      yield* fileSystem.writeFileString(`${folder}/agents/ana.md`, mia.replaceAll("\n", "\r\n"));

      assert.deepStrictEqual(yield* current(folder), mine);
      assert.isTrue(Option.isSome(mine));
    }),
  );

  it.effect.each([
    { case: "a merge", command: ["merge", "theirs"] },
    { case: "a rebase", command: ["rebase", "theirs"] },
    { case: "a conflict that leaves no merge behind", command: ["cherry-pick", "-n", "theirs"] },
    { case: "a checkout of no branch", command: ["checkout", "--quiet", "--detach"] },
  ])("answers no version during $case, and saves nothing", ({ command }) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });

      const edit = (text: string) =>
        Effect.andThen(
          fileSystem.writeFileString(`${folder}/agents/mia.md`, text),
          current(folder),
        );

      yield* start(folder);
      yield* git(folder, "config", "user.name", "You");
      yield* git(folder, "config", "user.email", "you@example.com");
      yield* git(folder, "switch", "--quiet", "--create", "theirs");
      yield* edit("Theirs.\n");
      yield* git(folder, "switch", "--quiet", "main");
      yield* edit("Ours.\n");
      yield* git(folder, ...command);
      yield* fileSystem.writeFileString(`${folder}/agents/tom.md`, mia);

      const before = yield* git(folder, "rev-list", "--all", "--count");

      assert.deepStrictEqual(yield* current(folder), Option.none());
      assert.deepStrictEqual(yield* git(folder, "rev-list", "--all", "--count"), before);
    }),
  );

  it.effect(
    "saves only the workspace's own files, and none whose name says it holds a secret",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const folder = yield* folderWith({ "agents/mia.md": mia });

        yield* start(folder);

        yield* Effect.forEach(
          [
            "agents/mia.md",
            "skills/trips/SKILL.md",
            "notes/todo.md",
            ".obsidian/workspace.json",
            "id_ed25519",
            "credentials.json",
            ".npmrc",
            "agents/secrets.env",
            "agents/tls/server.pem",
            "agents/credentials.prod.json",
            "skills/deploy/.aws/config",
            "memory/id_rsa",
            "memory/.netrc",
            "agents/KEY.PEM",
            "agents/.git-credentials",
            "memory/vault.kdbx",
          ],
          (file) =>
            Effect.andThen(
              fileSystem.makeDirectory(path.dirname(`${folder}/${file}`), { recursive: true }),
              fileSystem.writeFileString(`${folder}/${file}`, "Not a real key.\n"),
            ),
        );
        yield* current(folder);

        assert.deepStrictEqual(yield* git(folder, "show", "--format=", "--name-status"), [
          "M\tagents/mia.md",
          "A\tskills/trips/SKILL.md",
        ]);
      }),
  );

  it.effect.each([
    { case: "a filter", config: (ran: string) => [["filter.x.clean", `touch ${ran}`]] },
    { case: "a file it includes", config: () => [["include.path", "../agents/extra.cfg"]] },
    {
      case: "a filter in its worktree config",
      config: (ran: string) => [
        ["extensions.worktreeConfig", "true"],
        ["--worktree", "filter.x.clean", `touch ${ran}`],
      ],
    },
    {
      case: "a remote's program",
      config: (ran: string) => [["remote.origin.uploadpack", `touch ${ran}`]],
    },
    {
      case: "a hook",
      config: (ran: string) => [
        ["hook.x.command", `touch ${ran}`],
        ["hook.x.event", "reference-transaction"],
      ],
    },
    { case: "a key goodbots doesn't know", config: () => [["later.program", "true"]] },
    {
      case: "a branch's key goodbots doesn't know",
      config: () => [["branch.main.mergeProgram", "true"]],
    },
    { case: "a program for ssh", config: (ran: string) => [["core.sshCommand", `touch ${ran}`]] },
  ])("runs no command the repository's config names through $case, and saves nothing", (given) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });
      const ran = `${folder}/filter-ran`;

      yield* start(folder);
      // Harmless today; an agent that can write files could add a filter to it tomorrow.
      yield* fileSystem.writeFileString(`${folder}/agents/extra.cfg`, "[user]\n\tname = You\n");
      yield* Effect.forEach(given.config(ran), (args) => git(folder, "config", ...args));
      yield* fileSystem.writeFileString(`${folder}/.gitattributes`, "* filter=x\n");
      yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be brief.\n`);

      // Once at a start, which reads the history, and once at a turn.
      yield* start(folder);

      assert.deepStrictEqual(yield* current(folder), Option.none());
      assert.isFalse(yield* fileSystem.exists(ran));
      assert.deepStrictEqual(yield* versions(folder), firstVersion);
    }),
  );

  it.effect("stops before the first version of a repository whose config names a filter", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;

      const folder = yield* folderWith({
        "goodbots.yaml": "",
        ".gitattributes": "* filter=x\n",
        "agents/mia.md": mia,
      });

      yield* git(folder, "init", "--quiet");
      yield* git(folder, "config", "filter.x.clean", `touch ${folder}/filter-ran`);

      assert.include(yield* refusal(folder), "sets filter.x.clean");
      assert.isFalse(yield* fileSystem.exists(`${folder}/filter-ran`));
    }),
  );

  it.effect("saves versions of a repository with the config a clone of your own has", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });

      yield* start(folder);

      yield* Effect.forEach(
        [
          ["user.name", "You"],
          ["user.email", "you@example.com"],
          ["remote.origin.url", "git@example.com:you/workspace.git"],
          ["remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*"],
          ["branch.main.remote", "origin"],
          ["branch.main.merge", "refs/heads/main"],
          ["branch.t3/plan.t3-merge-base", "main"],
          ["branch.t3/plan.t3-pull-request", "https://example.com/you/workspace/pull/1"],
          ["core.ignoreCase", "true"],
          ["alias.co", "!touch never-run"],
          ["credential.helper", "store"],
          ["http.proxy", "http://127.0.0.1:9"],
          ["pull.rebase", "true"],
        ],
        (args) => git(folder, "config", ...args),
      );
      yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be brief.\n`);

      assert.isTrue(Option.isSome(yield* current(folder)));
      assert.strictEqual((yield* versions(folder)).length, 1 + firstVersion.length);
    }),
  );

  it.effect(
    "runs no filter that a repository inside the workspace names, which it never reads",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folder = yield* folderWith({ "agents/mia.md": mia });
        const inner = `${folder}/skills/trips`;
        const ran = `${folder}/filter-ran`;
        const yours = ["-c", "user.name=You", "-c", "user.email=you@example.com"];

        yield* start(folder);
        yield* fileSystem.makeDirectory(inner, { recursive: true });
        yield* fileSystem.writeFileString(`${inner}/SKILL.md`, "Plan trips.\n");
        yield* fileSystem.writeFileString(`${inner}/.gitattributes`, "* filter=x\n");
        yield* git(inner, "init", "--quiet");
        yield* git(inner, "add", ".");
        yield* git(inner, ...yours, "commit", "--quiet", "--message=A skill");
        // You commit it as a submodule, then its config gains a filter.
        yield* git(folder, "add", "skills/trips");
        yield* git(folder, ...yours, "commit", "--quiet", "--message=Mine");
        yield* git(inner, "config", "filter.x.clean", `touch ${ran}`);
        yield* fileSystem.writeFileString(`${inner}/SKILL.md`, "Plan trains\n");
        yield* current(folder);

        assert.isFalse(yield* fileSystem.exists(ran));
      }),
  );

  it.effect("saves the workspace folder's files, wherever the repository's config points", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });

      yield* start(folder);
      yield* git(folder, "config", "core.worktree", yield* folderWith({}));
      yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be brief.\n`);

      const version = Option.getOrThrow(yield* current(folder));

      assert.include(yield* git(folder, "show", `${version}:agents/mia.md`), "Be brief.");
    }),
  );

  it.effect("answers no version when git can't commit an edit, never one without it", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });

      yield* start(folder);
      // A name that isn't UTF-8, which goodbots can't hand back to git.
      yield* Effect.promise(() =>
        Bun.$`printf hi > ${folder}/agents/$(printf 'caf\351.txt')`.quiet(),
      );
      yield* git(folder, "add", ".");
      yield* git(
        folder,
        "-c",
        "user.name=You",
        "-c",
        "user.email=you@example.com",
        "commit",
        "-qm",
        "mine",
      );
      yield* Effect.promise(() => Bun.$`rm ${folder}/agents/$(printf 'caf\351.txt')`.quiet());
      yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be brief.\n`);

      assert.deepStrictEqual(yield* current(folder), Option.none());
    }),
  );

  it.effect("tries again when another program moved the branch as it committed", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });

      // A git whose first commit fails the way git does when another commit landed first.
      const programs = yield* folderWith({
        git: `#!/bin/sh
case " $* " in *" commit "*)
  if [ ! -e "$0.failed" ]; then
    : > "$0.failed"
    echo "fatal: cannot lock ref 'HEAD': is at 2be9377 but expected 3a58e8c" >&2
    exit 128
  fi
esac
exec ${Bun.which("git")} "$@"
`,
      });

      yield* fileSystem.chmod(`${programs}/git`, 0o755);
      yield* start(folder);
      yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be brief.\n`);

      const version = yield* TestClock.withLive(current(folder)).pipe(
        Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ PATH: programs }))),
      );

      assert.isTrue(yield* fileSystem.exists(`${programs}/git.failed`));
      assert.deepStrictEqual(yield* git(folder, "rev-parse", "HEAD"), [Option.getOrThrow(version)]);
      assert.strictEqual((yield* versions(folder)).length, 1 + firstVersion.length);
    }),
  );

  it.effect("saves nothing for a file you staged and then deleted, and reads without writing", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });

      yield* start(folder);
      yield* fileSystem.writeFileString(`${folder}/agents/tom.md`, mia);
      yield* git(folder, "add", "agents/tom.md");
      yield* fileSystem.remove(`${folder}/agents/tom.md`);

      assert.deepStrictEqual(
        Option.toArray(yield* current(folder)),
        yield* git(folder, "rev-parse", "HEAD"),
      );
      assert.deepStrictEqual(yield* versions(folder), firstVersion);

      // A file whose time changed makes git want to refresh its index, which a read must not do.
      yield* fileSystem.utimes(`${folder}/agents/mia.md`, 1, 1);

      const index = yield* fileSystem.readFile(`${folder}/.git/index`);

      yield* current(folder);

      assert.deepStrictEqual(yield* fileSystem.readFile(`${folder}/.git/index`), index);
    }),
  );

  it.effect(
    "keeps each version it answers, and one of its own when the history stops holding it",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folder = yield* folderWith({ "agents/mia.md": mia });
        const yours = ["-c", "user.name=You", "-c", "user.email=you@example.com"];

        const kept = git(
          folder,
          "for-each-ref",
          "--format=%(refname) %(objectname)",
          "refs/goodbots",
        );

        const edit = (text: string) => fileSystem.writeFileString(`${folder}/agents/mia.md`, text);
        let logged = "";

        const logger = Logger.make(({ message }) => {
          logged += `${message}\n`;
        });

        yield* start(folder);

        // One goodbots, as it runs: it answers versions as you edit, switch branch, and amend one away.
        const [first, second, onIdea, amended] = yield* Versions.Service.use((service) =>
          Effect.gen(function* () {
            const answer = Effect.map(service.current, Option.getOrThrow);

            yield* edit("One.\n");

            const one = yield* answer;

            yield* edit("Two.\n");

            const two = yield* answer;
            const forward = yield* kept;

            yield* git(folder, "switch", "--quiet", "--create", "idea");
            yield* edit("An idea.\n");

            const idea = yield* answer;

            yield* git(folder, "switch", "--quiet", "main");
            yield* answer;

            const switched = logged;

            yield* edit("Three.\n");

            const three = yield* answer;

            yield* git(folder, ...yours, "commit", "--quiet", "--amend", "--message=Mine");
            yield* answer;

            assert.deepStrictEqual(forward, [`refs/goodbots/last-seen ${two}`]);
            assert.notInclude(switched, "rewritten");

            return [one, two, idea, three] as const;
          }),
        ).pipe(
          Effect.provide(GitWorkspace.layer({ folder })),
          Effect.provide(Logger.layer([logger])),
        );

        yield* git(folder, "branch", "--quiet", "-D", "idea");
        yield* git(folder, "reflog", "expire", "--expire-unreachable=now", "--all");
        yield* git(folder, "gc", "--quiet", "--prune=now");

        const [head] = yield* git(folder, "rev-parse", "HEAD");

        assert.deepStrictEqual(
          yield* Effect.forEach([first, second, onIdea, amended], (version) =>
            git(folder, "cat-file", "-t", version),
          ),
          Array.replicate(["commit"], 4),
        );
        assert.deepStrictEqual(
          yield* kept,
          [
            `refs/goodbots/kept/${amended} ${amended}`,
            `refs/goodbots/kept/${onIdea} ${onIdea}`,
            `refs/goodbots/last-seen ${head}`,
          ].sort(),
        );
        assert.include(
          logged,
          `rewritten. goodbots keeps the version before it as refs/goodbots/kept/${amended}`,
        );
      }),
  );

  it.effect("reads only the agent files a version can hold, and says which it skips", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });

      const agent = (n: number, name: string) =>
        String.replace("0001", `000${n}`)(String.replaceAll("Mia", name)(mia));

      const other = yield* folderWith({ "tom.md": agent(2, "Tom") });
      let logged = "";

      const logger = Logger.make(({ message }) => {
        logged += `${message}\n`;
      });

      yield* fileSystem.symlink(`${other}/tom.md`, `${folder}/agents/tom.md`);
      yield* fileSystem.writeFileString(`${folder}/agents/.ana.md`, agent(3, "Ana"));
      yield* fileSystem.writeFileString(
        `${folder}/agents/big.md`,
        `${agent(4, "Big")}${String.repeat(1024 * 1024)("a")}`,
      );
      // A pipe never ends, so reading it would hang the start.
      yield* Effect.promise(() => Bun.$`mkfifo ${folder}/agents/pipe.md`.quiet());

      const agents = yield* start(folder).pipe(Effect.provide(Logger.layer([logger])));

      assert.deepStrictEqual(agents, ["Mia"]);

      for (const file of ["tom.md", ".ana.md", "big.md", "pipe.md"]) {
        assert.include(logged, `Skipping agents/${file}`);
      }
    }),
  );

  it.effect("reads no agents from a folder that is a link, which no version can hold", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({});
      const other = yield* folderWith({ "mia.md": mia });

      yield* start(folder);
      yield* fileSystem.symlink(other, `${folder}/agents`);

      assert.deepStrictEqual(yield* start(folder), []);
      assert.isTrue(Option.isSome(yield* current(folder)));
    }),
  );

  it.effect.each([
    {
      case: "is ignored",
      file: "agents/tom.md",
      given: (folder: string) =>
        git(folder, "config", "core.excludesFile", `${folder}/agents/ignore`),
    },
    { case: "isn't text", file: "agents/mia.md", given: () => Effect.void },
    {
      case: "git was told not to watch",
      file: "agents/mia.md",
      given: (folder: string) => git(folder, "update-index", "--assume-unchanged", "agents/mia.md"),
    },
    {
      case: "has a name git holds in another case",
      file: "agents/mia.md",
      given: heldAsMIA,
    },
    {
      case: "you stopped tracking",
      file: "agents/mia.md",
      given: (folder: string) => git(folder, "rm", "--quiet", "--cached", "agents/mia.md"),
    },
  ])("answers no version while an agent file it reads $case", ({ file, given }) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });
      let logged = "";

      const logger = Logger.make(({ message }) => {
        logged += `${message}\n`;
      });

      yield* start(folder);
      yield* fileSystem.writeFileString(`${folder}/agents/ignore`, "tom.md\n");
      yield* fileSystem.writeFileString(`${folder}/${file}`, `${mia}\u0000`);
      yield* fileSystem.makeDirectory(`${folder}/memory`);
      yield* fileSystem.writeFileString(`${folder}/memory/trip.md`, "Sofi flies on Monday.\n");
      yield* given(folder);

      const version = yield* current(folder).pipe(Effect.provide(Logger.layer([logger])));

      assert.deepStrictEqual(version, Option.none());
      assert.include(logged, file);
      // Everything else you edited is saved all the same.
      assert.deepStrictEqual(yield* git(folder, "show", "HEAD:memory/trip.md"), [
        "Sofi flies on Monday.",
      ]);
    }),
  );

  it.effect("names the case when git ignoring case holds an agent file in another case", () =>
    Effect.gen(function* () {
      const folder = yield* folderWith({ "agents/mia.md": mia });
      let logged = "";

      const logger = Logger.make(({ message }) => {
        logged += `${message}\n`;
      });

      yield* start(folder);
      yield* heldAsMIA(folder);

      const version = yield* current(folder).pipe(Effect.provide(Logger.layer([logger])));

      assert.deepStrictEqual(version, Option.none());
      assert.include(
        logged,
        "agents/mia.md is an agent goodbots reads, but git holds it as agents/MIA.md and ignores case",
      );
    }),
  );

  it.effect("saves each edit in a repository set to stop looking at the files it commits", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });

      yield* start(folder);
      yield* git(folder, "config", "core.ignoreStat", "true");
      yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}One.\n`);
      yield* current(folder);
      yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Two.\n`);

      const version = Option.getOrThrow(yield* current(folder));

      assert.strictEqual(
        Array.last(yield* git(folder, "show", `${version}:agents/mia.md`)).pipe(Option.getOrThrow),
        "Two.",
      );
    }),
  );

  it.effect("answers no version while git isn't watching the settings a turn reads", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });

      yield* start(folder);

      const written = yield* fileSystem.readFileString(`${folder}/goodbots.yaml`);

      yield* git(folder, "update-index", "--assume-unchanged", "goodbots.yaml");
      yield* fileSystem.writeFileString(`${folder}/goodbots.yaml`, "model: openai/gpt-x\n");

      assert.include(written, "\nversion: 1\n");
      assert.deepStrictEqual(yield* current(folder), Option.none());
    }),
  );

  it.effect("never saves settings with a token itself in them, at the first start or later", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const token = "sk-placeholder-not-a-key";
      const written = `version: 1\nconnections:\n  a: { url: https://a.example, token: ${token} }\n`;
      const folder = yield* folderWith({ "goodbots.yaml": written, "agents/mia.md": mia });

      yield* start(folder);

      const first = yield* current(folder);

      yield* fileSystem.writeFileString(`${folder}/goodbots.yaml`, "version: 1\n");

      const fixed = yield* current(folder);

      yield* fileSystem.writeFileString(`${folder}/goodbots.yaml`, written);
      yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}One.\n`);

      const again = yield* current(folder);

      assert.deepStrictEqual(
        [first, Option.isSome(fixed), again],
        [Option.none(), true, Option.none()],
      );
      assert.notInclude(
        yield* git(folder, "log", "--all", "-p").pipe(Effect.map(Array.join("\n"))),
        token,
      );
      // Everything else you edited is saved all the same.
      assert.strictEqual(
        Array.last(yield* git(folder, "show", "HEAD:agents/mia.md")).pipe(Option.getOrThrow),
        "One.",
      );
    }),
  );

  it.effect("answers a version when the only file left out is one the agent reader skips", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });

      yield* start(folder);
      yield* fileSystem.writeFileString(
        `${folder}/agents/big.md`,
        String.repeat(1024 * 1024 + 1)("a"),
      );
      yield* fileSystem.writeFileString(`${folder}/agents/notes.txt`, "\u0000");
      yield* fileSystem.writeFileString(`${folder}/agents/.tom.md`, mia);
      yield* fileSystem.writeFileString(`${folder}/agents/README.md`, "# My agents\n");
      yield* fileSystem.writeFileString(
        `${folder}/.gitignore`,
        "agents/notes.txt\nagents/.tom.md\nagents/README.md\n",
      );

      assert.isTrue(Option.isSome(yield* current(folder)));
    }),
  );

  it.effect(
    "lists the versions that changed an agent's file, newest first, with who, when and why, a page at a time",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folder = yield* folderWith({ "agents/mia.md": mia, "agents/tom.md": mia });

        yield* start(folder);

        yield* Effect.forEach(Array.range(1, 21), (n) =>
          Effect.andThen(
            fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Edit ${n}.\n`),
            git(folder, ...you, "commit", "--quiet", "--all", `--message=Edit ${n}`, at(n)),
          ),
        );
        yield* fileSystem.writeFileString(`${folder}/agents/tom.md`, `${mia}Tom's.\n`);
        yield* git(folder, ...you, "commit", "--quiet", "--all", "--message=Tom's", at(22));
        yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}By hand.\n`);

        const { newest, older } = yield* Effect.gen(function* () {
          const versions = yield* Versions.Service;

          yield* versions.current;

          const newest = yield* versions.of(miaId);
          const older = yield* versions.of(miaId, newest.versions.at(-1)?.id);

          return { newest, older };
        }).pipe(Effect.provide(GitWorkspace.layer({ folder })));

        const [outside = "", ...edits] = Array.map(newest.versions, told);

        assert.match(outside, /^Outside goodbots, .*: Edited outside goodbots$/);
        assert.deepStrictEqual(edits.slice(0, 2), [
          "You, 2026-01-21T10:00:00.000Z: Edit 21",
          "You, 2026-01-20T10:00:00.000Z: Edit 20",
        ]);
        assert.lengthOf(edits, 19);
        assert.isTrue(newest.hasMore);
        assert.deepStrictEqual(
          Array.map(older.versions, ({ message }) => message),
          ["Edit 2", "Edit 1", "Set up goodbots"],
        );
        assert.isFalse(older.hasMore);
      }),
  );

  it.effect(
    "shows what a version changed in an agent's file by words, a first version as all added, and nothing for a version that left it alone",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;

        const folder = yield* folderWith({
          "agents/mia.md": "---\nname: Mia\n---\nPlan trips by train.\n",
        });

        yield* start(folder);

        yield* fileSystem.writeFileString(
          `${folder}/agents/mia.md`,
          "---\nname: Mia\n---\nPlan trips by boat.\n\nAsk first",
        );
        yield* fileSystem.writeFileString(`${folder}/agents/tom.md`, mia);

        const shown = yield* Effect.gen(function* () {
          const versions = yield* Versions.Service;

          yield* versions.current;

          const [edit, setUp] = Array.map((yield* versions.of(miaId)).versions, ({ id }) => id);
          const absent = CommitId.make("0".repeat(40));

          return {
            edit: yield* versions.diff(miaId, edit ?? absent),
            setUp: yield* versions.diff(miaId, setUp ?? absent),
            other: yield* Effect.flip(versions.diff(AgentId.make("tom"), setUp ?? absent)),
            unknown: yield* Effect.flip(versions.diff(miaId, absent)),
          };
        }).pipe(Effect.provide(GitWorkspace.layer({ folder })));

        assert.deepStrictEqual<unknown>(shown.edit.parts, [
          [
            [same("---")],
            [same("name: Mia")],
            [same("---")],
            [
              same("Plan trips by "),
              { kind: "removed", text: "train." },
              { kind: "added", text: "boat." },
            ],
            [],
            [{ kind: "added", text: "Ask first" }],
          ],
        ]);
        assert.deepStrictEqual<unknown>(shown.setUp.parts, [
          [
            [{ kind: "added", text: "---" }],
            [{ kind: "added", text: "name: Mia" }],
            [{ kind: "added", text: "---" }],
            [{ kind: "added", text: "Plan trips by train." }],
          ],
        ]);
        assert.deepStrictEqual(
          [shown.other._tag, shown.unknown._tag],
          ["VersionNotFound", "VersionNotFound"],
        );
      }),
  );

  it.effect(
    "tells which parts of an agent a version changed, and none when it made the file, only wrote it another way or left it unreadable",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folder = yield* folderWith({ "agents/mia.md": mia });

        yield* start(folder);

        yield* Effect.forEach(
          [
            "---\nname: Mia Two\nrules:\n  Forget: ask\n---\nHi.\n",
            "---\nrules: { Forget: ask } # Mine.\nname: Mia Two\n---\n\nHi.\n",
            // The instructions talk of rules, and only they changed.
            "---\nrules: { Forget: ask }\nname: Mia Two\n---\nrules:\n  Forget: never\n",
            // The same words, spaced anew.
            "---\nrules: { Forget: ask }\nname: Mia Two\n---\nrules:\n\n  Forget:   never\n",
            "---\nname: Mia Two\nmodel: exo/one\n---\nHi.\n",
            "---\nname: [\n---\nHi.\n",
          ],
          (content) =>
            Effect.andThen(
              fileSystem.writeFileString(`${folder}/agents/mia.md`, content),
              git(folder, ...you, "commit", "--quiet", "--all", "--message=Edit"),
            ),
        );

        const changed = yield* Effect.gen(function* () {
          const versions = yield* Versions.Service;

          return yield* Effect.forEach((yield* versions.of(miaId)).versions, ({ id }) =>
            versions.changed(miaId, id),
          );
        }).pipe(Effect.provide(GitWorkspace.layer({ folder })));

        assert.deepStrictEqual(changed, [
          [],
          ["model", "rules", "instructions"],
          [],
          ["instructions"],
          [],
          ["name", "rules"],
          [],
        ]);
      }),
  );

  it.effect(
    "lists a merge as one version, shows each part it changed apart, and no part for a version that changed only spacing",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const lines = Array.map(Array.range(1, 12), (n) => `Rule ${n}.`);
        const folder = yield* folderWith({ "agents/mia.md": `${Array.join(lines, "\n")}\n` });
        const file = `${folder}/agents/mia.md`;

        yield* start(folder);
        yield* git(folder, "switch", "--quiet", "--create", "side");
        yield* fileSystem.writeFileString(file, `First.\n${Array.join(lines.slice(1), "\n")}\n`);
        yield* git(folder, ...you, "commit", "--quiet", "--all", "--message=First");
        yield* fileSystem.writeFileString(
          file,
          `First.\n${Array.join(lines.slice(1, -1), "\n")}\nLast.\n`,
        );
        yield* git(folder, ...you, "commit", "--quiet", "--all", "--message=Last");
        yield* git(folder, "switch", "--quiet", "main");
        yield* git(folder, ...you, "merge", "--quiet", "--no-ff", "--message=Both", "side");
        yield* fileSystem.writeFileString(
          file,
          `First.\n\n${Array.join(lines.slice(1, -1), "\n")}\n  Last.\n`,
        );

        const shown = yield* Effect.gen(function* () {
          const versions = yield* Versions.Service;

          yield* versions.current;

          const page = yield* versions.of(miaId);
          const [spacing, merge] = Array.map(page.versions, ({ id }) => id);
          const absent = CommitId.make("0".repeat(40));

          return {
            messages: Array.map(page.versions, ({ message }) => message),
            merge: yield* versions.diff(miaId, merge ?? absent),
            spacing: yield* versions.diff(miaId, spacing ?? absent),
            afterUnknown: yield* versions.of(miaId, absent),
          };
        }).pipe(Effect.provide(GitWorkspace.layer({ folder })));

        assert.deepStrictEqual(shown.messages, [
          "Edited outside goodbots",
          "Both",
          "Set up goodbots",
        ]);
        assert.deepStrictEqual<unknown>(
          Array.map(shown.merge.parts, (part) =>
            Array.filter(part.flat(), ({ kind }) => kind !== "same"),
          ),
          [
            [
              { kind: "removed", text: "Rule 1." },
              { kind: "added", text: "First." },
            ],
            [
              { kind: "removed", text: "Rule 12." },
              { kind: "added", text: "Last." },
            ],
          ],
        );
        assert.deepStrictEqual(shown.spacing.parts, []);
        assert.deepStrictEqual(shown.afterUnknown, { versions: [], hasMore: false });
      }),
  );

  it.effect("reads no version of a repository whose config names a program, and says why", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });
      const logged: Array<unknown> = [];

      const logger = Logger.make(({ message }) => {
        logged.push(message);
      });

      yield* start(folder);

      const [version] = yield* git(folder, "rev-parse", "HEAD");

      yield* fileSystem.writeFileString(`${folder}/.gitattributes`, "*.md diff=mine\n");
      yield* git(folder, "config", "diff.mine.textconv", `sh -c 'touch "${folder}/ran"; cat "$0"'`);

      const shown = yield* Effect.gen(function* () {
        const versions = yield* Versions.Service;

        return {
          page: yield* versions.of(miaId),
          diff: yield* Effect.flip(versions.diff(miaId, CommitId.make(version ?? ""))),
        };
      }).pipe(
        Effect.provide(GitWorkspace.layer({ folder })),
        Effect.provide(Logger.layer([logger])),
      );

      assert.deepStrictEqual(shown.page, { versions: [], hasMore: false });
      assert.strictEqual(shown.diff._tag, "VersionNotFound");
      assert.include(`${logged.flat().at(-1)}`, "diff.mine.textconv");
      assert.isFalse(yield* fileSystem.exists(`${folder}/ran`));
    }),
  );

  it.effect(
    "restores an agent's file to an earlier version as a new version by you, which names the one it restores and its activity",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folder = yield* folderWith({ "agents/mia.md": mia, "agents/leo.md": mia });

        yield* start(folder);
        yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be brief.\n`);
        yield* git(folder, ...you, "commit", "--quiet", "--all", "--message=Ask for less");
        yield* fileSystem.writeFileString(`${folder}/agents/leo.md`, `${mia}Be bold.\n`);
        yield* git(folder, ...you, "commit", "--quiet", "--all", "--message=Embolden Leo");

        const [leos = ""] = yield* git(folder, "rev-parse", "HEAD");

        // A version on another branch, which History doesn't list.
        yield* git(folder, "checkout", "--quiet", "-b", "aside");
        yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be loud.\n`);
        yield* git(folder, ...you, "commit", "--quiet", "--all", "--message=Aside");

        const [aside = ""] = yield* git(folder, "rev-parse", "HEAD");

        yield* git(folder, "checkout", "--quiet", "-");
        yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be kind.\n`);

        const [first = ""] = yield* git(folder, "rev-list", "--max-parents=0", "HEAD");

        const { again, made, missing } = yield* Effect.gen(function* () {
          const versions = yield* Versions.Service;

          // The file reads that way after the first, so the second adds no version.
          const made = [
            yield* versions.restore(miaId, CommitId.make(first), byYou),
            yield* versions.restore(miaId, CommitId.make(first), byYou),
          ];

          const missing = yield* Effect.forEach([leos, aside, "1".repeat(40)], (id) =>
            Effect.flip(versions.restore(miaId, CommitId.make(id), byYou)),
          );

          return { again: yield* versions.of(miaId), made, missing };
        }).pipe(Effect.provide(GitWorkspace.layer({ folder })));

        const [head = ""] = yield* git(folder, "rev-parse", "HEAD");

        assert.deepStrictEqual(made, [Option.some(head), Option.none()]);
        assert.strictEqual(yield* fileSystem.readFileString(`${folder}/agents/mia.md`), mia);
        assert.strictEqual(
          yield* fileSystem.readFileString(`${folder}/agents/leo.md`),
          `${mia}Be bold.\n`,
        );
        assert.deepStrictEqual(
          Array.map(again.versions, ({ author, message }) => `${author}: ${message}`),
          [
            `You: Restored version ${first.slice(0, 7)}`,
            "Outside goodbots: Edited outside goodbots",
            "You: Ask for less",
            "goodbots: Set up goodbots",
          ],
        );
        assert.deepStrictEqual(
          yield* git(folder, "log", "--max-count=1", "--format=%(trailers:only,unfold)"),
          [`Restores: ${first}`, `Activity: ${byYou.activityId}`, ""],
        );
        assert.deepStrictEqual(
          Array.map(missing, ({ _tag }) => _tag),
          ["VersionNotFound", "VersionNotFound", "VersionNotFound"],
        );
      }),
  );

  it.effect.each([
    {
      case: "its config names a program",
      given: (folder: string) => git(folder, "config", "diff.mine.textconv", "cat"),
      edit: "Be brief.\n",
      why: "diff.mine.textconv",
    },
    {
      case: "no branch is checked out",
      given: (folder: string) => git(folder, "checkout", "--quiet", "--detach"),
      edit: "",
      why: "no branch checked out",
    },
    {
      case: "the file grew past what a version holds",
      given: () => Effect.void,
      edit: "Be brief.\n".repeat(110_000),
      why: "History can't hold it",
    },
  ])(
    "refuses to restore while $case, and leaves the file as it is and nothing staged",
    ({ given, edit, why }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folder = yield* folderWith({ "agents/mia.md": mia });

        yield* start(folder);
        yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be kind.\n`);
        yield* git(folder, ...you, "commit", "--quiet", "--all", "--message=Ask for kindness");
        yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be kind.\n${edit}`);
        yield* given(folder);

        const [first = ""] = yield* git(folder, "rev-list", "--max-parents=0", "HEAD");

        const refused = yield* Versions.Service.use((versions) =>
          Effect.flip(versions.restore(miaId, CommitId.make(first), byYou)),
        ).pipe(Effect.provide(GitWorkspace.layer({ folder })));

        assert.include(Predicate.isTagged(refused, "SaveRefused") ? refused.reason : "", why);
        assert.strictEqual(
          yield* fileSystem.readFileString(`${folder}/agents/mia.md`),
          `${mia}Be kind.\n${edit}`,
        );
        assert.deepStrictEqual(yield* git(folder, "diff", "--cached", "--name-only"), []);
      }),
  );

  it.effect("saves as a version an edit you made while a restore ran, and then restores", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });

      // A git that edits Mia's file once, as the restore asks it for the old file.
      const programs = yield* folderWith({
        git: `#!/bin/sh
case " $* " in *" checkout "*)
  if [ ! -e "$0.edited" ]; then
    : > "$0.edited"
    echo "Be late." >> ${folder}/agents/mia.md
  fi
esac
exec ${Bun.which("git")} "$@"
`,
      });

      yield* fileSystem.chmod(`${programs}/git`, 0o755);
      yield* start(folder);
      yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be brief.\n`);

      const [first = ""] = yield* git(folder, "rev-list", "--max-parents=0", "HEAD");

      yield* Versions.Service.use((versions) =>
        versions.restore(miaId, CommitId.make(first), byYou),
      ).pipe(
        Effect.provide(GitWorkspace.layer({ folder })),
        Effect.provide(
          ConfigProvider.layer(
            ConfigProvider.fromUnknown({ PATH: `${programs}:${process.env["PATH"]}` }),
          ),
        ),
      );

      assert.isTrue(yield* fileSystem.exists(`${programs}/git.edited`));
      assert.strictEqual(yield* fileSystem.readFileString(`${folder}/agents/mia.md`), mia);
      assert.deepStrictEqual(yield* git(folder, "log", "--format=%s", "--max-count=3"), [
        `Restored version ${first.slice(0, 7)}`,
        "Edited outside goodbots",
        "Edited outside goodbots",
      ]);
      assert.deepStrictEqual(yield* git(folder, "show", "HEAD~1:agents/mia.md"), [
        ...String.split(String.trim(mia), "\n"),
        "Be brief.",
        "Be late.",
      ]);
      assert.deepStrictEqual(yield* git(folder, "status", "--porcelain"), []);
    }),
  );

  it.effect("saves as a version an edit you made as a restore looked for its version", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });

      // A git that edits Mia's file once, as the restore checks that the version holds the file.
      const programs = yield* folderWith({
        git: `#!/bin/sh
case " $* " in *" cat-file "*)
  if [ ! -e "$0.edited" ]; then
    : > "$0.edited"
    echo "Be late." >> ${folder}/agents/mia.md
  fi
esac
exec ${Bun.which("git")} "$@"
`,
      });

      yield* fileSystem.chmod(`${programs}/git`, 0o755);
      yield* start(folder);

      const [first = ""] = yield* git(folder, "rev-list", "--max-parents=0", "HEAD");

      yield* Versions.Service.use((versions) =>
        versions.restore(miaId, CommitId.make(first), byYou),
      ).pipe(
        Effect.provide(GitWorkspace.layer({ folder })),
        Effect.provide(
          ConfigProvider.layer(
            ConfigProvider.fromUnknown({ PATH: `${programs}:${process.env["PATH"]}` }),
          ),
        ),
      );

      assert.strictEqual(yield* fileSystem.readFileString(`${folder}/agents/mia.md`), mia);
      assert.deepStrictEqual(yield* git(folder, "log", "--format=%s", "--max-count=2"), [
        `Restored version ${first.slice(0, 7)}`,
        "Edited outside goodbots",
      ]);
    }),
  );

  it.effect("gives up a restore, saying why, on a file you keep editing as it runs", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });

      // A git that edits Mia's file each time the restore asks it for the old file.
      const programs = yield* folderWith({
        git: `#!/bin/sh
case " $* " in *" checkout "*)
  echo "Be late." >> ${folder}/agents/mia.md
esac
exec ${Bun.which("git")} "$@"
`,
      });

      yield* fileSystem.chmod(`${programs}/git`, 0o755);
      yield* start(folder);

      const [first = ""] = yield* git(folder, "rev-list", "--max-parents=0", "HEAD");

      yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be brief.\n`);

      const refused = yield* Versions.Service.use((versions) =>
        Effect.flip(versions.restore(miaId, CommitId.make(first), byYou)),
      ).pipe(
        Effect.provide(GitWorkspace.layer({ folder })),
        Effect.provide(
          ConfigProvider.layer(
            ConfigProvider.fromUnknown({ PATH: `${programs}:${process.env["PATH"]}` }),
          ),
        ),
      );

      assert.include(
        Predicate.isTagged(refused, "SaveRefused") ? refused.reason : "",
        "changed while goodbots was restoring it",
      );
      assert.strictEqual(
        yield* fileSystem.readFileString(`${folder}/agents/mia.md`),
        `${mia}Be brief.\nBe late.\nBe late.\n`,
      );
      assert.deepStrictEqual(yield* git(folder, "show", "HEAD:agents/mia.md"), [
        ...String.split(String.trim(mia), "\n"),
        "Be brief.",
        "Be late.",
      ]);
      assert.deepStrictEqual(yield* git(folder, "diff", "--cached", "--name-only"), []);
    }),
  );

  it.effect("restores an agent while another agent's file is one History can't hold", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });

      yield* start(folder);
      yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be brief.\n`);
      yield* fileSystem.writeFileString(`${folder}/.gitignore`, "agents/leo.md\n");
      yield* fileSystem.writeFileString(`${folder}/agents/leo.md`, mia);

      const [first = ""] = yield* git(folder, "rev-list", "--max-parents=0", "HEAD");

      const made = yield* Versions.Service.use((versions) =>
        versions.restore(miaId, CommitId.make(first), byYou),
      ).pipe(Effect.provide(GitWorkspace.layer({ folder })));

      assert.isTrue(Option.isSome(made));
      assert.strictEqual(yield* fileSystem.readFileString(`${folder}/agents/mia.md`), mia);
      assert.deepStrictEqual(yield* git(folder, "log", "--format=%s", "--max-count=2"), [
        `Restored version ${first.slice(0, 7)}`,
        "Edited outside goodbots",
      ]);
    }),
  );

  it.effect(
    "fails a restore as a fault, with no reason to show, when git can't read its own files",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folder = yield* folderWith({ "agents/mia.md": mia });

        yield* start(folder);
        yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be kind.\n`);
        yield* fileSystem.writeFileString(`${folder}/.git/index`, "not an index");

        const [first = ""] = yield* git(folder, "rev-list", "--max-parents=0", "HEAD");

        const failed = yield* Versions.Service.use((versions) =>
          Effect.exit(versions.restore(miaId, CommitId.make(first), byYou)),
        ).pipe(Effect.provide(GitWorkspace.layer({ folder })));

        assert.isTrue(
          Predicate.isTagged(
            Result.getOrUndefined(Exit.findDefect(failed)),
            "WorkspaceHistory.GitFailed",
          ),
        );
        assert.strictEqual(
          yield* fileSystem.readFileString(`${folder}/agents/mia.md`),
          `${mia}Be kind.\n`,
        );
      }),
  );

  it.effect.each([
    { client: "Claude Code", author: "Claude Code <client@goodbots.invalid>" },
    { client: "evil <a@b.c> x", author: "evil  a@b.c  x <client@goodbots.invalid>" },
    { client: "<>", author: "unnamed <client@goodbots.invalid>" },
  ])(
    "names an outside client $client as a restore's author, in goodbots' own address",
    ({ client, author }) =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folder = yield* folderWith({ "agents/mia.md": mia });

        yield* start(folder);
        yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be brief.\n`);

        const [first = ""] = yield* git(folder, "rev-list", "--max-parents=0", "HEAD");

        yield* Versions.Service.use((versions) =>
          versions.restore(miaId, CommitId.make(first), {
            ...byYou,
            actor: Actor.cases.Outside.make({ client }),
          }),
        ).pipe(Effect.provide(GitWorkspace.layer({ folder })));

        assert.deepStrictEqual(yield* git(folder, "log", "--max-count=1", "--format=%an <%ae>"), [
          author,
        ]);
      }),
  );

  it.effect(
    "saves a new agent as a version by you that names its activity, beside the edits made outside, and never over a file",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;

        const folder = yield* folderWith({
          "agents/mia.md": mia,
          "agents/tom.md": "no agent",
          "agents/ben.md/notes.md": "A folder.",
        });

        yield* start(folder);
        yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be brief.\n`);

        const { made, taken, recorded } = yield* Effect.gen(function* () {
          const agents = yield* Agents.Service;
          const versions = yield* Versions.Service;

          const create = (id: string) => {
            const agentId = AgentId.make(id);

            return versions.save(
              WorkspaceSave.cases.AgentCreated.make({ agentId }),
              byYou,
              agents.create(agentId, { name: "Leo", instructions: "Be bold." }),
            );
          };

          return {
            made: yield* create("leo"),
            taken: yield* Effect.forEach(["tom", "ben"], (id) => Effect.flip(create(id))),
            recorded: yield* versions.recorded,
          };
        }).pipe(Effect.provide(GitWorkspace.layer({ folder })));

        const [head = ""] = yield* git(folder, "rev-parse", "HEAD");

        assert.deepStrictEqual(made, Option.some(head));
        assert.deepStrictEqual(
          Array.map(taken, ({ _tag }) => _tag),
          ["AgentIdTaken", "AgentIdTaken"],
        );
        assert.strictEqual(yield* fileSystem.readFileString(`${folder}/agents/tom.md`), "no agent");
        assert.deepStrictEqual(yield* versions(folder), [
          "You: Created",
          "Outside goodbots: Edited outside goodbots",
          ...firstVersion,
        ]);
        assert.deepStrictEqual(yield* git(folder, "show", "--format=", "--name-only"), [
          "agents/leo.md",
        ]);
        assert.deepStrictEqual(
          Array.map(recorded, ({ id, actor, action }) => ({ id, actor, action })),
          [
            {
              id: byYou.activityId,
              actor: byYou.actor,
              action: Action.cases.AgentCreated.make({
                agentId: AgentId.make("leo"),
                version: CommitId.make(head),
              }),
            },
          ],
        );
      }),
  );

  it.effect.each([
    {
      case: "git ignores it",
      given: (folder: string) =>
        FileSystem.FileSystem.use((fileSystem) =>
          fileSystem.writeFileString(`${folder}/.gitignore`, "agents/leo.md\n"),
        ),
      why: "History can't hold it",
    },
    {
      case: "no branch is checked out",
      given: (folder: string) => git(folder, "checkout", "--quiet", "--detach"),
      why: "no branch checked out",
    },
  ])("refuses a new agent while $case, and leaves no file and nothing staged", ({ given, why }) =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });
      const leo = AgentId.make("leo");

      yield* start(folder);
      yield* given(folder);

      const refused = yield* Effect.gen(function* () {
        const agents = yield* Agents.Service;
        const versions = yield* Versions.Service;

        return yield* Effect.flip(
          versions.save(
            WorkspaceSave.cases.AgentCreated.make({ agentId: leo }),
            byYou,
            agents.create(leo, { name: "Leo", instructions: "Hi." }),
          ),
        );
      }).pipe(Effect.provide(GitWorkspace.layer({ folder })));

      assert.include(Predicate.isTagged(refused, "SaveRefused") ? refused.reason : "", why);
      assert.isFalse(yield* fileSystem.exists(`${folder}/agents/leo.md`));
      assert.deepStrictEqual(yield* git(folder, "diff", "--cached", "--name-only"), []);
    }),
  );

  it.effect("keeps a new agent's file you edited while git refused it", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });
      const leo = AgentId.make("leo");

      // A git that edits Leo's file as it is committed, and fails to commit it.
      const programs = yield* folderWith({
        git: `#!/bin/sh
case " $* " in *" commit "*Created*)
  echo "Be late." >> ${folder}/agents/leo.md
  exit 128
esac
exec ${Bun.which("git")} "$@"
`,
      });

      yield* fileSystem.chmod(`${programs}/git`, 0o755);
      yield* start(folder);

      const exit = yield* Effect.gen(function* () {
        const agents = yield* Agents.Service;
        const versions = yield* Versions.Service;

        return yield* Effect.exit(
          versions.save(
            WorkspaceSave.cases.AgentCreated.make({ agentId: leo }),
            byYou,
            agents.create(leo, { name: "Leo", instructions: "Hi." }),
          ),
        );
      }).pipe(
        Effect.provide(GitWorkspace.layer({ folder })),
        Effect.provide(
          ConfigProvider.layer(
            ConfigProvider.fromUnknown({ PATH: `${programs}:${process.env["PATH"]}` }),
          ),
        ),
      );

      assert.isTrue(Exit.isFailure(exit));
      assert.include(yield* fileSystem.readFileString(`${folder}/agents/leo.md`), "Be late.");
      assert.deepStrictEqual(yield* git(folder, "diff", "--cached", "--name-only"), []);
    }),
  );

  it.effect("saves an edit as a version by you, and puts the file back when git refuses it", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "agents/mia.md": mia });

      yield* start(folder);

      const edit = (instructions: string) =>
        Effect.gen(function* () {
          const agents = yield* Agents.Service;
          const versions = yield* Versions.Service;
          const { agent, digest } = yield* agents.open(miaId);

          const made = yield* Effect.result(
            versions.save(
              WorkspaceSave.cases.AgentEdited.make({ agentId: miaId }),
              byYou,
              agents.edit(miaId, { name: agent.name, instructions }, digest),
            ),
          );

          return { made, recorded: yield* versions.recorded };
        }).pipe(Effect.provide(GitWorkspace.layer({ folder })));

      const { recorded } = yield* edit("Be brief.");
      const saved = yield* fileSystem.readFileString(`${folder}/agents/mia.md`);

      yield* git(folder, "checkout", "--quiet", "--detach");

      const refused = yield* edit("Be late.");

      assert.include(saved, "Be brief.");
      assert.deepStrictEqual(yield* versions(folder), ["You: Edited", ...firstVersion]);
      assert.deepStrictEqual(
        Array.map(recorded, ({ action }) => action._tag),
        ["AgentEdited"],
      );
      assert.isTrue(Result.isFailure(refused.made));
      assert.strictEqual(yield* fileSystem.readFileString(`${folder}/agents/mia.md`), saved);
    }),
  );

  it.effect("saves a connection's change as a version by you, and tells it from the version", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "goodbots.yaml": "version: 1\n" });
      const connectionId = ConnectionId.make("notes");

      yield* start(folder);

      const { twice, gone, recorded } = yield* Effect.gen(function* () {
        const settings = yield* Settings.Service;
        const versions = yield* Versions.Service;

        const add = settings.addConnection(
          ConnectionId.make("notes"),
          Reach.cases.Web.make({
            url: "https://n.example/mcp",
            signsIn: SignsIn.cases.AsItAsks.make({}),
          }),
        );

        yield* versions.save(
          WorkspaceSave.cases.ConnectionChanged.make({ connectionId, change: "added" }),
          byYou,
          add,
        );

        return {
          twice: yield* Effect.flip(add),
          gone: yield* Effect.flip(settings.changeConnection(ConnectionId.make("mail"), "removed")),
          recorded: yield* versions.recorded,
        };
      }).pipe(Effect.provide(GitWorkspace.layer({ folder })));

      assert.deepStrictEqual([twice._tag, gone._tag], ["ConnectionIdTaken", "ConnectionNotFound"]);
      assert.include(
        yield* fileSystem.readFileString(`${folder}/goodbots.yaml`),
        "notes: https://n.example/mcp",
      );
      assert.deepStrictEqual(yield* versions(folder), [
        "You: Added the connection notes",
        ...firstVersion,
      ]);
      const [head = ""] = yield* git(folder, "rev-parse", "HEAD");
      const version = CommitId.make(head);

      assert.deepStrictEqual(
        Array.map(recorded, ({ action }) => action),
        [Action.cases.ConnectionChanged.make({ connectionId, change: "added", version })],
      );
    }),
  );

  it.effect("saves a setting you chose as a version by you, and tells it from the version", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "goodbots.yaml": "version: 1\n" });
      const model = "openrouter/anthropic/claude-x";
      const timezone = DateTime.zoneMakeNamedUnsafe("America/Lima");
      const chosen = WorkspaceSave.cases.ModelChosen.make({ model });
      const set = WorkspaceSave.cases.TimezoneSet.make({ timezone, from: "browser" });

      yield* start(folder);

      const { made, recorded } = yield* Effect.gen(function* () {
        const settings = yield* Settings.Service;
        const versions = yield* Versions.Service;

        const made = [
          yield* versions.save(chosen, byYou, settings.chooseModel(model)),
          yield* versions.save(set, byYou, settings.setTimezone(timezone)),
        ];

        return { made: Array.getSomes(made), recorded: yield* versions.recorded };
      }).pipe(Effect.provide(GitWorkspace.layer({ folder })));

      assert.strictEqual(
        yield* fileSystem.readFileString(`${folder}/goodbots.yaml`),
        `version: 1\nmodel: ${model}\ntimezone: America/Lima\n`,
      );
      assert.deepStrictEqual(yield* versions(folder), [
        "You: Set the time zone to America/Lima",
        `You: Chose ${model}`,
        ...firstVersion,
      ]);

      const [first, second] = made;

      assert.isDefined(first);
      assert.isDefined(second);
      assert.deepStrictEqual(
        Array.map(recorded, ({ action }) => action),
        [
          Action.cases.TimezoneSet.make({ timezone, from: "browser", version: second }),
          Action.cases.ModelChosen.make({ model, version: first }),
        ],
      );
    }),
  );

  it.effect("adds nothing to an emptied goodbots.yaml, whose lost rules have every tool ask", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({ "goodbots.yaml": "\n" });

      const refused = yield* Settings.Service.use((settings) =>
        settings.addConnection(
          ConnectionId.make("notes"),
          Reach.cases.Web.make({
            url: "https://n.example/mcp",
            signsIn: SignsIn.cases.AsItAsks.make({}),
          }),
        ),
      ).pipe(Effect.flip, Effect.provide(GitWorkspace.layer({ folder })));

      assert.strictEqual(refused._tag, "SaveRefused");
      assert.strictEqual(yield* fileSystem.readFileString(`${folder}/goodbots.yaml`), "\n");
    }),
  );

  it.effect("says which line to fix when a change can't be saved for another line", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const token = "sk-placeholder-not-a-key";
      const written = `version: 1\nconnections:\n  a: https://a.example\n  b: { url: https://b.example, token: ${token} }\n`;
      const folder = yield* folderWith({ "goodbots.yaml": written });
      const connectionId = ConnectionId.make("a");

      const reason = yield* Effect.gen(function* () {
        const settings = yield* Settings.Service;
        const versions = yield* Versions.Service;

        return yield* versions
          .save(
            WorkspaceSave.cases.ConnectionChanged.make({ connectionId, change: "turned off" }),
            byYou,
            settings.changeConnection(connectionId, "turned off"),
          )
          .pipe(
            Effect.as("saved"),
            Effect.catchTag("SaveRefused", ({ reason }) => Effect.succeed(reason)),
          );
      }).pipe(Effect.provide(GitWorkspace.layer({ folder })));

      assert.match(reason, /^goodbots\.yaml line 4, connections\.b: .+ Fix that first:/);
      assert.notInclude(reason, token);
      assert.strictEqual(yield* fileSystem.readFileString(`${folder}/goodbots.yaml`), written);
    }),
  );

  it.effect("writes goodbots.yaml where it is, as private as it was, and says when it can't", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const folder = yield* folderWith({});
      const elsewhere = yield* fileSystem.makeTempDirectoryScoped();
      const real = `${elsewhere}/mine.yaml`;

      yield* fileSystem.writeFileString(real, "\uFEFFversion: 1\n");
      yield* fileSystem.chmod(real, 0o640);
      yield* fileSystem.symlink(real, `${folder}/goodbots.yaml`);

      const add = (name: string) =>
        Settings.Service.use((settings) =>
          settings.addConnection(
            ConnectionId.make(name),
            Reach.cases.Web.make({
              url: "https://n.example/mcp",
              signsIn: SignsIn.cases.AsItAsks.make({}),
            }),
          ),
        ).pipe(Effect.provide(GitWorkspace.layer({ folder })));

      const reasonOf = Effect.fnUntraced(function* (name: string) {
        const refused = yield* Effect.flip(add(name));

        return "reason" in refused ? refused.reason : refused._tag;
      });

      yield* add("notes");

      const saved = "\uFEFFversion: 1\nconnections:\n  notes: https://n.example/mcp\n";

      assert.strictEqual(
        new TextDecoder("utf-8", { ignoreBOM: true }).decode(yield* fileSystem.readFile(real)),
        saved,
      );
      assert.strictEqual((yield* fileSystem.stat(real)).mode & 0o777, 0o640);
      assert.strictEqual(yield* fileSystem.readLink(`${folder}/goodbots.yaml`), real);

      yield* fileSystem.chmod(real, 0o440);
      assert.include(yield* reasonOf("mail"), `may not write ${real}`);

      yield* fileSystem.chmod(real, 0o640);
      yield* fileSystem.chmod(elsewhere, 0o500);
      assert.include(yield* reasonOf("mail"), `may not write ${real}`);

      yield* fileSystem.chmod(elsewhere, 0o700);
      yield* fileSystem.writeFile(real, new Uint8Array([0x61, 0x3a, 0x20, 0xff]));
      assert.include(yield* reasonOf("mail"), "holds something that isn't");
    }),
  );

  it.effect("writes a new agent without a version where there is no git", () =>
    Effect.gen(function* () {
      const folder = yield* folderWith({});
      const leo = AgentId.make("leo");

      const { made, names } = yield* Effect.gen(function* () {
        const agents = yield* Agents.Service;
        const versions = yield* Versions.Service;

        const made = yield* versions.save(
          WorkspaceSave.cases.AgentCreated.make({ agentId: leo }),
          byYou,
          agents.create(leo, { name: "Leo", instructions: "Hi." }),
        );

        return { made, names: Array.map(yield* agents.list, ({ name }) => name) };
      }).pipe(
        Effect.provide(GitWorkspace.layer({ folder })),
        Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ PATH: folder }))),
      );

      assert.deepStrictEqual([made, names], [Option.none(), ["Leo"]]);
    }),
  );

  it.effect(
    "tells the activity of the restores goodbots made, from their versions, and of no commit that only claims one",
    () =>
      Effect.gen(function* () {
        const fileSystem = yield* FileSystem.FileSystem;
        const folder = yield* folderWith({ "agents/mia.md": mia });

        yield* start(folder);
        yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be brief.\n`);

        const [first = ""] = yield* git(folder, "rev-list", "--max-parents=0", "HEAD");

        const { made, recorded } = yield* Effect.gen(function* () {
          const versions = yield* Versions.Service;
          const made = yield* versions.restore(miaId, CommitId.make(first), byYou);

          yield* fileSystem.writeFileString(`${folder}/agents/mia.md`, `${mia}Be kind.\n`);
          yield* git(
            folder,
            ...you,
            "commit",
            "--quiet",
            "--all",
            "--message=Mine",
            `--message=Restores: ${first}\nActivity: act_0193b2c4-5d6e-7f80-9a1b-000000000002`,
          );

          return { made, recorded: yield* versions.recorded };
        }).pipe(Effect.provide(GitWorkspace.layer({ folder })));

        assert.deepStrictEqual(
          Array.map(recorded, ({ id, actor, action }) => ({ id, actor, action })),
          [
            {
              id: byYou.activityId,
              actor: byYou.actor,
              action: Action.cases.AgentRestored.make({
                agentId: miaId,
                restored: CommitId.make(first),
                version: Option.getOrThrow(made),
              }),
            },
          ],
        );
      }),
  );
});
