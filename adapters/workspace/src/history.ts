import {
  Array,
  DateTime,
  Config,
  Effect,
  Equal,
  FileSystem,
  Layer,
  Option,
  Path,
  Predicate,
  Record,
  Ref,
  Result,
  Schedule,
  Schema,
  Semaphore,
  Stream,
  String,
} from "effect";
import { Versions } from "@goodbots/core/versions";
import { WorkspaceAgents } from "./agents.ts";
import { WorkspaceLog } from "./log.ts";
import { WorkspaceSettings } from "./settings.ts";
import { starters } from "@goodbots/tool/starters";
import type { Attribution } from "@goodbots/domain/activity";
import { Actor, WorkspaceSave } from "@goodbots/domain/activity";
import type { AgentId } from "@goodbots/domain/agent";
import { CommitId } from "@goodbots/domain/thread";
import { editMessages, SaveRefused, VersionNotFound } from "@goodbots/domain/version";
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
    stdout: Schema.String,
    stderr: Schema.String,
  },
) {
  override get message() {
    return `git ${this.command} failed in ${this.folder}: ${String.trim(this.stderr)}`;
  }
}

/**
 * Another program holds one of git's locks, or moved the branch as goodbots committed. goodbots waits and tries
 * again, and never removes a lock.
 */
class GitLocked extends Schema.TaggedError<GitLocked, { readonly brand: unique symbol }>()(
  "WorkspaceHistory.GitLocked",
  { folder: Schema.String, stderr: Schema.String },
) {
  override get message() {
    return `Another program is using git in ${this.folder}. If none is, delete the lock file git names: ${String.trim(this.stderr)}`;
  }
}

/** An agent file goodbots reads that no version holds: a version without it wouldn't say what the agent followed. */
class GitLeftOut extends Schema.TaggedError<GitLeftOut, { readonly brand: unique symbol }>()(
  "WorkspaceHistory.GitLeftOut",
  { files: Schema.Array(Schema.String) },
) {
  override get message() {
    return `${Array.join(this.files, ", ")} is a file a turn reads, but History can't hold it: git ignores it or was told not to watch it, you stopped tracking it, it isn't text, its name says it holds a secret, or it is goodbots.yaml with a connection or a setting goodbots can't read, which may hold one.`;
  }
}

/** `goodbots.yaml` while a line in it can't be read and may hold a secret: no version holds the file until it is fixed. */
class GitUnread extends Schema.TaggedError<GitUnread, { readonly brand: unique symbol }>()(
  "WorkspaceHistory.GitUnread",
  { found: Schema.String },
) {
  override get message() {
    return `${this.found}. Fix that first: goodbots saves no version of a file that may hold a secret.`;
  }
}

/** A file you saved again while goodbots was restoring it: restoring over it would lose what you wrote. */
class GitEdited extends Schema.TaggedError<GitEdited, { readonly brand: unique symbol }>()(
  "WorkspaceHistory.GitEdited",
  { file: Schema.String },
) {
  override get message() {
    return `${this.file} changed while goodbots was restoring it, so it stays as you saved it. Restore the version again once you're done editing.`;
  }
}

/**
 * An agent file goodbots reads that git holds under a name differing only in case: git set to ignore case, as on
 * macOS, can't see a rename that changes only case.
 */
class GitCaseOnly extends Schema.TaggedError<GitCaseOnly, { readonly brand: unique symbol }>()(
  "WorkspaceHistory.GitCaseOnly",
  { file: Schema.String, held: Schema.String },
) {
  override get message() {
    return `${this.file} is an agent goodbots reads, but git holds it as ${this.held} and ignores case, so History can't see the rename. Give the file its old name, or rename it in git with git mv.`;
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

/**
 * The repository's own config holds a key goodbots doesn't accept, which may name a command git would run. Git trusts
 * a repository's config when you own its folder; goodbots turns that check off (`safe.directory`) to run on a volume,
 * so it checks itself.
 */
class GitUntrusted extends Schema.TaggedError<GitUntrusted, { readonly brand: unique symbol }>()(
  "WorkspaceHistory.GitUntrusted",
  { folder: Schema.String, found: Schema.Array(Schema.String) },
) {
  override get message() {
    return `goodbots saves no versions of ${this.folder} while its .git/config sets ${Array.join(this.found, ", ")}: git may run a command it names. Remove it from .git/config.`;
  }
}

/** No git, or one too old to run what goodbots asks of it. */
class GitUnavailable extends Schema.TaggedError<
  GitUnavailable,
  { readonly brand: unique symbol }
>()("WorkspaceHistory.GitUnavailable", { found: Schema.String }) {}

/** Whether a failure is one you can end, by doing what its message says. Any other is a fault in the storage. */
const isYours = Schema.is(
  Schema.Union([
    GitLocked,
    GitLeftOut,
    GitUnread,
    GitEdited,
    GitCaseOnly,
    GitUnfinished,
    GitUntrusted,
  ]),
);

/** The first git whose `init` names the branch. */
const oldestGit = { major: 2, minor: 28 };

/** What a workspace is made of. goodbots commits nothing else, so an editor's files or a stray download never become a version. */
const included =
  /^(goodbots\.yaml|\.gitignore|\.gitattributes|(agents|skills|memory|tools)\/(?!(.*\/)?node_modules\/).+)$/;

/**
 * Never in the history, even inside the folders above: files whose name says they hold a secret. A version is for
 * good, so a secret in one can't be taken out.
 */
const excluded =
  /(^|\/)(\.env(rc|\.[^/]*)?|\.ssh|\.aws|\.gnupg)(\/|$)|(^|\/)(\.npmrc|\.netrc|\.pypirc|id_(rsa|dsa|ecdsa|ed25519)[^/]*|credentials[^/]*\.json|\.git-credentials|\.pgpass|\.htpasswd|[^/]*\.(env|pem|key|p12|pfx|kdbx|jks|keystore))$/i;

/**
 * The config goodbots accepts in a workspace's repository: what `git init`, `git clone` and everyday use write, none of
 * which makes git run a command, load more config or fetch in the commands goodbots runs. Anything else is refused,
 * so a key a later git learns to run, as 2.54 did with `hook.<name>.command`, is refused before goodbots knows it.
 */
const trusted = [
  /^core\.(?!(sshcommand|gitproxy|alternaterefscommand|editor|pager|askpass)$)[a-z0-9]+$/,
  /^extensions\.(objectformat|refstorage|worktreeconfig)$/,
  /^remote\..*\.(url|pushurl|fetch|push)$/s,
  /^branch\..*\.(remote|merge|rebase|description)$/s,
  // A hyphen marks another program's note, such as `t3-merge-base` or `vscode-merge-base`. Git reads none of them, and
  // names no key of its own that way (Documentation/CodingGuidelines), so a later git won't learn to run one.
  /^branch\..*\.[a-z0-9]+-[a-z0-9-]+$/s,
  /^submodule\..*\.(url|active)$/s,
  /^commit\.(?!template$)[a-z]+$/,
  /^diff\.(ignoresubmodules|renames|algorithm)$/,
  /^(user|init|gc|maintenance|index|feature|color|i18n|advice|safe|status|log|fetch|pull|push|merge|rebase|tag)\.[a-z0-9]+$/,
  // Git runs an alias only when asked for it by name, and a credential helper or proxy only to reach a remote.
  // goodbots does neither. Backup will, and must take these out again before it pushes.
  /^(alias|credential|http)\..*$/s,
];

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

/** goodbots' own settings, which win over the same ones in the repository's config: no hook or file monitor runs. */
const settings = {
  "safe.directory": "*",
  "core.hooksPath": "/dev/null",
  "core.fsmonitor": "false",
  // With it, git stops looking at each file it commits, and would miss your next edit.
  "core.ignoreStat": "false",
  // Flushed to disk before the history moves into place, so a power cut can't empty it. Git before 2.36 ignores it.
  "core.fsync": "all",
  "core.autocrlf": "false",
  "commit.gpgSign": "false",
  "gc.auto": "0",
  "maintenance.auto": "false",
  // A repository inside the workspace has a config of its own, which goodbots doesn't check: git never reads it.
  "diff.ignoreSubmodules": "all",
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
    // Whatever `core.worktree` says in the repository's config.
    GIT_WORK_TREE: folder,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_LITERAL_PATHSPECS: "1",
    GIT_OPTIONAL_LOCKS: "0",
    // Git 2.45 and later: never fetch an object the repository says a remote holds.
    GIT_NO_LAZY_FETCH: "1",
    // A version is the commit its id names, never one a `refs/replace` ref puts in its place.
    GIT_NO_REPLACE_OBJECTS: "1",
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

    if (/File exists|cannot lock ref/.test(stderr)) {
      return yield* new GitLocked({ folder, stderr });
    }

    return yield* new GitFailed({ folder, command: Array.join(args, " "), stdout, stderr });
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

/** Fails when the repository's config holds a key goodbots doesn't accept. Reading the config runs nothing. */
const requireTrusted = Effect.fnUntraced(function* (folder: string, git: Git) {
  // Every config git reads: the repository's, its worktree's and goodbots' own settings. Yours and the system's are off.
  const names = yield* git(["config", "--includes", "--name-only", "--list", "-z"]);

  const found = Array.dedupe(
    Array.filter(
      String.split(names, "\0"),
      (name) => name !== "" && !Array.some(trusted, (accepted) => accepted.test(name)),
    ),
  );

  if (Array.isReadonlyArrayNonEmpty(found)) {
    return yield* new GitUntrusted({ folder, found });
  }
});

/** The path in one entry of `git status --porcelain`, after its two letters, for the index and the folder. */
const fileOf = (entry: string) => entry.slice(3);

const lettersOf = (entry: string) => entry.slice(0, 2);

/** The first line of `goodbots.yaml` goodbots can't read: a secret written where its name belongs would stay in the history for good. */
const unreadIn = (bytes: Uint8Array) =>
  Array.findFirst(
    WorkspaceSettings.parse(new TextDecoder().decode(bytes)).warnings,
    ({ mayHoldSecret }) => mayHoldSecret,
  );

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

  const isKeepable = Effect.fnUntraced(function* (file: string) {
    const target = path.join(folder, file);
    const { type, size } = yield* fileSystem.stat(target);

    if (type !== "File" || size > WorkspaceAgents.maxBytes) {
      return false;
    }

    const bytes = yield* fileSystem.readFile(target);

    return (
      !bytes.includes(0) && (file !== WorkspaceSettings.file || Option.isNone(unreadIn(bytes)))
    );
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

  const changes = Array.filter(
    all,
    (entry) =>
      included.test(fileOf(entry)) &&
      !excluded.test(fileOf(entry)) &&
      !(lettersOf(entry) === "??" && untracked.includes(fileOf(entry))),
  );

  /** Whether `file` is as goodbots wrote it in `tools/`: nobody's edit. */
  const isUntouched = (file: string) =>
    Option.match(
      Array.findFirst(Record.toEntries(starters), ([name]) => file === `tools/${name}`),
      {
        onNone: () => Effect.succeed(false),
        onSome: ([, starter]) =>
          fileSystem.readFileString(path.join(folder, file)).pipe(
            Effect.map((content) => content === starter),
            Effect.orElseSucceed(() => false),
          ),
      },
    );

  const entries = yield* Effect.filter(changes, (entry) =>
    lettersOf(entry) === "??"
      ? Effect.map(isUntouched(fileOf(entry)), (isUntouched) => !isUntouched)
      : Effect.succeed(true),
  );

  const kept = yield* Effect.filter(entries, (entry) =>
    lettersOf(entry).includes("D")
      ? Effect.map(isThere(fileOf(entry)), (isThere) => !isThere)
      : Effect.orElseSucceed(isKeepable(fileOf(entry)), () => false),
  );

  // What git tracks in `agents/`, by exact name, each after a letter: `H` unless git was told not to look at the file.
  const tracked = String.split(
    yield* git(["ls-files", "-v", "-z", "--", "agents", WorkspaceSettings.file]),
    "\0",
  );

  // The files a version holds as they are: watched and the same, or part of this save.
  const held = new Set([
    ...Array.map(Array.filter(tracked, String.startsWith("H ")), String.slice(2)),
    ...Array.map(kept, fileOf),
  ]);

  const differing = new Set(Array.map(Array.difference(all, kept), fileOf));
  const { agents } = yield* WorkspaceAgents.read(folder);

  const settings = (yield* isThere(WorkspaceSettings.file)) ? [WorkspaceSettings.file] : [];

  // Files a turn reads, its agents and the settings, that the version won't hold as they are: git doesn't track or
  // watch the file under this very name, or it differs from the version and stays out of the save.
  const unheld = Array.filter(
    [...Array.map(agents, ({ file }) => file), ...settings],
    (file) => differing.has(file) || !held.has(file),
  );

  // Git ignoring case sees no rename that changes only case, and goes on holding the file by its old name.
  const caseOnly = Array.flatMap(unheld, (file) =>
    Array.map(
      Array.filter(
        Array.map(tracked, String.slice(2)),
        (name) => name !== file && String.toLowerCase(name) === String.toLowerCase(file),
      ),
      (held) => ({ file, held }),
    ),
  );

  return {
    unheld,
    caseOnly,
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
    Effect.logWarning(
      `Leaving ${file} out of History: it isn't a text file under 1 MiB, or goodbots can't read a connection or a setting in it, which may hold a secret`,
    ),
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
    yield* requireTrusted(folder, git);
    yield* git(["symbolic-ref", "HEAD", "refs/heads/main"]);
    yield* saveFirst(folder, git);
  }

  return git;
});

/** Whether git refused a commit because it would change nothing. Git says so in English, with no language set for it. */
const isUnchanged = (error: { readonly message: string }) =>
  Schema.is(GitFailed)(error) && /^(nothing|no changes)( added)? to commit/m.test(error.stdout);

/** What stands in the way of a commit by goodbots: what git is part way through, or no branch to commit on. */
const unsettled = Effect.fnUntraced(function* (folder: string, git: Git) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const places = yield* git([
    "rev-parse",
    ...Array.flatMap(unfinished, (name) => ["--git-path", name]),
  ]);

  const underWay = yield* Effect.filter(String.split(String.trim(places), "\n"), (place) =>
    fileSystem.exists(path.resolve(folder, place)),
  );

  // On no branch, a commit would be left behind by your next checkout, and your edit with it.
  const branch = yield* git(["branch", "--show-current"]);

  return [...underWay, ...(String.isEmpty(String.trim(branch)) ? ["no branch checked out"] : [])];
});

/**
 * Saves the edits made outside goodbots, if any, and answers the version the workspace is at. It commits only the
 * files it names, so anything else you staged stays staged.
 */
const saveOutside = Effect.fn("WorkspaceHistory.saveOutside")(function* (folder: string, git: Git) {
  // Before `status`, which already runs a filter the config names.
  yield* requireTrusted(folder, git);

  const { kept, added, conflicts, unheld, caseOnly } = yield* changed(folder, git);

  if (Array.isReadonlyArrayNonEmpty(kept) || Array.isReadonlyArrayNonEmpty(conflicts)) {
    const found = [
      ...(yield* unsettled(folder, git)),
      ...Array.map(conflicts, (file) => `a conflict in ${file}`),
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
        `--message=${editMessages.outside}`,
        ...named,
      ],
      Array.join(kept, "\0"),
    ).pipe(
      // The files turn out the same as the version: only their line endings differed, or you staged a file and
      // deleted it.
      Effect.catchIf(isUnchanged, () => Effect.void),
    );
  }

  // After the commit, so everything else you edited is saved all the same.
  if (Array.isReadonlyArrayNonEmpty(caseOnly)) {
    return yield* new GitCaseOnly(caseOnly[0]);
  }

  if (Array.isReadonlyArrayNonEmpty(unheld)) {
    return yield* new GitLeftOut({ files: unheld });
  }

  return yield* decodeCommitId(String.trim(yield* git(["rev-parse", "HEAD"])));
});

/** A name as git takes an author's: on one line, without the marks that end a name, and never empty. */
const nameOf = (name: string) => String.trim(name.replaceAll(/[<>\n\r]/g, " ")) || "unnamed";

/** Who made a version in goodbots, as git names an author. */
const authorOf = Actor.match({
  You: () => "You <you@goodbots.invalid>",
  Agent: ({ agentId }) => `${agentId} <agent@goodbots.invalid>`,
  Schedule: () => "Schedule <schedule@goodbots.invalid>",
  Outside: ({ client }) => `${nameOf(client)} <client@goodbots.invalid>`,
});

/** Why no version holds `file`: for the settings, the line to fix when there is one. */
const whyLeftOut = Effect.fnUntraced(function* (folder: string, file: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  if (file !== WorkspaceSettings.file) {
    return new GitLeftOut({ files: [file] });
  }

  const bytes = yield* Effect.option(fileSystem.readFile(path.join(folder, file)));

  return Option.match(Option.flatMap(bytes, unreadIn), {
    onNone: () => new GitLeftOut({ files: [file] }),
    onSome: (warning) => new GitUnread({ found: WorkspaceSettings.placed(warning) }),
  });
});

/**
 * Makes the workspace ready for goodbots to change `file`: saves the edits made outside goodbots, as a version of
 * their own, and fails when a commit can't follow.
 */
const prepare = Effect.fnUntraced(function* (folder: string, git: Git, file: string) {
  // A file History can't hold stops a change only when it is the one to change: the others it leaves alone.
  yield* saveOutside(folder, git).pipe(
    Effect.catchTags({
      "WorkspaceHistory.GitLeftOut": (error) =>
        error.files.includes(file)
          ? Effect.flatMap(whyLeftOut(folder, file), Effect.fail)
          : Effect.void,
      "WorkspaceHistory.GitCaseOnly": (error) =>
        error.file === file ? Effect.fail(error) : Effect.void,
    }),
  );

  const found = yield* unsettled(folder, git);

  if (Array.isReadonlyArrayNonEmpty(found)) {
    return yield* new GitUnfinished({ folder, found: Array.join(found, ", ") });
  }
});

/**
 * Commits `file` alone, in the name of `by`'s actor, with `trailer` and one that names `by`'s activity. Answers the
 * version, or none when the file reads as the last one left it.
 */
const commit = Effect.fnUntraced(function* (
  git: Git,
  file: string,
  message: string,
  trailer: string,
  by: Attribution,
) {
  const made = yield* git(
    [
      "commit",
      "--quiet",
      "--only",
      `--author=${authorOf(by.actor)}`,
      `--message=${message}`,
      `--message=${trailer}\nActivity: ${by.activityId}`,
      ...named,
    ],
    file,
  ).pipe(
    Effect.as(true),
    Effect.catchIf(isUnchanged, () => Effect.succeed(false)),
  );

  if (!made) {
    return Option.none<CommitId>();
  }

  return Option.some(yield* decodeCommitId(String.trim(yield* git(["rev-parse", "HEAD"]))));
});

/** The file `save` is about, and what its version is called. */
const told = WorkspaceSave.match({
  AgentCreated: ({ agentId }) => ({ file: WorkspaceLog.fileOf(agentId), subject: "Created" }),
  AgentEdited: ({ agentId }) => ({
    file: WorkspaceLog.fileOf(agentId),
    subject: editMessages.here,
  }),
  ConnectionChanged: ({ connectionId, change }) => ({
    file: WorkspaceSettings.file,
    subject: `${String.capitalize(change)} the connection ${connectionId}`,
  }),
  ModelChosen: ({ model }) => ({ file: WorkspaceSettings.file, subject: `Chose ${model}` }),
  TimezoneSet: ({ timezone }) => ({
    file: WorkspaceSettings.file,
    subject: `Set the time zone to ${DateTime.zoneToString(timezone)}`,
  }),
});

/** Whether git refused to add a file because the repository ignores it. */
const isIgnored = (error: { readonly message: string }) =>
  Schema.is(GitFailed)(error) && error.stderr.includes("ignored by one of your .gitignore files");

/**
 * Runs `write`, which writes the file `change` is about, and commits the file in the actor's name. When it can't be
 * committed, the file is put back as it was. Answers `write`'s own failure as a value, apart from git's.
 */
const save = Effect.fn("WorkspaceHistory.save")(function* <E>(
  folder: string,
  git: Git,
  change: WorkspaceSave,
  by: Attribution,
  write: Effect.Effect<void, E>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { file, subject } = told(change);
  const target = path.join(folder, file);

  yield* prepare(folder, git, file);

  const before = yield* Effect.option(fileSystem.readFileString(target));
  const written = yield* Effect.result(write);

  if (Result.isFailure(written)) {
    return Result.fail(written.failure);
  }

  const content = yield* fileSystem.readFileString(target);

  const version = yield* Effect.gen(function* () {
    yield* git(["add", ...named], file).pipe(
      Effect.catchIf(isIgnored, () => Effect.fail(new GitLeftOut({ files: [file] }))),
    );

    return yield* commit(git, file, subject, WorkspaceLog.trailersOf(change), by);
  }).pipe(
    Effect.onError(() =>
      fileSystem.readFileString(target).pipe(
        // An edit you saved since is in no version, so the file stays with it.
        Effect.flatMap((now) => {
          if (now !== content) {
            return Effect.void;
          }

          return Option.match(before, {
            onNone: () => fileSystem.remove(target),
            onSome: (before) => fileSystem.writeFileString(target, before),
          });
        }),
        Effect.andThen(git(["reset", "--quiet", "--", file])),
        Effect.ignore,
      ),
    ),
  );

  return Result.succeed(version);
});

/**
 * Writes `agentId`'s file as the version `versionId` left it and commits it in the actor's name, with trailers that
 * name that version and the activity. The edits made outside goodbots are saved first, as a version of their own.
 */
const restore = Effect.fn("WorkspaceHistory.restore")(function* (
  folder: string,
  git: Git,
  agentId: AgentId,
  versionId: CommitId,
  by: Attribution,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = WorkspaceLog.fileOf(agentId);
  const target = path.join(folder, file);

  yield* prepare(folder, git, file);

  // The versions History lists for the file, and one that still holds it: a version that removed the file holds
  // nothing to write.
  const listed = yield* git(["log", "--first-parent", "--format=tformat:%H", "HEAD", "--", file]);

  if (!String.includes(versionId)(listed)) {
    return yield* new VersionNotFound({ versionId });
  }

  yield* git(["cat-file", "-e", `${versionId}:${file}`]).pipe(
    Effect.catchTag("WorkspaceHistory.GitFailed", () =>
      Effect.fail(new VersionNotFound({ versionId })),
    ),
  );

  /** The file as it reads, by the name git gives its content; none when it isn't there. */
  const read = Effect.gen(function* () {
    return (yield* fileSystem.exists(target))
      ? Option.some(yield* git(["hash-object", "--", file]))
      : Option.none<string>();
  });

  const held = yield* Effect.option(git(["rev-parse", `HEAD:${file}`]));
  const saved = yield* read;

  // A file the version at hand doesn't hold as it reads, after the save above, is one History can't hold.
  if (!Equal.equals(held, saved)) {
    return yield* new GitLeftOut({ files: [file] });
  }

  const draft = yield* fileSystem.makeTempDirectoryScoped({
    directory: folder,
    prefix: ".goodbots-",
  });

  yield* Effect.gen(function* () {
    // Into a folder of its own, so your file stays as you left it until the check below.
    yield* git([`--work-tree=${draft}`, "checkout", versionId, "--", file]);

    // An edit you saved after that read is in no version, and would be lost.
    if (!Equal.equals(saved, yield* read)) {
      return yield* new GitEdited({ file });
    }

    // In one step, right after the check: an edit saved between the two is the only one a restore can lose.
    yield* fileSystem.makeDirectory(path.dirname(target), { recursive: true });
    yield* fileSystem.rename(path.join(draft, file), target);
  }).pipe(
    // The checkout staged the old file. Without the file in place, that is taken back.
    Effect.onError(() => Effect.ignore(git(["reset", "--quiet", "--", file]))),
  );

  return yield* commit(
    git,
    file,
    `Restored version ${versionId.slice(0, 7)}`,
    `Restores: ${versionId}`,
    by,
  );
}, Effect.scoped);

/** Where goodbots keeps the latest version it answered, so git never deletes one a thread or turn recorded. */
const lastSeen = "refs/goodbots/last-seen";

/**
 * Keeps `head` and all before it for good. When `head` no longer holds the version answered before, that one gets a
 * ref of its own: you switched branch, and may delete the one that holds it, or you rewrote the history by amending
 * or resetting, which goodbots says.
 */
const keep = Effect.fnUntraced(function* (folder: string, git: Git, head: CommitId) {
  const seen = String.trim(yield* git(["for-each-ref", "--format=%(objectname)", lastSeen]));

  // Empty when `head` holds everything `seen` does.
  const lost = String.isEmpty(seen)
    ? ""
    : yield* git(["rev-list", "--max-count=1", seen, "--not", head]);

  if (!String.isEmpty(lost)) {
    const own = `refs/goodbots/kept/${seen}`;
    const branches = yield* git(["for-each-ref", "--contains", seen, "refs/heads"]);

    yield* git(["update-ref", own, seen]);

    if (String.isEmpty(branches)) {
      yield* Effect.logWarning(
        `The history of ${folder} was rewritten. goodbots keeps the version before it as ${own}`,
      );
    }
  }

  yield* git(["update-ref", lastSeen, head]);
});

/** The workspace's history, open before anything reads the workspace. Without git, goodbots runs without it. */
export const layer = ({ folder }: Options) =>
  Layer.effect(
    Versions.Service,
    Effect.gen(function* () {
      const context = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
      const git = yield* open(folder);
      const lock = yield* Semaphore.make(1);
      const kept = yield* Ref.make<Option.Option<CommitId>>(Option.none());

      // Reading a version runs git too, so a repository whose config names a program isn't read either.
      const reading = (args: ReadonlyArray<string>) =>
        Effect.andThen(requireTrusted(folder, git), git(args));

      yield* Effect.logInfo(`History of ${folder} is on`);

      return Versions.Service.of({
        of: (agentId, after) => WorkspaceLog.list(reading, agentId, after),
        diff: (agentId, versionId) => WorkspaceLog.diff(reading, agentId, versionId),
        changed: (agentId, versionId) => WorkspaceLog.changed(reading, agentId, versionId),
        recorded: WorkspaceLog.recorded(reading),
        // Uninterruptible and in turn with `current`, for the same reasons.
        restore: (agentId, versionId, by) =>
          restore(folder, git, agentId, versionId, by).pipe(
            // Once more from the start when the file isn't as HEAD holds it or changed as the restore ran: an edit
            // you saved meanwhile becomes a version, and a file History can't hold fails the same way again.
            Effect.retry({
              times: 1,
              while: Predicate.or(
                Predicate.isTagged("WorkspaceHistory.GitEdited"),
                Predicate.isTagged("WorkspaceHistory.GitLeftOut"),
              ),
            }),
            Effect.provideContext(context),
            Effect.catch((error): Effect.Effect<never, VersionNotFound | SaveRefused> => {
              if (Schema.is(VersionNotFound)(error)) {
                return Effect.fail(error);
              }

              return isYours(error)
                ? Effect.fail(new SaveRefused({ reason: error.message }))
                : Effect.die(error);
            }),
            Effect.uninterruptible,
            (effect) => lock.withPermit(effect),
          ),
        save: (change, by, write) =>
          save(folder, git, change, by, write).pipe(
            Effect.provideContext(context),
            Effect.catch((error) =>
              isYours(error)
                ? Effect.fail(new SaveRefused({ reason: error.message }))
                : Effect.die(error),
            ),
            Effect.flatMap(Effect.fromResult),
            Effect.uninterruptible,
            (effect) => lock.withPermit(effect),
          ),
        // Uninterruptible, so stopping a turn never stops git halfway, which would leave its lock behind.
        current: saveOutside(folder, git).pipe(
          Effect.provideContext(context),
          // Only when the version moved, so a turn on an unchanged workspace costs no more git calls.
          Effect.tap((head) =>
            Effect.gen(function* () {
              if (!Equal.equals(yield* Ref.get(kept), Option.some(head))) {
                yield* keep(folder, git, head);
                yield* Ref.set(kept, Option.some(head));
              }
            }),
          ),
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
          Versions.Service.of(Versions.none),
        ),
      ),
    ),
  );

export * as WorkspaceHistory from "./history.ts";
