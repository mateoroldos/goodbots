import type { AgentId } from "@goodbots/domain/agent";
import type { CommitId } from "@goodbots/domain/thread";
import type { Change, VersionDiff, VersionPage } from "@goodbots/domain/version";
import { Version, VersionNotFound } from "@goodbots/domain/version";
import { Array, Effect, Option, Record, Schema, String } from "effect";

/** Runs git in the workspace and answers what it printed. */
type Git = (args: ReadonlyArray<string>) => Effect.Effect<string, { readonly message: string }>;

/** How many versions a page holds. */
const pageSize = 20;

/** Where the workspace keeps an agent. */
export const fileOf = (agentId: AgentId) => `agents/${agentId}.md`;

const decodeVersion = Schema.decodeUnknownOption(Version);

/** Each version as one line: its id, author, date and subject, each ended by a NUL, as none of them can hold one. */
const row = "--format=tformat:%H%x00%an%x00%aI%x00%s%x00";

/** What every read asks of git: text as UTF-8, and no program run to check a signature. */
const plain = ["--encoding=UTF-8", "--no-show-signature"];

/**
 * The versions that changed `agentId`'s file on the workspace's branch, newest first: a merge is one version. A page
 * after `after` starts at it, so it is asked for too and left out. A version git can't describe is left out, and
 * when git can't read the history at all the page is empty, which the log explains.
 */
export const list = (git: Git, agentId: AgentId, after?: CommitId) =>
  git([
    "log",
    row,
    ...plain,
    "--first-parent",
    `--max-count=${pageSize + 2}`,
    after ?? "HEAD",
    "--",
    fileOf(agentId),
  ]).pipe(
    Effect.map((printed): VersionPage => {
      const found = Array.getSomes(
        Array.map(Array.filter(String.split(printed, "\0\n"), String.isNonEmpty), (line) => {
          const [id, author, at, message] = String.split(line, "\0");

          return decodeVersion({ id, author, at, message });
        }),
      );

      const older = Array.filter(found, ({ id }) => id !== after);

      return { versions: Array.take(older, pageSize), hasMore: older.length > pageSize };
    }),
    Effect.catch(({ message }) =>
      Effect.as(Effect.logWarning(`Can't read the versions of ${fileOf(agentId)}: ${message}`), {
        versions: [],
        hasMore: false,
      }),
    ),
  );

const kinds: Readonly<Record<string, Change["kind"]>> = {
  " ": "same",
  "+": "added",
  "-": "removed",
};

/** A line of the file: each run of words is printed under the character that says what happened to it. */
const lineOf = (printed: string) =>
  Array.getSomes(
    Array.map(String.split(printed, "\n"), (run) =>
      Option.map(Record.get(kinds, run.slice(0, 1)), (kind): Change => ({
        kind,
        text: run.slice(1),
      })),
    ),
  );

/**
 * What `git log --word-diff=porcelain` printed, as parts of lines of changes: a part follows each `@@` line, and a
 * lone `~` ends each line of the file.
 */
const parse = (printed: string): VersionDiff => {
  const [, ...printedParts] = String.split(printed, /^@@.*\n/m);

  // What follows the last `~` is no line of the file: nothing, or git's note that the file ends without one.
  const parts = Array.map(printedParts, (part) =>
    Array.map(Array.initNonEmpty(String.split(part, /^~\n/m)), lineOf),
  );

  // A version that changed only spacing or line breaks has no word to show, so it shows no part.
  const changed = Array.some(parts, Array.some(Array.some(({ kind }) => kind !== "same")));

  return { parts: changed ? parts : [] };
};

/**
 * What the version `versionId` changed in `agentId`'s file, against its first parent, by words; a first version adds
 * every line. git runs no program the repository names to convert a file: `git log` runs none to compare two unless
 * asked. A version git can't read is not found, which the log explains.
 */
export const diff = (git: Git, agentId: AgentId, versionId: CommitId) =>
  git([
    "log",
    ...plain,
    "--max-count=1",
    "--format=tformat:%H",
    "--patch",
    "--root",
    "--first-parent",
    "-m",
    "--word-diff=porcelain",
    "--no-textconv",
    "--no-color",
    versionId,
    "--",
    fileOf(agentId),
  ]).pipe(
    Effect.tapError(({ message }) =>
      Effect.logWarning(`Can't read version ${versionId} of ${fileOf(agentId)}: ${message}`),
    ),
    // The newest version at or before this one that changed the file: this one, or it didn't change it.
    Effect.filterOrFail(String.startsWith(versionId), () => undefined),
    Effect.mapBoth({ onFailure: () => new VersionNotFound({ versionId }), onSuccess: parse }),
  );

export * as WorkspaceLog from "./log.ts";
