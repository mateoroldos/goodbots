import {
  Array,
  Config,
  Effect,
  FileSystem,
  Layer,
  Path,
  Predicate,
  Record,
  Schedule,
  Schema,
  Stream,
  String,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

export interface Options {
  /** The workspace folder, as an absolute path; its history lives in its own `.git/`. */
  readonly folder: string;
}

class GitFailed extends Schema.TaggedError<GitFailed, { readonly brand: unique symbol }>()(
  "WorkspaceHistory.GitFailed",
  { folder: Schema.String, command: Schema.String, stderr: Schema.String },
) {
  override get message() {
    return `git ${this.command} failed in ${this.folder}: ${String.trim(this.stderr)}`;
  }
}

/** Another program holds one of git's locks. goodbots waits for it and never removes it. */
class GitLocked extends Schema.TaggedError<GitLocked, { readonly brand: unique symbol }>()(
  "WorkspaceHistory.GitLocked",
  { folder: Schema.String, stderr: Schema.String },
) {
  override get message() {
    return `Another program is using git in ${this.folder}. If none is, delete the lock file git names: ${String.trim(this.stderr)}`;
  }
}

/** No git, or one too old to run what goodbots asks of it. */
class GitUnavailable extends Schema.TaggedError<
  GitUnavailable,
  { readonly brand: unique symbol }
>()("WorkspaceHistory.GitUnavailable", { found: Schema.String }) {}

/** The first git whose `init` names the branch. */
const oldestGit = { major: 2, minor: 28 };

/** Never in the history, whatever the workspace's own `.gitignore` says: secrets, and what a first start cut short left. */
const excluded = [".env", ".env.*", ".envrc", ".goodbots-*"];

/** Files a history starts with, unless the workspace has its own. */
const gitFiles = {
  ".gitattributes": "* text=auto eol=lf\n",
  ".gitignore": ".env\n.env.*\n.envrc\n.DS_Store\n.goodbots-*\n",
};

/** The history holds text: a larger file is left out of it. */
const maxBytes = 1024 * 1024;

/** goodbots' own settings, which win over the same ones in the repository's config: no hook or file monitor runs. */
const settings = {
  "safe.directory": "*",
  "core.hooksPath": "/dev/null",
  "core.fsmonitor": "false",
  // Flushed to disk before the history moves into place, so a power cut can't empty it. Git before 2.36 ignores it.
  "core.fsync": "all",
  "core.autocrlf": "false",
  "commit.gpgSign": "false",
  "gc.auto": "0",
  "maintenance.auto": "false",
};

const settingArguments = Array.flatMap(Record.toEntries(settings), ([name, value]) => [
  "-c",
  `${name}=${value}`,
]);

/**
 * Runs git in `folder` on the repository at `gitDir`, and answers what it prints. It gets no variables but these, so
 * goodbots' keys never reach it, and none of your global or system config; the repository's own config still applies.
 */
const makeGit = Effect.fnUntraced(function* (folder: string, gitDir: string) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const searchPath = yield* Config.String("PATH");

  const env = {
    PATH: searchPath,
    GIT_DIR: gitDir,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_LITERAL_PATHSPECS: "1",
    GIT_AUTHOR_NAME: "goodbots",
    GIT_AUTHOR_EMAIL: "goodbots@goodbots.invalid",
    GIT_COMMITTER_NAME: "goodbots",
    GIT_COMMITTER_EMAIL: "goodbots@goodbots.invalid",
  };

  const run = Effect.fnUntraced(function* (args: ReadonlyArray<string>, input: string) {
    const command = ChildProcess.make("git", [...settingArguments, ...args], {
      cwd: folder,
      env,
      stdin: Stream.make(new TextEncoder().encode(input)),
    });

    const child = yield* spawner
      .spawn(command)
      .pipe(
        Effect.catchReason("PlatformError", "NotFound", () =>
          Effect.fail(new GitUnavailable({ found: "none" })),
        ),
      );

    const [stdout, stderr, exitCode] = yield* Effect.all(
      [
        Stream.mkString(Stream.decodeText(child.stdout)),
        Stream.mkString(Stream.decodeText(child.stderr)),
        child.exitCode,
      ],
      { concurrency: "unbounded" },
    );

    if (exitCode === 0) {
      return stdout;
    }

    if (String.includes("File exists")(stderr)) {
      return yield* new GitLocked({ folder, stderr });
    }

    return yield* new GitFailed({ folder, command: Array.join(args, " "), stderr });
  }, Effect.scoped);

  // Two seconds of waiting, longer than any command another program runs on its own.
  return (args: ReadonlyArray<string>, input: string = "") =>
    run(args, input).pipe(
      Effect.retry({
        schedule: Schedule.spaced("100 millis"),
        times: 20,
        while: Predicate.isTagged("WorkspaceHistory.GitLocked"),
      }),
    );
});

type Git = Effect.Success<ReturnType<typeof makeGit>>;

/** Fails when git is missing, only pretends to be there, as on macOS without its developer tools, or is too old. */
const requireGit = Effect.fnUntraced(function* (git: Git) {
  const printed = yield* git(["--version"]).pipe(
    Effect.catchTag("WorkspaceHistory.GitFailed", () =>
      Effect.fail(new GitUnavailable({ found: "none" })),
    ),
  );

  const [, major = "0", minor = "0"] = /(\d+)\.(\d+)/.exec(printed) ?? [];

  if (
    Number(major) < oldestGit.major ||
    (Number(major) === oldestGit.major && Number(minor) < oldestGit.minor)
  ) {
    return yield* new GitUnavailable({ found: String.trim(printed) });
  }
});

/** Stages every file the history may hold and doesn't yet. All that goodbots commits goes through here. */
const stage = Effect.fnUntraced(function* (folder: string, git: Git) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const isText = Effect.fnUntraced(function* (file: string) {
    const target = path.join(folder, file);
    const { type, size } = yield* fileSystem.stat(target);

    if (type !== "File" || size > maxBytes) {
      return false;
    }

    return !(yield* fileSystem.readFile(target)).includes(0);
  });

  const found = yield* git([
    "ls-files",
    "--others",
    "--exclude-standard",
    ...Array.map(excluded, (pattern) => `--exclude=${pattern}`),
    "-z",
  ]);

  const kept = yield* Effect.filter(
    Array.filter(String.split(found, "\0"), String.isNonEmpty),
    (file) =>
      isText(file).pipe(
        Effect.orElseSucceed(() => false),
        Effect.tap((text) =>
          text
            ? Effect.void
            : Effect.logWarning(`Leaving ${file} out of History: it isn't a text file under 1 MiB`),
        ),
      ),
  );

  yield* git(["add", "--pathspec-from-file=-", "--pathspec-file-nul"], Array.join(kept, "\0"));
});

/** Saves the first version: every text file in `folder`. */
const saveFirst = Effect.fnUntraced(function* (folder: string, git: Git) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  yield* Effect.forEach(Record.toEntries(gitFiles), ([file, content]) =>
    fileSystem
      .writeFileString(path.join(folder, file), content, { flag: "wx" })
      .pipe(Effect.catchReason("PlatformError", "AlreadyExists", () => Effect.void)),
  );

  // Files someone else staged go through the same checks as the rest.
  yield* git(["read-tree", "--empty"]);
  yield* stage(folder, git);
  yield* git(["commit", "--quiet", "--allow-empty", "--message=Set up goodbots"]);
  yield* Effect.logInfo(`Saved the first version of ${folder}`);
});

/**
 * Makes the history beside its place and moves it there in one step, so a start cut short leaves no half-made
 * `.git/`, and of two starts at once the second finds the first one's and drops its own.
 */
const create = Effect.fnUntraced(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const target = path.join(folder, ".git");

  const draft = yield* fileSystem.makeTempDirectoryScoped({
    directory: folder,
    prefix: ".goodbots-",
  });

  const draftGit = path.join(draft, ".git");
  const init = yield* makeGit(draft, draftGit);

  yield* init(["init", "--quiet", "--template=", "--initial-branch=main"]);
  yield* saveFirst(folder, yield* makeGit(folder, draftGit));

  yield* fileSystem.rename(draftGit, target).pipe(
    Effect.catchReasons("PlatformError", {
      AlreadyExists: () => Effect.void,
      DirectoryNotEmpty: () => Effect.void,
    }),
  );
}, Effect.scoped);

/** Opens the workspace's history, and saves its first version when it has none. */
const open = Effect.fn("WorkspaceHistory.open")(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = yield* makeGit(folder, ".git");

  yield* requireGit(git);

  if (!(yield* fileSystem.exists(path.join(folder, ".git")))) {
    return yield* create(folder);
  }

  // Empty when nothing was ever committed, or every branch is lost. Other damage fails here and stops the start.
  const versions = yield* git(["rev-list", "--all", "--max-count=1"]);

  if (String.isEmpty(versions)) {
    yield* git(["symbolic-ref", "HEAD", "refs/heads/main"]);
    yield* saveFirst(folder, git);
  }
});

/** The workspace's history, open before anything reads the workspace. Without git, goodbots runs without it. */
export const layer = ({ folder }: Options) =>
  Layer.effectDiscard(
    open(folder).pipe(
      Effect.andThen(Effect.logInfo(`History of ${folder} is on`)),
      Effect.catchTag("WorkspaceHistory.GitUnavailable", ({ found }) =>
        Effect.logWarning(
          `History is off: goodbots needs git ${oldestGit.major}.${oldestGit.minor} or later, and found ${found}`,
        ),
      ),
    ),
  );

export * as WorkspaceHistory from "./history.ts";
