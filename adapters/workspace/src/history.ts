import {
  Array,
  Config,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Predicate,
  Record,
  Result,
  Schedule,
  Schema,
  Semaphore,
  Stream,
  String,
} from "effect";
import { Versions } from "@goodbots/core/versions";
import { CommitId } from "@goodbots/domain/thread";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

export interface Options {
  /** The workspace folder, as an absolute path; its history lives in its own `.git/`. */
  readonly folder: string;
}

class GitFailed extends Schema.TaggedError<GitFailed, { readonly brand: unique symbol }>()(
  "WorkspaceHistory.GitFailed",
  {
    folder: Schema.String,
    command: Schema.String,
    exitCode: Schema.Finite,
    stderr: Schema.String,
  },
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

/** Git is somewhere a commit by goodbots would do harm: part way through a merge or rebase, or on no branch. */
class GitUnfinished extends Schema.TaggedError<GitUnfinished, { readonly brand: unique symbol }>()(
  "WorkspaceHistory.GitUnfinished",
  { folder: Schema.String, found: Schema.String },
) {
  override get message() {
    return `goodbots saves no versions of ${this.folder} while git has ${this.found} there. Finish or abort it.`;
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
const excluded = /(^|\/)\.env(rc|\.[^/]*)?(\/|$)|^\.goodbots-/;

/** What git keeps in its folder while a merge, rebase, cherry-pick or revert waits for you to finish it. */
const unfinished = [
  "MERGE_HEAD",
  "rebase-merge",
  "rebase-apply",
  "CHERRY_PICK_HEAD",
  "REVERT_HEAD",
];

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

const decodeCommitId = Schema.decodeUnknownEffect(CommitId);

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
    GIT_OPTIONAL_LOCKS: "0",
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

    return yield* new GitFailed({ folder, command: Array.join(args, " "), exitCode, stderr });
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

/** The path in one entry of `git status --porcelain`, after its two letters, for the index and the folder. */
const fileOf = (entry: string) => entry.slice(3);

const lettersOf = (entry: string) => entry.slice(0, 2);

/**
 * The files that differ from the latest version and that the history may hold: edited, new or deleted, staged or not.
 * All that goodbots commits is chosen here. `added` are the ones git doesn't track yet, and `conflicts` the ones a
 * merge left for you to settle.
 */
const changed = Effect.fnUntraced(function* (folder: string, git: Git) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  // A folder that became a file answers with an error for what was inside it.
  const isThere = (file: string) =>
    Effect.orElseSucceed(fileSystem.exists(path.join(folder, file)), () => false);

  const isText = Effect.fnUntraced(function* (file: string) {
    const target = path.join(folder, file);
    const { type, size } = yield* fileSystem.stat(target);

    if (type !== "File" || size > maxBytes) {
      return false;
    }

    return !(yield* fileSystem.readFile(target)).includes(0);
  });

  const status = yield* git([
    "status",
    "--porcelain",
    "-z",
    "--untracked-files=all",
    "--no-renames",
  ]);

  const all = Array.filter(String.split(status, "\0"), (entry) => entry !== "");

  // A file you stopped tracking reads as deleted and as new while it is still in the folder; it stays yours to commit.
  const untracked = Array.filterMap(all, (entry) =>
    lettersOf(entry) === "D " ? Result.succeed(fileOf(entry)) : Result.failVoid,
  );

  const entries = Array.filter(
    all,
    (entry) =>
      // A file staged, then deleted, was never in a version.
      lettersOf(entry) !== "AD" &&
      !excluded.test(fileOf(entry)) &&
      !(lettersOf(entry) === "??" && untracked.includes(fileOf(entry))),
  );

  const kept = yield* Effect.filter(entries, (entry) =>
    lettersOf(entry).includes("D")
      ? Effect.map(isThere(fileOf(entry)), (isThere) => !isThere)
      : Effect.orElseSucceed(isText(fileOf(entry)), () => false),
  );

  return {
    kept: Array.map(kept, fileOf),
    added: Array.map(
      Array.filter(kept, (entry) => lettersOf(entry) === "??"),
      fileOf,
    ),
    left: Array.map(Array.difference(entries, kept), fileOf),
    conflicts: Array.map(
      Array.filter(all, (entry) => /U|AA|DD/.test(lettersOf(entry))),
      fileOf,
    ),
  };
});

/** The options that give git `files` by their exact names, on its input. */
const named = ["--pathspec-from-file=-", "--pathspec-file-nul"];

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

  const { kept, left } = yield* changed(folder, git);

  yield* Effect.forEach(left, (file) =>
    Effect.logWarning(`Leaving ${file} out of History: it isn't a text file under 1 MiB`),
  );

  yield* git(["add", ...named], Array.join(kept, "\0"));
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

/** Opens the workspace's history, saving its first version when it has none, and answers the git that runs on it. */
const open = Effect.fn("WorkspaceHistory.open")(function* (folder: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = yield* makeGit(folder, ".git");

  yield* requireGit(git);

  if (!(yield* fileSystem.exists(path.join(folder, ".git")))) {
    yield* create(folder);

    return git;
  }

  // Empty when nothing was ever committed, or every branch is lost. Other damage fails here and stops the start.
  const versions = yield* git(["rev-list", "--all", "--max-count=1"]);

  if (String.isEmpty(versions)) {
    yield* git(["symbolic-ref", "HEAD", "refs/heads/main"]);
    yield* saveFirst(folder, git);
  }

  return git;
});

/**
 * Saves the edits made outside goodbots, if any, and answers the version the workspace is at. It commits only the
 * files it names, so anything else you staged stays staged.
 */
const saveOutside = Effect.fn("WorkspaceHistory.saveOutside")(function* (folder: string, git: Git) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { kept, added, conflicts } = yield* changed(folder, git);

  if (Array.isReadonlyArrayNonEmpty(kept) || Array.isReadonlyArrayNonEmpty(conflicts)) {
    const places = yield* git([
      "rev-parse",
      ...Array.flatMap(unfinished, (name) => ["--git-path", name]),
    ]);

    const underWay = yield* Effect.filter(String.split(String.trim(places), "\n"), (place) =>
      fileSystem.exists(path.resolve(folder, place)),
    );

    // On no branch, a commit would be left behind by your next checkout, and your edit with it.
    const branch = yield* git(["branch", "--show-current"]);

    const found = [
      ...underWay,
      ...Array.map(conflicts, (file) => `a conflict in ${file}`),
      ...(String.isEmpty(String.trim(branch)) ? ["no branch checked out"] : []),
    ];

    if (Array.isReadonlyArrayNonEmpty(found)) {
      return yield* new GitUnfinished({ folder, found: Array.join(found, ", ") });
    }

    // Git stages what it tracks itself, deletions and renames included; naming those to `add` would fail.
    yield* git(["add", ...named], Array.join(added, "\0"));
    yield* git(
      [
        "commit",
        "--quiet",
        "--only",
        "--author=Outside goodbots <outside@goodbots.invalid>",
        "--message=Edited outside goodbots",
        ...named,
      ],
      Array.join(kept, "\0"),
    ).pipe(
      // Git exits with 1 when the files turn out the same as the version: only their line endings differed.
      Effect.catchIf(
        (error) => Predicate.isTagged(error, "WorkspaceHistory.GitFailed") && error.exitCode === 1,
        () => Effect.void,
      ),
    );
  }

  return yield* decodeCommitId(String.trim(yield* git(["rev-parse", "HEAD"])));
});

/** The workspace's history, open before anything reads the workspace. Without git, goodbots runs without it. */
export const layer = ({ folder }: Options) =>
  Layer.effect(
    Versions.Service,
    Effect.gen(function* () {
      const context = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
      const git = yield* open(folder);
      const lock = yield* Semaphore.make(1);

      yield* Effect.logInfo(`History of ${folder} is on`);

      return Versions.Service.of({
        // Uninterruptible, so stopping a turn never stops git halfway, which would leave its lock behind.
        current: saveOutside(folder, git).pipe(
          Effect.provideContext(context),
          Effect.asSome,
          Effect.catch((error) =>
            Effect.as(Effect.logWarning(`Can't save a version: ${error.message}`), Option.none()),
          ),
          Effect.uninterruptible,
          (effect) => lock.withPermit(effect),
        ),
      });
    }).pipe(
      Effect.catchTag("WorkspaceHistory.GitUnavailable", ({ found }) =>
        Effect.as(
          Effect.logWarning(
            `History is off: goodbots needs git ${oldestGit.major}.${oldestGit.minor} or later, and found ${found}`,
          ),
          Versions.Service.of({ current: Effect.succeedNone }),
        ),
      ),
    ),
  );

export * as WorkspaceHistory from "./history.ts";
