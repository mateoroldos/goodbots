import type { Activity } from "@goodbots/domain/activity";
import {
  ActivityId,
  Actor,
  agentRestored,
  WorkspaceSave,
  workspaceSaved,
} from "@goodbots/domain/activity";
import { AgentId } from "@goodbots/domain/agent";
import { CommitId } from "@goodbots/domain/thread";
import type { Change, VersionDiff, VersionPage } from "@goodbots/domain/version";
import { Version, VersionNotFound } from "@goodbots/domain/version";
import { Array, DateTime, Effect, Option, Record, Schema, String } from "effect";
import { WorkspaceAgents } from "./agents.ts";

/** Runs git in the workspace and answers what it printed. */
type Git = (args: ReadonlyArray<string>) => Effect.Effect<string, { readonly message: string }>;

/** How many versions a page holds. */
const pageSize = 20;

/** Where the workspace keeps an agent. */
export const fileOf = (agentId: AgentId) => `agents/${agentId}.md`;

/** The trailers that tell `save` in its version, where the file's name doesn't. */
export const trailersOf = WorkspaceSave.match({
  AgentCreated: ({ _tag }) => `Change: ${_tag}`,
  AgentEdited: ({ _tag }) => `Change: ${_tag}`,
  ConnectionChanged: ({ _tag, connectionId, change }) =>
    `Change: ${_tag}\nConnection: ${connectionId}\nDid: ${change}`,
  ModelChosen: ({ _tag, model }) => `Change: ${_tag}\nModel: ${model}`,
  TimezoneSet: ({ _tag, timezone, from }) =>
    `Change: ${_tag}\nTimezone: ${DateTime.zoneToString(timezone)}\nFrom: ${from}`,
});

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

/** The parts of the agent the version `versionId` changed, against its first parent. */
export const changed = (git: Git, agentId: AgentId, versionId: CommitId) =>
  Effect.all(
    Array.map([`${versionId}^`, versionId], (version) =>
      git(["cat-file", "blob", `${version}:${fileOf(agentId)}`]),
    ),
  ).pipe(
    Effect.map(([before = "", after = ""]) => WorkspaceAgents.changedParts(before, after)),
    // The version that made the file has none before it, and one that deleted it has none after.
    Effect.orElseSucceed(() => []),
  );

/** How many of the latest changes goodbots made are read back: a change is recorded at once, so few can lack it. */
const lookBack = 20;

/** A change goodbots made, as its version tells it: the author, the date, the file, and what its trailers name. */
const Told = Schema.Struct({
  version: CommitId,
  name: Schema.String,
  email: Schema.String,
  at: Schema.DateTimeUtcFromString,
  activityId: ActivityId,
  /** What it did, or the version it restored in an agent's file. */
  did: Schema.Union([WorkspaceSave, Schema.Struct({ restored: CommitId, agentId: AgentId })]),
});

/** Who made a version, by the address goodbots wrote it under. Any other address is someone else's commit. */
const actorOf = (name: string, email: string): Option.Option<Actor> => {
  if (email === "you@goodbots.invalid") {
    return Option.some(Actor.cases.You.make({}));
  }

  if (email === "agent@goodbots.invalid") {
    return Option.map(Schema.decodeUnknownOption(AgentId)(name), (agentId) =>
      Actor.cases.Agent.make({ agentId }),
    );
  }

  return email === "client@goodbots.invalid"
    ? Option.some(Actor.cases.Outside.make({ client: name }))
    : Option.none();
};

/**
 * The activity of the latest changes goodbots made, newest first, rebuilt from their versions: the author, the date
 * and the trailers `Activity`, and `Restores` or those of `trailersOf`. A version that doesn't tell all of it is left out, and when git can't
 * read the history there are none, which the log explains.
 */
export const recorded = (git: Git) =>
  git([
    "log",
    ...plain,
    "--first-parent",
    `--max-count=${lookBack}`,
    "--grep=^Activity: act_",
    "--name-only",
    "--format=tformat:%x01%H%x00%an%x00%ae%x00%aI%x00%(trailers:key=Activity,valueonly,separator=)%x00%(trailers:key=Restores,valueonly,separator=)%x00%(trailers:key=Change,valueonly,separator=)%x00%(trailers:key=Connection,valueonly,separator=)%x00%(trailers:key=Did,valueonly,separator=)%x00%(trailers:key=Model,valueonly,separator=)%x00%(trailers:key=Timezone,valueonly,separator=)%x00%(trailers:key=From,valueonly,separator=)%x00",
    "HEAD",
  ]).pipe(
    Effect.map((printed) =>
      Array.getSomes(
        Array.map(Array.filter(String.split(printed, "\u0001"), String.isNonEmpty), (entry) => {
          const [
            version,
            name = "",
            email = "",
            at,
            activityId,
            restored,
            tag,
            connectionId,
            change,
            model,
            timezone,
            from,
            files = "",
          ] = String.split(entry, "\0");

          const agentId = /^agents\/(.+)\.md$/.exec(String.trim(files))?.[1];

          const told = Schema.decodeUnknownOption(Told)({
            version,
            name,
            email,
            at,
            activityId,
            did:
              tag === ""
                ? { restored, agentId }
                : { _tag: tag, agentId, connectionId, change, model, timezone, from },
          });

          return Option.flatMap(told, (change) =>
            Option.map(actorOf(change.name, change.email), (actor) => {
              const { activityId, at, did, version } = change;
              const by = { activityId, actor };

              return "restored" in did
                ? agentRestored({ ...did, version }, at, by)
                : workspaceSaved(did, Option.some(version), at, by);
            }),
          );
        }),
      ),
    ),
    Effect.catch(({ message }) =>
      Effect.as(
        Effect.logWarning(`Can't read the changes goodbots made: ${message}`),
        Array.empty<Activity>(),
      ),
    ),
  );

export * as WorkspaceLog from "./log.ts";
